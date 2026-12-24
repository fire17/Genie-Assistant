"""Keep Android checks on every build input, including mixed mobile pushes."""
import fnmatch
from pathlib import Path
import re
import subprocess
import unittest

from promotion_checks import REQUIRED
from release_channel import triggers

ROOT = Path(__file__).resolve().parents[1]
WORKFLOWS = ROOT / '.github/workflows'
CHECKS = (WORKFLOWS / 'android-checks.yml').read_text()
BUILD = (WORKFLOWS / 'android-build.yml').read_text()
PREVIEW = (WORKFLOWS / 'preview.yml').read_text()


def exclusions(workflow):
    # Accept only the simple subtree and filename forms exercised here.
    header = workflow.split('permissions:', 1)[0]
    _, block = header.split('    paths-ignore:\n')
    rules = []
    for line in block.splitlines():
        if not line.strip() or line.lstrip().startswith('#'):
            continue
        rule = re.fullmatch(r"      - '([a-zA-Z0-9_.-]+(?:/[a-zA-Z0-9_.-]+)*(?:/\*\*|\*[a-zA-Z0-9_.-]*)?)'", line)
        if not rule:
            raise ValueError('Review changed Android push path syntax')
        rules.append(rule[1])
    return rules


IGNORED = exclusions(CHECKS)


def ignored(path):
    for rule in IGNORED:
        if rule.endswith('/**') and path.startswith(rule[:-2]):
            return True
        if rule.count('/') == path.count('/') and fnmatch.fnmatchcase(path, rule):
            return True
    return False


class WorkflowPaths(unittest.TestCase):
    def test_unrecognized_exclusions_require_review(self):
        with self.assertRaises(ValueError):
            exclusions(CHECKS.replace("'ios/**'", "android/**"))

    def test_android_and_mixed_changes_keep_the_full_gate(self):
        self.assertIn('  workflow_dispatch:\n  pull_request:\n  push:\n    branches: [main]', CHECKS)
        self.assertIn('    paths-ignore:\n', CHECKS)
        self.assertEqual(set(re.findall(r'^  ([a-z-]+):$', CHECKS.split('jobs:\n', 1)[1], re.M)), REQUIRED)
        files = subprocess.check_output(['git', 'ls-files', '-z'], cwd=ROOT).decode().split('\0')
        self.assertFalse(triggers(BUILD, [p for p in files if p and ignored(p)]))
        for path in ('docs/demo/index.html', 'android/app/New.java', 'src/chat/room.js',
                     'src/visual/next.js', 'android/test-new.cjs', 'unknown.txt'):
            self.assertFalse(all(map(ignored, ['docs/iphone/app.html', path])), path)

    def test_iphone_and_tracker_still_have_preview_checks(self):
        self.assertTrue(all(map(ignored, ['src/iphone/chats.css', 'docs/iphone/app.html',
                                      'docs/sw.js', 'docs/index.html', 'docs/web-release.json',
                                      'scripts/test-iphone-mobile.cjs', 'requirements.json',
                                      'docs/Genie-Requirements.md', 'ios/Genie/Genie.swift'])))
        self.assertIn('on: [push, pull_request]', PREVIEW)
        self.assertIn('python3 scripts/requirements.py --check', PREVIEW)
        self.assertIn('node android/test-broadcast.cjs --web-only', PREVIEW)
        self.assertIn('node android/test-broadcast.cjs\n', CHECKS)


if __name__ == '__main__':
    unittest.main()
