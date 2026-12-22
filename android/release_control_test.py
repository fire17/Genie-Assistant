"""Offline policy lifecycle and publication tests with disposable signing material."""
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch
import release_control as rc


class Policy(unittest.TestCase):
    def test_renewal_only(self):
        def allowed(event, action):
            return rc.authorized_event({'GITHUB_EVENT_NAME': event, 'CONTROL_ACTION': action})
        self.assertTrue(allowed('schedule', 'refresh'))
        self.assertTrue(allowed('workflow_dispatch', 'freeze 265'))
        for action in ['open 265', 'init', 'freeze 265', 'cancel 265', 'refresh 123', 'recover 3 2']:
            self.assertFalse(allowed('schedule', action))
        self.assertFalse(allowed('push', 'refresh'))

    def test_lifecycle(self):
        engine = rc.ROOT/'app/ReleaseControl.java'
        with tempfile.TemporaryDirectory() as t:
            subprocess.run(['javac', '--release', '8', '-d', t, rc.ROOT/'app/UpdateFeed.java',
                            engine if engine.exists() else rc.ROOT/'ReleaseControl.java'], check=True)
            subprocess.run(['javac', '-cp', t, '-d', t, rc.ROOT/'ReleaseControlTool.java',
                            rc.ROOT/'tests/ReleaseControlTest.java'], check=True)
            subprocess.run(['java', '-ea', '-cp', t, 'io.akeyo.genie.qa.ReleaseControlTest'], check=True)

    def test_publication(self):
        files = {}
        def inspect():
            import hashlib
            return {k: 'sha256:' + hashlib.sha256(v).hexdigest() for k, v in files.items()}

        def upload(*args):
            self.assertEqual((args[0], args[2]), ('release', 'genie-qa'))
            if args[1] == 'download':
                (Path(args[-1])/args[4]).write_bytes(files[args[4]])
                return
            self.assertEqual(args[1], 'upload')
            entry = Path(args[3])
            self.assertIn(entry.name, {rc.NAME, rc.RESERVE})
            if entry.name == rc.NAME and fail:
                files.pop(rc.NAME, None)
                raise OSError('Synthetic interruption')
            files[entry.name] = entry.read_bytes()

        def sign(root):
            prev = root/'previous.bin'
            (root/rc.NAME).write_bytes((prev.read_bytes() if prev.exists() else b'') + b'+')

        with patch.object(rc, 'inspect', inspect), patch.object(rc, 'gh', upload), patch.object(rc, 'sign', sign):
            for fail in (False, True, False):
                with tempfile.TemporaryDirectory() as t:
                    if fail:
                        with self.assertRaises(OSError):
                            rc.publish(Path(t))
                    else:
                        rc.publish(Path(t))
            self.assertEqual(files, {rc.NAME: b'+++', rc.RESERVE: b'+++'})


if __name__ == '__main__':
    unittest.main()
