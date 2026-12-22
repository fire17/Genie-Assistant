"""Exercise the release queue through its CLI using local Git repositories only."""

from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest


CLI = Path(__file__).resolve().parents[1] / "parallel.py"


class ParallelCliTests(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()
        self.origin = self.root / "origin.git"
        self.main = self.root / "checkout"
        # No inherited credentials, Git configuration, repository or network transport.
        self.env = {
            "HOME": str(self.root), "PATH": os.defpath, "TMPDIR": str(self.root),
            "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": os.devnull,
            "GIT_ALLOW_PROTOCOL": "file", "GIT_TERMINAL_PROMPT": "0",
            "GIT_AUTHOR_NAME": "Fixture", "GIT_AUTHOR_EMAIL": "fixture@example.invalid",
            "GIT_COMMITTER_NAME": "Fixture", "GIT_COMMITTER_EMAIL": "fixture@example.invalid",
            "GENIE_PARALLEL_LOCAL": "1", "PYTHONDONTWRITEBYTECODE": "1",
        }
        self.git(self.root, "init", "--bare", "--initial-branch=main", self.origin)
        self.git(self.origin, "config", "core.logAllRefUpdates", "true")
        self.git(self.root, "clone", self.origin, self.main)
        self.git(self.main, "symbolic-ref", "HEAD", "refs/heads/main")
        self.base = self.commit(self.main, "shared.txt", "initial")
        self.git(self.main, "push", "-u", "origin", "main")

        (self.main / "shared.txt").write_text("staged change\n")
        self.git(self.main, "add", "shared.txt")
        (self.main / "shared.txt").write_text("unstaged change\n")
        (self.main / "scratch.txt").write_text("local only\n")

    def invoke(self, cwd, *args, code=0):
        result = subprocess.run(args, cwd=cwd, env=self.env, text=True, capture_output=True, timeout=60)
        self.assertEqual(result.returncode, code, f"{args}\n{result.stdout}\n{result.stderr}")
        return result.stdout.strip()

    def git(self, cwd, *args):
        return self.invoke(cwd, "git", *args)

    def cli(self, cwd, *args, code=0):
        return self.invoke(cwd, sys.executable, CLI, *args, code=code)

    def commit(self, cwd, name, content):
        (cwd / name).write_text(content + "\n")
        self.git(cwd, "add", name)
        self.git(cwd, "commit", "-m", content)
        return self.git(cwd, "rev-parse", "HEAD")

    def start(self, slug, name):
        self.cli(self.main, "start", slug)
        work = self.root / f"Genie-work-{slug}"
        self.assertEqual(self.git(work, "branch", "--show-current"), f"genie/work/{slug}")
        self.assertEqual(self.git(work, "rev-parse", "HEAD"), self.git(self.origin, "rev-parse", "main"))
        return work, self.commit(work, name, slug)

    def submit(self, target, code=0):
        work, sha = target
        output = self.cli(work, "submit", "--reviewed", sha, code=code)
        result = json.loads(output.splitlines()[-1])
        self.assertEqual(result["state"], "published" if code == 0 else "conflict")
        return result

    def history(self):
        return self.git(self.origin, "reflog", "show", "--format=%H", "refs/heads/main").splitlines()

    def verify_batch(self, before, commit, *targets):
        # A single ref update with one parent, no side branches or side commit ancestry.
        self.assertEqual(self.history(), [commit, *before])
        self.assertEqual(self.git(self.origin, "rev-list", "--parents", "-1", "main"), f"{commit} {before[0]}")
        self.assertEqual(self.git(self.origin, "for-each-ref", "--format=%(refname)"), "refs/heads/main")
        records = json.loads(self.cli(self.main, "status"))
        self.assertEqual(len(records), len(targets))
        by_sha = {row["sha"]: row for row in records}
        for (_, sha), state in targets:
            self.assertEqual(by_sha[sha]["state"], state)
            if state == "published":
                self.assertEqual(by_sha[sha]["commit"], commit)
        self.assertEqual(self.git(self.main, "rev-parse", "HEAD"), self.base)
        self.assertEqual(self.git(self.main, "show", ":shared.txt"), "staged change")
        self.assertEqual((self.main / "shared.txt").read_text(), "unstaged change\n")
        self.assertEqual((self.main / "scratch.txt").read_text(), "local only\n")
        self.assertEqual(self.git(self.main, "status", "--porcelain"), "MM shared.txt\n?? scratch.txt")

    def test_concurrent_submissions_share_one_push_and_retry_is_idempotent(self):
        a = self.start("alpha", "alpha.txt")
        b = self.start("beta", "beta.txt")
        before = self.history()
        with ThreadPoolExecutor(max_workers=2) as pool:
            first, second = pool.map(self.submit, [a, b])
        commit = first["commit"]
        self.assertEqual(second["commit"], commit)
        self.assertEqual(self.submit(a)["commit"], commit)
        self.verify_batch(before, commit, (a, "published"), (b, "published"))
        self.assertEqual(self.git(self.origin, "ls-tree", "--name-only", "main").splitlines(),
                         ["alpha.txt", "beta.txt", "shared.txt"])
        for slug in ("alpha", "beta"):
            self.assertEqual(self.git(self.origin, "show", f"main:{slug}.txt"), slug)

    def test_conflict_does_not_block_independent_submission(self):
        stale = self.start("stale", "shared.txt")
        writer = self.root / "writer"
        self.git(self.root, "clone", self.origin, writer)
        self.commit(writer, "shared.txt", "upstream")
        self.git(writer, "push", "origin", "main")
        # This checkout must start from the new remote tip despite the dirty, older main.
        sibling = self.start("sibling", "sibling.txt")
        before = self.history()
        with ThreadPoolExecutor(max_workers=2) as pool:
            conflict = pool.submit(self.submit, stale, 2)
            success = pool.submit(self.submit, sibling)
            conflict.result()
            commit = success.result()["commit"]
        self.verify_batch(before, commit, (stale, "conflict"), (sibling, "published"))
        self.assertEqual(self.git(self.origin, "show", "main:shared.txt"), "upstream")
        self.assertEqual(self.git(self.origin, "show", "main:sibling.txt"), "sibling")


if __name__ == "__main__":
    unittest.main()
