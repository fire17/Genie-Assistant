"""Offline cross-language and promotion checks. Synthetic inputs only."""
import hashlib
import io
from pathlib import Path
import secrets
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import direct_updates as direct


ROOT = Path(__file__).resolve().parent
CODES = ['GDU1-'+secrets.token_hex(32) for _ in range(3)]
SHA = [hashlib.sha256(content).hexdigest() for content in (b'arm', b'all')]
LINE = f'qa1 101 3 {SHA[0]} 3 {SHA[1]}'


class Direct(unittest.TestCase):
    def test_cross_language(self):
        one = direct.manifest(LINE, CODES[:2], 60)
        two = direct.manifest(LINE, CODES[:1], 60)
        self.assertFalse(any(code.encode() in one+two for code in CODES))
        self.assertNotIn(two.splitlines()[2], one)
        data = ('\n'.join(CODES)+'\n'+LINE.replace('101 ', '100 ')+'\n').encode()+one+two
        with tempfile.TemporaryDirectory() as out:
            subprocess.run(['javac', '--release', '8', '-d', out, ROOT/'app/UpdateFeed.java',
                            ROOT/'tests/DirectUpdateTest.java'], check=True)
            subprocess.run(['java', '-cp', out, 'io.akeyo.genie.qa.DirectUpdateTest'], input=data, check=True)

    def test_invalid_recipients(self):
        for text in ('', 'phone number', CODES[0]+'\n'+CODES[0], CODES[0]+'x'):
            with patch('sys.stdin', io.StringIO(text)), self.assertRaises(ValueError):
                direct.recipients()
        for ttl in (0, 1441):
            with self.assertRaises(ValueError):
                direct.manifest(LINE, CODES, ttl)

    def test_manual_only(self):
        row = dict(id=25, path='.github/workflows/android-build.yml', event='workflow_dispatch',
                   head_branch='main', status='completed', conclusion='success',
                   repository=dict(full_name=direct.REPO), head_repository=dict(full_name=direct.REPO),
                   actor=dict(login=direct.REPO.split('/')[0]), head_sha='a'*40,
                   run_attempt=1, run_number=101, display_title='build')
        for mutation in (dict(event='push'), dict(actor=dict(login='other')), dict(conclusion='failure'),
                         dict(head_repository=dict(full_name='fork/test'))):
            with patch.object(direct, 'gh', return_value=direct.json.dumps({**row, **mutation})), self.assertRaises(ValueError):
                direct.run_info('25', 'build')

    def test_build_manifest(self):
        payloads = {'Genie.apk': b'all', 'Genie-arm64.apk': b'arm', 'Genie.ui': b'ui'}
        pin = ('a'*40, 1, 101, 'build')
        report = dict(sha=pin[0], run=25, attempt=1, version=101, files={
            name: dict(size=len(data), sha256=hashlib.sha256(data).hexdigest())
            for name, data in payloads.items()})
        def download(*args):
            self.assertEqual(args[:3], ('run','download','25'))
            target = Path(args[args.index('--dir')+1])
            target.mkdir()
            file = {'Genie-packages':'packages.json', 'Genie-APK':'Genie.apk',
                    'Genie-APK-arm64':'Genie-arm64.apk', 'Genie-UI':'Genie.ui'}[args[4]]
            (target/file).write_bytes(direct.json.dumps(report).encode() if file=='packages.json' else payloads[file])
        def verify(apk, version, arm):
            return hashlib.sha256(apk.read_bytes()).hexdigest(), 'cert'
        def assemble():
            with tempfile.TemporaryDirectory() as temp, patch.object(direct, 'gh', side_effect=download), \
                    patch.object(direct, 'verify', side_effect=verify), patch.object(direct, 'verify_ui'):
                return direct.packages(Path(temp), '25', pin)[0]
        self.assertEqual(assemble(), LINE)
        for key in payloads:
            with patch.dict(payloads, {key:b'bad'}), self.assertRaises(ValueError):
                assemble()
        for field in ('attempt','sha','run','version'):
            with patch.dict(report, {field:9}), self.assertRaises(ValueError):
                assemble()

    def test_staged_only_then_advertise(self):
        for fault in ('', 'partial', 'mismatch', 'newer', 'gate', 'offline'):
            with self.subTest(fault=fault), tempfile.TemporaryDirectory() as out:
                root = Path(out)
                files = {root/'Genie-101-arm64.apk':'sha256:'+SHA[0], root/'Genie-101.apk':'sha256:'+SHA[1]}
                state = {direct.FEED:'old'}
                if fault=='newer':
                    state['Genie-102.apk']='new'
                def upload(cmd, op, tag, path, *args):
                    self.assertEqual((cmd,op,tag),('release','upload','genie-direct'))
                    self.assertIn(direct.REPO, args)
                    path = Path(path)
                    if path in files:
                        self.assertNotIn('--clobber', args)
                        if fault=='partial' and 'arm64' not in path.name:
                            raise ValueError()
                        state[path.name]='bad' if fault=='mismatch' else files[path]
                    else:
                        self.assertEqual(path.name, direct.FEED)
                        state[path.name]='sha256:'+hashlib.sha256(path.read_bytes()).hexdigest()
                with patch.object(direct,'assets',side_effect=lambda:dict(state)), patch.object(direct,'gh',side_effect=upload), \
                        patch.object(direct,'anonymous',side_effect=ValueError() if fault=='offline' else None):
                    gates=iter([True, fault!='gate'])
                    def recheck():
                        if not next(gates):
                            raise ValueError()
                    def run():
                        direct.publish(root,101,LINE,files,CODES[:2],60,recheck)
                    if fault:
                        with self.assertRaises(ValueError):
                            run()
                        self.assertEqual(state[direct.FEED],'old')
                    else:
                        run()
                        self.assertNotEqual(state[direct.FEED],'old')


if __name__ == '__main__':
    unittest.main()
