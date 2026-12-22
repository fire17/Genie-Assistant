"""Local-only Git push faults and contract contention through the public queue CLI."""

from concurrent.futures import ThreadPoolExecutor
import json
import os
import shutil
import subprocess
import sys
import unittest

if __package__:
    from . import test_parallel_cli as fixture
else:
    import test_parallel_cli as fixture


# Restrict the fault to the first publisher push. The actual Git process still
# performs every remote mutation against the fixture's local bare repository.
WRAPPER = """#!/bin/sh
set -eu
test "$GIT_ALLOW_PROTOCOL" = file
for arg in "$@"; do
    case "$arg" in
        push)
            if test ! -e "$ATTEMPTS"; then
                echo push >> "$ATTEMPTS"
                if test -n "${WRITER:-}"; then
                    "$REAL_GIT" -C "$WRITER" push origin main
                else
                    "$REAL_GIT" "$@"
                    touch "$ATTEMPTS.offline"
                    exit 1
                fi
            else
                echo push >> "$ATTEMPTS"
            fi
            break
            ;;
        fetch)
            if test -f "$ATTEMPTS.offline"; then
                rm "$ATTEMPTS.offline"
                exit 1
            fi
            break
            ;;
    esac
done
exec "$REAL_GIT" "$@"
"""


class RecoveryTests(unittest.TestCase):
    def setUp(self):
        # Reuse the isolated clone without inheriting and rerunning its test cases.
        self.repo = fixture.ParallelCliTests()
        self.addCleanup(self.repo.doCleanups)
        self.repo.setUp()

    def instrument(self, writer=None):
        repo = self.repo
        wrapper = repo.root / "git"
        wrapper.write_text(WRAPPER)
        wrapper.chmod(0o700)
        attempts = repo.root / "attempts.txt"
        repo.env["REAL_GIT"] = shutil.which("git", path=repo.env["PATH"])
        repo.env["ATTEMPTS"] = str(attempts)
        if writer:
            repo.env["WRITER"] = str(writer)
        repo.env["PATH"] = str(repo.root) + os.pathsep + repo.env["PATH"]
        return attempts

    def test_drain_confirms_accepted_push_after_lost_reply_and_failed_fetch(self):
        repo = self.repo
        target = repo.start("recovery", "recovery.txt")
        before = repo.history()
        attempts = self.instrument()
        repo.cli(target[0], "submit", "--reviewed", target[1], code=1)
        commit = repo.git(repo.origin, "rev-parse", "main")
        self.assertEqual(repo.history(), [commit, *before])
        pending, = json.loads(repo.cli(repo.main, "status"))
        self.assertEqual((pending["state"], pending["commit"]), ("publishing", commit))
        for _ in range(2):
            receipt, = json.loads(repo.cli(repo.main, "drain"))
            self.assertEqual((receipt["state"], receipt["commit"]), ("published", commit))
        self.assertEqual(repo.submit(target)["commit"], commit)
        self.assertEqual(attempts.read_text().splitlines(), ["push"])
        repo.verify_batch(before, commit, (target, "published"))

    def test_main_advances_between_fetch_and_push(self):
        repo = self.repo
        target = repo.start("queued", "queued.txt")
        before = repo.history()
        writer = repo.root / "writer"
        repo.git(repo.root, "clone", repo.origin, writer)
        upstream = repo.commit(writer, "upstream.txt", "concurrent")
        attempts = self.instrument(writer)
        commit = repo.submit(target)["commit"]
        repo.cli(repo.main, "drain")
        self.assertEqual(attempts.read_text().splitlines(), ["push", "push"])
        repo.verify_batch([upstream, *before], commit, (target, "published"))
        self.assertEqual(repo.git(repo.origin, "show", "main:upstream.txt"), "concurrent")
        self.assertEqual(repo.git(repo.origin, "show", "main:queued.txt"), "queued")

    def test_same_contract_rejects_one_of_two_disjoint_changes(self):
        repo = self.repo
        targets = [repo.start(slug, slug + ".txt") for slug in ("left", "right")]
        before = repo.history()

        def submit(target):
            work, sha = target
            result = subprocess.run([sys.executable, fixture.CLI, "submit", "--reviewed", sha,
                                     "--contract", "toolbar"], cwd=work, env=repo.env,
                                    text=True, capture_output=True, timeout=60)
            self.assertIn(result.returncode, (0, 2), result.stderr)
            return result.returncode, target, json.loads(result.stdout)

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = sorted(pool.map(submit, targets))
        self.assertEqual([(code, row["state"]) for code, _, row in results],
                         [(0, "published"), (2, "conflict")])
        (_, winner, published), (_, loser, rejected) = results
        self.assertIn("contract", rejected["reason"])
        repo.verify_batch(before, published["commit"], (winner, "published"), (loser, "conflict"))
        self.assertEqual(repo.git(repo.origin, "ls-tree", "--name-only", "main").splitlines(),
                         [published["task"] + ".txt", "shared.txt"])


if __name__ == "__main__":
    unittest.main()
