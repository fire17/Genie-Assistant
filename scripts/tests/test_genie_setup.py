"""Finder helper tests use a temporary stand-in for uv and never start a host."""

from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

HELPER = Path(__file__).resolve().parents[1] / "connect-providers.command"
CHANNEL = "ca11abcdef12"

FAKE_UV = r"""#!/bin/zsh -f
[[ $1 == run && $2 == --offline && $3 == --no-python-downloads && $4 == --script && $5 == "$EXPECTED" ]] || exit 2
shift 5
print -r -- "$*" >> "$HOME/calls"
[[ $1 != $FAIL ]] || exit 1
case $1 in
  doctor) printf '{"transport":{"ready":true},"providers":[{"id":"codex","status":"signin"},{"id":"antigravity","status":"%s"}]}' "$GOOGLE" ;;
  pair) print '{"paired":true,"channel":"ca11abcdef12","ignored":"sensitive"}' ;;
  status) printf '{"online":true,"paired":%s}' "$PAIRED" ;;
  stop) print '{"stopped":true}' ;;
  autostart) print '{"enabled":true,"channel":"ca11abcdef12"}' ;;
  run) ;;
  *) exit 2 ;;
esac
"""


@unittest.skipUnless(sys.platform == "darwin", "requires macOS plutil")
class FinderSetup(unittest.TestCase):
    def launch(self, keys, calls, **changes):
        with tempfile.TemporaryDirectory() as temp:
            base = Path(temp)
            uv = base / "uv"
            uv.write_text(FAKE_UV)
            uv.chmod(0o700)
            link = base / "Genie Setup.command"
            link.symlink_to(HELPER)
            log = base / "calls"
            log.touch()
            env = dict(
                HOME=temp,
                PATH=temp,
                EXPECTED=str(HELPER.with_name("genie_providers.py")),
                GOOGLE="signin",
                PAIRED="true",
                FAIL="",
            )
            result = subprocess.run(
                [link],
                input=keys + "\n",
                text=True,
                cwd=temp,
                env={**env, **changes},
                capture_output=True,
                timeout=10,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(result.stderr, "")
            self.assertEqual(log.read_text().splitlines(), calls)
            return result.stdout

    def test_opening_is_inert_and_input_is_restricted(self):
        self.launch("", [])
        self.launch("2\n--enable\n", [])

    def test_pairing_hands_control_to_cli_without_arguments(self):
        output = self.launch("1\n", ["doctor", "pair"])
        self.assertIn("codex login", output)
        self.assertIn(CHANNEL, output)
        self.assertNotIn("sensitive", output)

    def test_google_needs_pairing_available_cli_and_consent(self):
        self.launch("2\n\n", ["status"], PAIRED="false")
        self.launch("2\n\n", ["status", "doctor"], GOOGLE="missing")
        self.launch("2\n\n\n", ["status", "doctor"])
        self.launch("2\n\nyes\n", ["status", "doctor", "stop"], FAIL="stop")
        self.launch(
            f"2\n{CHANNEL}\nyes\n",
            [f"status {CHANNEL}", "doctor", f"stop {CHANNEL}", f"run {CHANNEL} --antigravity"],
        )

    def test_status_stop_resume_and_login_are_separate(self):
        self.launch("3\n\n", ["status", "autostart --status"])
        self.launch("4\n\nyes\n", ["status", "stop"])
        self.launch("6\n\n", ["status", "run"])
        self.launch("5\n\n\n", ["status"])
        self.launch("5\n\nyes\n", ["status", "stop", "autostart --enable"])


if __name__ == "__main__":
    unittest.main()
