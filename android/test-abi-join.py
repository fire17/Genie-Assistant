"""No signing credentials, workflow, network or Android device required."""
import hashlib
import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

from abi_join import ABIS, LIBS, install, select, wait_for_clients


class ClientJoin(unittest.TestCase):
    def setUp(self):
        self.identity = (41, 2, 'a'*40, 5)
        self.jobs = [dict(name=f'whatsapp ({abi})', run_id=41, head_sha='a'*40,
                          status='completed', conclusion='success') for abi in ABIS]
        self.items = [dict(id=i, name=f'wa-{abi}-2', expired=False, size_in_bytes=100,
                           digest='sha256:'+'0'*64, workflow_run=dict(id=41, head_sha='a'*40,
                           head_branch='main', repository_id=5, head_repository_id=5))
                      for i, abi in enumerate(ABIS, 1)]
        self.prior = []

    def api(self, path):
        if '/artifacts?' in path:
            return dict(total_count=len(self.items), artifacts=self.items)
        jobs = self.prior if '/attempts/1/' in path else self.jobs
        return dict(total_count=len(jobs), jobs=jobs)

    def test_rerun_only_reuses_unchanged_successful_jobs_of_this_run(self):
        self.assertEqual(set(select(*self.identity, self.api)), set(ABIS))
        self.prior.append(self.jobs.pop())
        self.assertIsNone(select(*self.identity, self.api))
        self.items[-1]['name'] = 'wa-x86-1'
        self.assertEqual(set(select(*self.identity, self.api)), set(ABIS))
        self.jobs.append(dict(self.prior[0], status='in_progress'))
        self.assertIsNone(select(*self.identity, self.api))
        self.jobs[-1].update(status='completed', conclusion='failure')
        with self.assertRaises(ValueError):
            select(*self.identity, self.api)

    def test_timeout_and_wrong_identity(self):
        self.jobs[0]['status'] = 'queued'
        with patch('abi_join.time.monotonic', side_effect=[0, 0, 1, 2]), patch('abi_join.time.sleep'):
            with self.assertRaises(TimeoutError):
                wait_for_clients(self.identity, self.api, seconds=2)
        self.jobs[0]['status'] = 'completed'
        for key, value in [('id', 40), ('head_sha', 'b'*40), ('head_repository_id', 1), ('head_branch', 'dev')]:
            with patch.dict(self.items[0]['workflow_run'], {key: value}), self.assertRaises(ValueError):
                select(*self.identity, self.api)
        self.items.append(self.items[0])
        with self.assertRaises(ValueError):
            select(*self.identity, self.api)

    def test_zip_integrity_and_abi(self):
        for scenario in ('ok', 'checksum', 'extra', 'architecture'):
            data = io.BytesIO()
            with zipfile.ZipFile(data, 'w') as archive:
                for name in LIBS:
                    archive.writestr(name, b'\x7fELF\x02\x01'+bytes(10)+bytes([3,0,183,0]))
                if scenario == 'extra':
                    archive.writestr('../extra', b'test')
            item = self.items[0]
            if scenario != 'checksum':
                item['digest'] = 'sha256:' + hashlib.sha256(data.getvalue()).hexdigest()
            else:
                item['digest'] = 'sha256:' + '0'*64
            def fetch(path, output):
                self.assertEqual(path, 'artifacts/1/zip')
                output.write(data.getvalue())
            with tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                if scenario == 'ok':
                    install(root, 'arm64-v8a', item, fetch)
                    self.assertEqual(set(p.name for p in (root/'arm64-v8a').iterdir()), LIBS)
                else:
                    with self.assertRaises(ValueError):
                        install(root, 'x86' if scenario == 'architecture' else 'arm64-v8a', item, fetch)

    def test_secrets_only_after_join(self):
        workflow = (Path(__file__).parents[1]/'.github/workflows/android-build.yml').read_text()
        before, after = workflow.split('- name: Package and sign')
        self.assertNotIn('needs: whatsapp', before)
        self.assertNotIn('secrets.', before)
        self.assertLess(before.index('build.sh prepare'), before.rindex('android/abi_join.py'))
        self.assertIn('secrets.GENIE_QA_KEY', after)
        self.assertIn('build.sh finish', after)


if __name__ == '__main__':
    unittest.main()
