"""Synthetic Actions metadata only. No workflow calls, tokens, devices or writes."""
import json
import os
from pathlib import Path
import runpy
import subprocess
import unittest
from unittest.mock import call, patch

import promotion_checks as gate

SHA = 'a' * 40
PIN = SHA + ':71:1'


def runs(**changes):
    run = dict(id=71, run_attempt=1, head_sha=SHA, head_branch='main', event='push',
               repository={'full_name': gate.REPO}, head_repository={'full_name': gate.REPO},
               actor={'login': 'fire17'}, triggering_actor={'login': 'fire17'}, path='.github/workflows/android-checks.yml',
               status='completed', conclusion='success')
    run.update(changes)
    return json.dumps(dict(total_count=1, workflow_runs=[run]))


def job(name, attempt=1, result='success'):
    return dict(name=name, run_id=71, run_attempt=attempt, head_sha=SHA,
                status='completed', conclusion=result)


def jobs(rows):
    return json.dumps(dict(total_count=len(rows), jobs=rows))


class Promotion(unittest.TestCase):
    def setUp(self):
        self.api = self.enterContext(patch.object(gate, 'gh'))
        self.delay = self.enterContext(patch.object(gate.time, 'sleep'))
        self.all_jobs = [job(name) for name in sorted(gate.REQUIRED)]

    def test_exact_push_not_workflow_run_tip_or_last_green(self):
        self.api.side_effect = [runs(), jobs(self.all_jobs), runs()]
        self.assertEqual(gate.approval(SHA), PIN)
        gate.recheck(SHA, PIN)
        lookup = call('api', gate.API + '/workflows/android-checks.yml/runs?event=push&branch=main&head_sha='
                      + SHA + '&per_page=2')
        self.assertEqual(self.api.call_args_list, [lookup, call('api', gate.API +
                         '/runs/71/jobs?filter=all&per_page=100'), lookup])
        self.delay.assert_not_called()

    def test_never_authorize_ambiguous_missing_or_untrusted_runs(self):
        for response in ['{"total_count":0,"workflow_runs":[]}', runs().replace('"total_count": 1', '"total_count": 2'),
                         runs(head_sha='b' * 40), runs(head_branch='other'), runs(event='workflow_dispatch'),
                         runs(event='pull_request'), runs(path='.github/workflows/android-build.yml'),
                         runs(head_repository={'full_name': 'other/fork'}), runs(repository={'full_name': 'other/fork'}),
                         runs(actor={'login': 'other'}), runs(triggering_actor={'login': 'other'}),
                         runs(id=-1), runs(run_attempt=0)]:
            self.api.return_value = response
            with self.subTest(response=response), self.assertRaises(ValueError):
                gate.approval(SHA)
        self.delay.assert_not_called()

    def test_terminal_outcomes_and_api_failures_do_not_poll(self):
        for outcome in ('failure', 'cancelled', 'skipped', 'neutral', 'timed_out', 'action_required'):
            self.api.return_value = runs(conclusion=outcome)
            with self.assertRaises(ValueError):
                gate.approval(SHA)
        self.api.side_effect = subprocess.CalledProcessError(1, 'gh')
        with self.assertRaises(subprocess.CalledProcessError):
            gate.approval(SHA)
        self.delay.assert_not_called()

    def test_bounded_wait_then_recovery(self):
        pending = runs(status='in_progress', conclusion=None)
        self.api.return_value = pending
        with self.assertRaisesRegex(ValueError, 'rerun'):
            gate.approval(SHA)
        self.assertEqual(self.delay.call_args_list, [call(15), call(30), call(45)])
        self.api.side_effect = [pending, runs(), jobs(self.all_jobs)]
        self.assertEqual(gate.approval(SHA), PIN)

    def test_automatic_gate_can_wait_for_concurrent_checks(self):
        path = str(Path(__file__).with_name('promotion_checks.py'))
        pending = runs(status='in_progress', conclusion=None)
        with patch.dict(os.environ, BUILD_SHA=SHA), patch('ship.gh', side_effect=[pending]*8 + [runs(), jobs(self.all_jobs)]), \
                patch('builtins.print') as output:
            runpy.run_path(path, run_name='__main__')
        self.assertEqual(self.delay.call_args_list, [call(15)]*8)
        output.assert_called_with('approval=' + PIN)

    def test_partial_rerun_accepts_only_newest_job_result(self):
        rows = [j for j in self.all_jobs if j['name'] != 'linked-chat']
        rows += [job('linked-chat', 2), job('linked-chat', 1, 'failure')]
        self.api.side_effect = [runs(run_attempt=2), jobs(rows)]
        self.assertEqual(gate.approval(SHA), SHA + ':71:2')
        rows[-2]['conclusion'], rows[-1]['conclusion'] = 'failure', 'success'
        self.api.side_effect = [runs(run_attempt=2), jobs(rows)]
        with self.assertRaises(ValueError):
            gate.approval(SHA)

    def test_missing_failed_extra_or_mismatched_jobs_block_promotion(self):
        for rows in (self.all_jobs[1:], self.all_jobs + [job('future', 1, 'failure')],
                     self.all_jobs + [job('future', 1, 'skipped')], self.all_jobs * 2,
                     self.all_jobs + [job('future', 2)], self.all_jobs + [dict(job('future'), run_id=72)]):
            self.api.side_effect = [runs(), jobs(rows)]
            with self.assertRaises(ValueError):
                gate.approval(SHA)
        self.api.side_effect = [runs(), json.dumps(dict(total_count=101, jobs=self.all_jobs))]
        with self.assertRaisesRegex(ValueError, 'Incomplete'):
            gate.approval(SHA)

    def test_pending_newer_or_changed_run_invalidates_approval_without_wait(self):
        for changed in (runs(id=72), runs(run_attempt=2), runs(status='queued', conclusion=None),
                        runs(conclusion='failure')):
            self.api.return_value = changed
            with self.assertRaises(ValueError):
                gate.recheck(SHA, PIN)
        self.delay.assert_not_called()

    def test_actions_publisher_requires_gate_and_automatic_event(self):
        path = str(Path(__file__).with_name('publish_updates.py'))
        with patch.dict(os.environ, {'GITHUB_REPOSITORY': gate.REPO, 'GITHUB_ACTIONS': 'true',
                                     'GITHUB_EVENT_NAME': 'workflow_run', 'BUILD_SHA': SHA}, clear=True):
            with self.assertRaisesRegex(KeyError, 'CHECKS_APPROVAL'):
                runpy.run_path(path, run_name='__main__')
            os.environ['GITHUB_EVENT_NAME'] = 'workflow_dispatch'
            with self.assertRaisesRegex(SystemExit, 'automatic publication'):
                runpy.run_path(path, run_name='__main__')
        self.api.assert_not_called()


if __name__ == '__main__':
    unittest.main()
