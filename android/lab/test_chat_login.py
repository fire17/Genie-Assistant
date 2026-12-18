"""Offline login-item checks. Never touch actual services or user folders."""
import importlib.util
import json
import os
import plistlib
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("chat_login", ROOT / "docs/genie-peer.py")
chat = importlib.util.module_from_spec(spec)
spec.loader.exec_module(chat)


class LoginService(unittest.TestCase):
    def setUp(self):
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(Path, "home", return_value=self.home))
        self.enterContext(patch.object(chat, "HOME", self.home / "private data" / "peers"))
        self.enterContext(patch.object(chat, "HERE", self.home / "test app" / "genie-peer.py"))
        self.python = self.home / "venv" / "bin" / "python"
        self.python.parent.mkdir(parents=True)
        self.python.symlink_to(self.home / "python3")
        self.enterContext(patch.object(sys, "executable", str(self.python)))
        self.enterContext(patch.object(sys, "platform", "darwin"))
        self.enterContext(patch.dict(os.environ, SYNTHETIC_TOKEN="never-copy-env"))
        self.enterContext(patch.object(chat.shutil, "which", return_value="/mock/bin/codex"))
        self.ref = "abcd" * 3
        self.root = chat.folder(self.ref)
        self.root.mkdir(parents=True)
        self.config = self.root / "peer.json"
        self.cfg = dict(scope="agent", via="codex", secret="never-copy-secret", target="never-copy-thread")
        self.config.write_text(json.dumps(self.cfg))
        self.agents = self.home / "Library" / "LaunchAgents"
        self.loaded = False
        self.fail = set()
        self.commands = []

        def launchctl(argv, **kwargs):
            self.assertEqual(argv[0], "/bin/launchctl")
            op = argv[1]
            self.commands.append(argv[1:])
            self.assertIn(op, ("print", "bootstrap", "bootout"))
            if op in self.fail:
                return SimpleNamespace(returncode=1)
            if op == "print":
                return SimpleNamespace(returncode=0 if self.loaded else 1)
            self.loaded = op == "bootstrap"
            return SimpleNamespace(returncode=0)

        self.enterContext(patch.object(chat.subprocess, "run", side_effect=launchctl))

    def service(self, action, **kwargs):
        return chat.login_service(self.ref, action, **kwargs)

    def test_explicit_enable_is_private_scoped_and_idempotent(self):
        self.assertFalse(self.service("status")["enabled"])
        self.assertFalse(self.agents.exists())
        result = self.service("enable")
        self.assertTrue(result["enabled"] and result["loaded"])
        label = result["label"]
        path = self.agents / (label + ".plist")
        self.assertEqual(path.stat().st_mode & 0o777, 0o600)
        raw = path.read_bytes()
        self.assertNotIn(b"never-copy", raw)
        job = plistlib.loads(raw)
        self.assertEqual(job["Label"], label)
        self.assertEqual(job["ProgramArguments"], [str(self.python), str(chat.HERE.resolve()), "_run", self.ref])
        env = job["EnvironmentVariables"]
        self.assertEqual(env["GENIE_CHAT_HOME"], str(chat.HOME.parent.resolve()))
        self.assertEqual(env["GENIE_CHAT_LOGIN"], self.ref)
        self.assertIn("/mock/bin", env["PATH"].split(":"))
        self.assertTrue(job["RunAtLoad"])
        self.assertEqual(job["KeepAlive"], {"SuccessfulExit": False})
        self.assertGreaterEqual(job["ThrottleInterval"], 10)
        self.service("enable")
        self.assertTrue(self.service("status")["loaded"])
        domain = f"gui/{os.getuid()}"
        self.assertEqual([cmd for cmd in self.commands if cmd[0] == "bootstrap"],
                         [["bootstrap", domain, str(path)]])
        self.assertFalse(self.service("disable")["enabled"])
        self.assertEqual(self.commands[-1], ["bootout", domain + "/" + label])
        self.assertFalse(path.exists())
        self.service("disable")
        self.assertEqual(len([cmd for cmd in self.commands if cmd[0] == "bootout"]), 1)

    def test_pending_revoked_and_invalid_channels_cannot_be_enabled(self):
        for change in ({"claim": "example"}, {"revoked": True}, {"scope": "invalid"}):
            self.config.write_text(json.dumps({**self.cfg, **change}))
            with self.assertRaises(ValueError):
                self.service("enable")
        with self.assertRaises(ValueError):
            chat.login_service("../outside", "enable")
        self.assertFalse(self.agents.exists())
        self.assertEqual(self.commands, [])

    def test_unlink_invalidates_waiting_worker_without_booting_itself_out(self):
        self.service("enable")
        with patch.dict(os.environ, GENIE_CHAT_LOGIN=self.ref):
            self.assertTrue(chat.login_allowed(self.ref))
            self.assertFalse(chat.login_allowed("a" * 12))
            self.config.write_text(json.dumps({**self.cfg, "revoked": True}))
            self.assertFalse(chat.login_allowed(self.ref))
            self.commands.clear()
            self.service("disable", unload=False)
            self.assertEqual(self.commands, [])
            self.assertEqual(list(self.agents.iterdir()), [])
            self.config.write_text(json.dumps(self.cfg))
            self.assertFalse(chat.login_allowed(self.ref))

    def test_launch_failure_rolls_back_and_unload_failure_is_reported(self):
        self.fail.add("bootstrap")
        with self.assertRaises(OSError):
            self.service("enable")
        self.assertEqual(list(self.agents.iterdir()), [])
        self.fail = {"bootout"}
        self.service("enable")
        with self.assertRaises(OSError):
            self.service("disable")
        self.assertTrue(self.service("status")["enabled"])

    def test_conflicting_job_is_never_overwritten_or_removed(self):
        self.loaded = True
        with self.assertRaises(ValueError):
            self.service("enable")
        self.loaded = False
        name = self.service("enable")["label"]
        self.service("disable")
        self.commands.clear()
        path = self.agents / (name + ".plist")
        other = plistlib.dumps({"Label": "unrelated"})
        path.write_bytes(other)
        for action in ("enable", "disable"):
            with self.assertRaises(ValueError):
                self.service(action)
        self.assertEqual(self.commands, [])
        self.assertEqual(path.read_bytes(), other)

    def test_unsupported_platforms_use_no_service_commands(self):
        with patch.object(sys, "platform", "linux"):
            self.assertFalse(self.service("status")["supported"])
            self.assertFalse(self.service("disable")["supported"])
            with self.assertRaises(ValueError):
                self.service("enable")
        self.assertEqual(self.commands, [])
        self.assertFalse(self.agents.exists())


if __name__ == "__main__":
    unittest.main()
