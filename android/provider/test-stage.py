"""Offline checks for optional preloading. No real executable or signing material."""
import contextlib
import hashlib
import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import stage


class Preload(unittest.TestCase):
    def test_stage(self):
        header = b'\x7fELF\x02\x01' + bytes(12) + b'\xb7\0'
        digest = hashlib.sha256(header).hexdigest().encode()
        with tempfile.TemporaryDirectory() as temp, patch.object(stage, 'metadata', return_value=('7001', '0.7.1')):
            apk = Path(temp) / 'sample.apk'
            out = Path(temp) / 'stage'

            def fixture(data):
                with zipfile.ZipFile(apk, 'w') as z:
                    z.writestr(stage.SERVER, data)
                    z.writestr('assets/runtime.sha256', digest)
                    z.writestr('assets/LICENSE', b'license')
                    z.writestr('assets/NOTICE', b'notice')

            fixture(header + b'modified')
            with self.assertRaisesRegex(SystemExit, 'digest mismatch'):
                stage.stage(apk, out)
            self.assertFalse(out.exists())
            fixture(header)
            with contextlib.redirect_stdout(io.StringIO()):
                stage.stage(apk, None)
                self.assertFalse(out.exists())
                stage.stage(apk, out)
            with self.assertRaises(FileExistsError):
                stage.stage(apk, out)
            self.assertEqual((out / stage.SERVER).read_bytes(), header)
            self.assertEqual((out / 'assets/codex/version.txt').read_bytes(), b'7001')
            self.assertEqual((out / 'assets/codex/runtime.sha256').read_bytes(), digest)
            self.assertEqual((out / 'assets/codex/LICENSE').read_bytes(), b'license')
            self.assertEqual((out / 'assets/codex/NOTICE').read_bytes(), b'notice')
            with zipfile.ZipFile(apk, 'a') as z:
                z.writestr('classes.dex', b'extra')
            with self.assertRaisesRegex(SystemExit, 'one ARM64 server'):
                stage.stage(apk, None)


if __name__ == '__main__':
    unittest.main()
