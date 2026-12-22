"""Local-only publication boundaries, no hosted connections or device access."""
from concurrent.futures import ThreadPoolExecutor
import json
import time
import sys
import unittest

if __package__:
    from . import test_parallel_cli as fixture
else:
    import test_parallel_cli as fixture

sys.path.insert(0, str(fixture.CLI.parent))
from parallel import reject_private, release_notes


class Safety(fixture.ParallelCliTests):
    # Share fixture machinery without rerunning the base cases.
    test_concurrent_submissions_share_one_push_and_retry_is_idempotent = None
    test_conflict_does_not_block_independent_submission = None

    def test_detached_tasks_sleep_without_holding_a_shared_lock(self):
        jobs = [self.start(name, name + ".txt") for name in ("detached", "companion")]
        for work, sha in jobs:
            state = self.cli(work, "submit", "--reviewed", sha, "--detach")
            self.assertEqual(json.loads(state)["state"], "queued")
        stop = time.monotonic()+30
        while True:
            rows = json.loads(self.cli(self.main, "status"))
            if all(r["state"] == "published" for r in rows):
                break
            self.assertLess(time.monotonic(), stop, rows)
            time.sleep(.25)
        self.assertEqual(len({r["commit"] for r in rows}), 1)
        self.assertEqual(len(self.history()), 2)
        # A new untracked file must prevent the cleanup command from removing the task.
        keep = jobs[0][0]/"keep.txt"
        keep.write_text("not committed")
        self.cli(self.main, "finish", "detached", code=1)
        self.assertTrue(keep.exists())
        self.cli(self.main, "finish", "companion")
        self.assertFalse(jobs[1][0].exists())

    def test_notes(self):
        path = self.root / "src/chat/releases.json"
        path.parent.mkdir(parents=True)
        old = {"version": 14}
        path.write_text(json.dumps([old]))
        rows = [dict(he="א", en="A"), dict(he="ב", en="B")]
        release_notes(self.root, 17, rows)
        first, previous = json.loads(path.read_bytes())
        self.assertEqual(previous, old)
        self.assertEqual(first["stage"], "development")
        self.assertNotIn("cohort", first)
        self.assertEqual(first["changes"], dict(en=["A", "B"], he=["א", "ב"]))

    def test_private_text(self):
        for text in [b"GC1-" + b"a"*64, b"GENIE-ASSISTANT " + b"a"*64 + b":" + b"Z"*20,
                     b"GDU1-" + b"b"*64, b"/Us" + b"ers/person/Downloads/"]:
            with self.assertRaises(ValueError):
                reject_private(text)
        reject_private(b"Review the GENIE-ASSISTANT invitation format")

    def test_git_redirect_fails_closed(self):
        self.env["GIT_WORK_TREE"] = str(self.main)
        self.cli(self.main, "drain", code=1)
        self.assertEqual((self.main / "scratch.txt").read_text(), "local only\n")

    def test_one_invalid_source_does_not_block_next_task(self):
        a = self.start('broken', 'invalid.json')
        b = self.start('fine', 'output.txt')
        with ThreadPoolExecutor(max_workers=2) as pool:
            future = pool.submit(self.cli, a[0], "submit", "--reviewed", a[1], code=2)
            good = pool.submit(self.submit, b)
            self.assertEqual(json.loads(future.result())["state"], "invalid")
            self.assertEqual(good.result()["state"], "published")
        self.assertEqual(self.git(self.origin, 'ls-tree', '--name-only', 'main').splitlines(),
                         ['output.txt','shared.txt'])

    def test_concurrent_edits_in_same_file(self):
        writer = self.root / "writer"
        self.git(self.root, "clone", self.origin, writer)
        content = "\n".join(str(i) for i in range(32))
        self.commit(writer, "shared.txt", content)
        self.git(writer, "push", "origin", "main")
        jobs = []
        for slug, line in [('north', '10'), ('south', '28')]:
            self.cli(self.main, 'start', slug)
            work = self.root / ('Genie-work-'+slug)
            jobs.append((work,self.commit(work, 'shared.txt', content.replace(line, slug))))
        with ThreadPoolExecutor(max_workers=2) as pool:
            a,b = pool.map(self.submit, jobs)
        self.assertEqual(a["commit"], b["commit"])
        self.assertEqual(self.git(self.origin, "show", "main:shared.txt"),
                         content.replace('10','north').replace('28','south'))


if __name__ == '__main__':
    unittest.main()
