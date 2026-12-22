"""Fast integration checks using disposable public sources, without Git or a device."""

import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))
import parallel_checks as checks


class Checks(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        (self.root / "docs").mkdir()

    def test_only_deterministic_outputs(self):
        for name in ("Genie-Requirements.json", "demo/index.html", "mesh/index.html", "iphone/app.css",
                     "iphone/irohman_web.js", "composer/512.png", "web-release.json", "VISION.md"):
            self.assertTrue(checks.generated("docs/" + name), name)
        for name in ("requirements.json", "VISION.md", "docs/agent.txt", "docs/device/irohman_web.js",
                     "docs/mesh/RESEARCH.md", "docs/library/audio/demo.mp3", "docs/iphone/telegram.js",
                     "docs/iphone/wa/worker.js", "docs/iphone/icon-180.png", "docs/iphone/app.html.old",
                     "docs/Genie-Requirements.txt", "docs/composer/notes.md", "docs/../docs/index.html"):
            self.assertFalse(checks.generated(name), name)

    def test_real_tracker_uses_merged_input_and_rejects_duplicate(self):
        (self.root / "scripts").mkdir()
        for name in ("requirements.py", "tree.html", "vision.html"):
            shutil.copy(SCRIPTS / name, self.root / "scripts")
        (self.root / "VISION.md").write_text("- Example")
        item = dict(id="R-1", request="Example", vision=1, progress=1, priority=1, quality="test", note="Merged")
        branch = dict(id="B", name="Example", items=[item])
        area = dict(id="A", name="Example", rank=1, scope="current", branches=[branch])
        source = self.root / "requirements.json"
        data = dict(reviewed="2026-12-22", areas=[area])
        source.write_text(json.dumps(data))
        checks.check(self.root, {"requirements.json", "VISION.md"})
        self.assertIn("Merged", (self.root / "docs/Genie-Requirements.html").read_text())
        self.assertEqual((self.root / "docs/Genie-Requirements.json").read_bytes(), source.read_bytes())
        branch["items"].append(item)
        source.write_text(json.dumps(data))
        with self.assertRaisesRegex(RuntimeError, "requirements.py"):
            checks.check(self.root, {"requirements.json"})

    def test_combined_changes_build_each_target_once(self):
        for name in checks._OUTPUTS:
            path = self.root / name
            path.parent.mkdir(exist_ok=True)
            path.write_text("old")
        with patch.object(checks, "_run") as run:
            checks.check(self.root, {"src/chat/removed.js", "src/visual/view.js",
                                     "src/composer/engine/writer.js", "android/app/telegram.js"})
        scripts = [call.args[2] for call in run.call_args_list if call.args[2] != "--check"]
        self.assertEqual(scripts, ["src/chat/build.cjs", "scripts/test-link-preview.cjs",
                                   "src/composer/build.cjs", "android/pack.cjs"])
        pack = next(c for c in run.call_args_list if c.args[2] == "android/pack.cjs")
        self.assertFalse(Path(pack.args[3]).parent.exists())
        with patch.object(checks, "_run") as run:
            checks.check(self.root, {"docs/mesh/RESEARCH.md", "android/app/Widget.java"})
            run.assert_not_called()

    def test_checks_syntax_without_running_source(self):
        for name, body in (("bad.py", "if :"), ("bad.js", "let = ;"), ("bad.json", "{"), ("bad.sh", "if then")):
            (self.root / name).write_text(body)
            with self.assertRaisesRegex((RuntimeError, ValueError), name):
                checks.check(self.root, {name})
        (self.root / "ok.js").write_text("throw Error('do not execute')")
        checks.check(self.root, {"ok.js"})

    def test_authored_instructions_are_never_overwritten(self):
        text = self.root / "docs/agent.txt"
        text.write_text("Keep my hand-written guide")
        (self.root / "docs/genie-peer.py").write_text("pass")
        with self.assertRaisesRegex(ValueError, "checksum"):
            checks.check(self.root, {"docs/genie-peer.py"})
        self.assertEqual(text.read_text(), "Keep my hand-written guide")

    def test_rejects_escaping_paths_and_redirected_outputs(self):
        (self.root / "docs/index.html").symlink_to("../README.md")
        for name in ("../outside.js", "/outside.js", "src/chat/build.cjs"):
            with self.assertRaises(ValueError):
                checks.check(self.root, {name})


if __name__ == "__main__":
    unittest.main()
