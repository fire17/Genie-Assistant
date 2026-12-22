"""No APKs or credentials needed. Run with python3 -B android/test-build-timing.py."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

from build_timing import STAGES, report

ROOT = Path(__file__).resolve().parents[1]
ENV = dict(GITHUB_SHA='a'*40, GITHUB_RUN_ID='42', GITHUB_RUN_ATTEMPT='3', GENIE_QA_PASS='do-not-export')


def marks(names):
    return [f'{name} 17800000{i:02d}.003000 {100+i}.01' for i, name in enumerate(names)]


class BuildTimes(unittest.TestCase):
    def test_order_and_identity(self):
        for names in (STAGES, tuple(k for k in STAGES if k != 'runtime-stage')):
            result = report(marks((*names, 'success')), ENV)
            self.assertEqual([s['name'] for s in result['stages']], list(names))
            self.assertTrue(all(s['status'] == 'success' and s['duration_ms'] == 1000 for s in result['stages']))
            self.assertEqual({k: v for k, v in result.items() if k != 'stages'},
                             dict(schema=1, sha='a'*40, run=42, attempt=3))
            self.assertNotIn(ENV['GENIE_QA_PASS'], json.dumps(result))

    def test_failure_and_malformed(self):
        output = report(marks(['dependencies', 'telegram', 'failed']), ENV)
        self.assertEqual([s['status'] for s in output['stages']], ['success', 'failed'])
        for items in [['unknown', 'failed'], ['dependencies', 'success'],
                      ['dependencies', 'dependencies', 'failed'], ['telegram', 'failed']]:
            with self.assertRaises(ValueError):
                report(marks(items), ENV)
        with self.assertRaises(ValueError):
            report(marks(['dependencies', 'failed']), dict(ENV, GITHUB_SHA='invalid'))
        with self.assertRaises(ValueError):
            report(['dependencies 100.00 150.00', 'failed 120.00 100.00'], ENV)

    def test_overlapping_lanes_and_failed_join(self):
        ui = marks(['telegram', 'assets', 'ui-package', 'resources', 'success'])
        main = marks(['dependencies', 'native-compile', 'dex', 'native-assemble', 'native-end',
                      'abi-join', 'failed'])
        rows = {row['name']: row for row in report(main, ENV, ui)['stages']}
        self.assertEqual(rows['assets']['started_ms'], rows['native-compile']['started_ms'])
        self.assertEqual(rows['native-assemble']['duration_ms'], 1000)
        self.assertEqual(rows['abi-join']['status'], 'failed')
        self.assertNotIn('native-end', rows)
        with self.assertRaises(ValueError):
            report(main, ENV, marks(['dex', 'failed']))

    def test_shell_records_failed_stage_and_preserves_original_exit(self):
        source = (ROOT / 'android/build.sh').read_text()
        functions = source[source.index('timed_build='):source.index("trap '")]
        # A deterministic clock also allows the runner hooks to be tested on macOS.
        functions = functions.replace('/proc/uptime', '"$tmp/uptime"').replace(
            '${EPOCHREALTIME:-}', '1780000000.000000')
        for corrupt in (True, False):
            with tempfile.TemporaryDirectory() as folder:
                path = Path(folder)
                (path / 'uptime').write_text('invalid\n' if corrupt else '12345.67 20.00\n')
                script = ('set -euo pipefail\n' + functions + """
tmp="$RUNNER_TEMP"
trap 'export_times "$?"' EXIT
mark_stage dependencies
mark_stage telegram
exit 13
""")
                env = dict(ENV, PATH=os.environ['PATH'], RUNNER_TEMP=folder, GENIE_BUILD_TIMING='1')
                completed = subprocess.run(['bash', '-c', script], cwd=ROOT, env=env, capture_output=True)
                self.assertEqual(completed.returncode, 13)
                self.assertEqual(completed.stdout + completed.stderr, b'')
                artifact = path / 'timing.json'
                if corrupt:
                    self.assertFalse(artifact.exists())
                else:
                    self.assertEqual(json.loads(artifact.read_text())['stages'][-1]['status'], 'failed')


if __name__ == '__main__':
    unittest.main()
