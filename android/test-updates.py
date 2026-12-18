"""Offline update checks. No signing key, phone, repository writes or network."""
from pathlib import Path
import hashlib
import os
import subprocess
import tempfile
import unittest
from unittest.mock import patch
import publish_updates as updates

ROOT = Path(__file__).resolve().parent


def digest(data):
    return 'sha256:'+hashlib.sha256(data).hexdigest()


class Channel(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        for folder, name in [('arm64', 'Genie-arm64.apk'), ('universal', 'Genie.apk')]:
            (self.root/folder).mkdir()
            (self.root/folder/name).write_bytes(folder.encode())
        self.assets = {'Genie-8.apk': b'8', 'Genie-9.apk': b'9', 'update.txt': b'prior', 'other': b'other'}
        self.ops = []
        self.fault = ''

    def release(self):
        return {name: {'digest': digest(data)} for name, data in self.assets.items()}

    def github(self, command, op, tag, *args):
        self.assertEqual((command, tag), ('release', 'genie-qa'))
        if op == 'download':
            (Path(args[-1])/'update.txt').write_bytes(self.assets['update.txt'])
        elif op == 'upload':
            path = Path(args[0])
            self.ops.append(path.name)
            if '--clobber' in args:
                self.assets.pop(path.name, None)
            if self.fault == path.name:
                self.fault = ''
                raise subprocess.CalledProcessError(1, 'upload')
            self.assets[path.name] = path.read_bytes()
        elif op == 'delete-asset':
            del self.assets[args[0]]
        else:
            self.fail('Unexpected operation')

    def publish(self):
        def verify(apk, version, arm64):
            return hashlib.sha256(apk.read_bytes()).hexdigest()
        with patch.object(updates, 'gh', self.github), patch.object(updates, 'release', self.release), \
                patch.object(updates, 'verify', verify):
            updates.publish(self.root, 10)

    def test_publication(self):
        self.publish()
        self.assertEqual(self.ops, ['Genie-10-arm64.apk', 'Genie-10.apk', 'update.txt'])
        self.assertEqual(self.assets['update.txt'].decode(),
                         'qa1 10 5 '+digest(b'arm64')[7:]+' 9 '+digest(b'universal')[7:]+'\n')
        self.assertEqual(set(self.assets), set(self.ops) | {'Genie-9.apk', 'other'})

    def test_stale(self):
        self.assets['Genie-11-arm64.apk'] = b'11'
        self.publish()
        self.assertFalse(self.ops)

    def test_no_replacement(self):
        self.assets['Genie-10-arm64.apk'] = b'other'
        with self.assertRaises(ValueError):
            self.publish()
        self.assertFalse(self.ops)

    def test_partial(self):
        self.fault = 'Genie-10.apk'
        with self.assertRaises(subprocess.CalledProcessError):
            self.publish()
        self.assertEqual(self.assets['update.txt'], b'prior')

    def test_restore(self):
        self.fault = 'update.txt'
        with self.assertRaises(subprocess.CalledProcessError):
            self.publish()
        self.assertEqual(self.assets['update.txt'], b'prior')

    def test_signer_and_package(self):
        path = self.root/'arm64/Genie-arm64.apk'
        cert = 'Signer #1 certificate SHA-256 digest: '+updates.QA_CERT
        info = "package: name='io.akeyo.genie.qa' versionCode='10' versionName='QA'\nnative-code: 'arm64-v8a'"
        def check(signature, manifest):
            with patch.dict(os.environ, ANDROID_HOME='sdk'), patch.object(subprocess, 'check_output', side_effect=[signature, manifest]):
                return updates.verify(path, 10, True)
        self.assertEqual(check(cert, info), digest(b'arm64')[7:])
        for bad, invalid in [(cert+'x', info), (cert+'\n'+cert, info), (cert, info.replace('qa', 'other')),
                             (cert, info.replace('10', '11')), (cert, info.replace('arm64-v8a', 'x86'))]:
            with self.assertRaises(ValueError):
                check(bad, invalid)

    def test_non_modal_integration(self):
        source = (ROOT/'app/AppUpdates.java').read_text()
        self.assertNotIn('AlertDialog', source)
        for guard in ['.surface.updateSafe()', 'WindowInsets.Type.ime()', 'ChatCallService.inCall()',
                      'View.LAYOUT_DIRECTION_RTL', 'setFilterTouchesWhenObscured(true)', 'setFocusable(false)',
                      'ACTION_INSTALL_PACKAGE', 'FLAG_GRANT_READ_URI_PERMISSION', 'canRequestPackageInstalls()']:
            self.assertIn(guard, source)
        self.assertIn('AppUpdates.pause(this)', (ROOT/'app/GenieChat.java').read_text())
        self.assertIn('boolean updateSafe()', (ROOT/'app/GenieSurface.java').read_text())

    def test_policy(self):
        self.assertIn(updates.QA_CERT, (ROOT/'app/UpdateFeed.java').read_text())
        subprocess.run(['javac', '--release', '8', '-d', self.root, ROOT/'app/UpdateFeed.java',
                        ROOT/'tests/UpdateFeedTest.java'], check=True)
        subprocess.run(['java', '-cp', self.root, 'io.akeyo.genie.qa.UpdateFeedTest'], check=True)


if __name__ == '__main__':
    unittest.main()
