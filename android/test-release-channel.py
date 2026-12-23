"""All git, GitHub and publication boundaries are mocked. No pushes or live runs."""
import json
import unittest
from unittest.mock import call, patch
import release_channel as operator

SHA, BASE = '1'*40, '2'*40
REPO = operator.REPO
PUBLIC = dict(full_name=REPO, private=False, default_branch='main', permissions={'push': True})
ORIGIN = 'https://github.com/'+REPO+'.git'
WORKFLOW = (operator.ROOT/'.github/workflows/android-build.yml').read_text()


def run(number, file, event, **changes):
    row = dict(id=number, run_number=120, head_sha=SHA, path='.github/workflows/'+file,
               event=event, head_branch='main', repository=PUBLIC, head_repository=PUBLIC,
               actor={'login': operator.OWNER}, status='completed', conclusion='success',
               created_at='2026-01-01T05:05:05Z', run_started_at='2026-01-01T05:05:05Z')
    return dict(row, **changes)


class Release(unittest.TestCase):
    def setUp(self):
        self.gh = self.enterContext(patch.object(operator, 'gh'))
        self.git = self.enterContext(patch.object(operator, 'git'))
        self.checks = self.enterContext(patch.object(operator, 'checks_run'))
        self.verify = self.enterContext(patch.object(operator, 'verify_jobs'))
        self.output = self.enterContext(patch('builtins.print'))
        self.checks.return_value = run(44, 'android-checks.yml', 'push')
        self.build = run(10, operator.BUILD, 'push')
        self.lab = run(21, operator.LAB, 'workflow_run', display_title='Android QA · 10 · proof',
                       head_sha=BASE, conclusion='failure')
        self.tip = BASE
        self.gh.side_effect = self.github

    def github(self, *args):
        if args[:2] == ('api', 'user'):
            return operator.OWNER
        if args[0] == 'api' and args[1] == 'repos/'+REPO:
            return json.dumps(PUBLIC)
        if args[0] == 'api' and args[1].endswith('/commits/main'):
            return self.tip
        if args[0] == 'api' and '/workflows/' in args[1]:
            build = operator.BUILD in args[1]
            if build and 'actor=' not in args[1]:
                self.assertIn('head_sha='+SHA, args[1])
            return json.dumps({'workflow_runs': [self.build if build else self.lab]})
        if args[0] == 'release':
            return 'qa1 120 3 '+SHA+'f'*24+' 5 '+BASE+'f'*24
        self.assertEqual(args, ('run', 'rerun', '21', '--failed', '--repo', REPO))

    def test_reviewed_fast_forward_only(self):
        self.git.side_effect = [ORIGIN, ORIGIN, 'main', SHA, '', BASE,
                                'src/chat/messages.js\0docs/demo/index.html\0', WORKFLOW, '']
        operator.publish(SHA)
        self.assertEqual(self.git.call_args, call('-c', 'remote.origin.mirror=false', 'push', '--no-follow-tags',
                                                 '--recurse-submodules=no', 'origin', SHA+':refs/heads/main'))
        self.assertTrue(all(op.args[0] == 'api' for op in self.gh.call_args_list))

    def test_reject_wrong_remote_branch_revision_unreviewed_work_and_no_build_change(self):
        clean = [ORIGIN, ORIGIN, 'main', SHA, '', BASE, 'docs/demo/index.html\0', WORKFLOW]
        for pos, bad in [(0, 'fork'), (1, ORIGIN+'\nother'), (2, 'topic'), (3, BASE),
                         (4, '?? untracked'), (5, SHA), (6, 'README.md\0'), (7, 'no paths')]:
            with self.subTest(value=bad), self.assertRaises(ValueError):
                self.git.side_effect = [*clean[:pos], bad, *clean[pos+1:]]
                operator.publish(SHA)
        self.assertFalse(any('push' in op.args for op in self.git.call_args_list))

    def test_android_only_beta_sources_trigger_a_release(self):
        # These sources enter through pack.cjs, not the shared web demo.
        module = operator.ROOT/'src/chat/beta'
        for src in [*module.glob('*.js'), *module.glob('*.css')]:
            path = src.relative_to(operator.ROOT).as_posix()
            self.assertTrue(operator.triggers(WORKFLOW, [path]), path)
        self.assertFalse(operator.triggers(WORKFLOW, ['src/chat/beta/hub.test.cjs']))

    def test_owner_identity_and_sha(self):
        self.gh.side_effect = [json.dumps(PUBLIC), 'reader']
        with self.assertRaises(ValueError):
            operator.publish(SHA)
        self.git.assert_not_called()
        for value in ['main', SHA[:7], SHA+'~', '--force', 'z'*40]:
            with self.assertRaises(ValueError):
                operator.revision(value)

    def test_build_filters(self):
        self.assertTrue(operator.triggers(WORKFLOW, ['android/app/nested/Test.java']))
        self.assertTrue(operator.triggers(WORKFLOW, ['src/whatsapp/app.go']))
        self.assertFalse(operator.triggers(WORKFLOW, ['src/whatsapp/other/app.go', 'requirements.json']))

    def test_already_pushed_is_read_only_and_reports_channel(self):
        self.tip = SHA
        self.lab['conclusion'] = 'success'
        self.git.side_effect = [ORIGIN, ORIGIN, 'main', SHA, '']
        operator.publish(SHA)
        self.output.assert_any_call('Channel version', 120, '(matches build)')
        self.assertTrue(all(op.args[0] in {'api', 'release'} for op in self.gh.call_args_list))

    def test_status_with_newer_documentation_commit(self):
        self.lab['conclusion'] = 'success'
        operator.status()
        self.output.assert_any_call('Revision', SHA)
        self.output.assert_any_call('Public QA updates', 'success', f'https://github.com/{REPO}/actions/runs/21')
        self.output.assert_any_call('Channel version', 120, '(matches build)')
        self.git.assert_not_called()

    def test_status_never_retries(self):
        operator.status(SHA)
        self.assertTrue(all(op.args[0] == 'api' for op in self.gh.call_args_list))
        self.git.assert_not_called()

    def test_retry_is_specific_and_rechecks_jobs(self):
        operator.status(SHA, 21)
        self.verify.assert_called_once_with(self.checks.return_value)
        self.assertEqual(self.gh.call_args, call('run', 'rerun', '21', '--failed', '--repo', REPO))

    def test_reject_untrusted_or_stale_retry(self):
        for target, key, bad in [
            (self.build, 'event', 'workflow_dispatch'), (self.build, 'head_sha', BASE),
            (self.build, 'head_branch', 'other'), (self.build, 'conclusion', 'failure'),
            (self.lab, 'display_title', 'Android QA · 11 · proof'),
            (self.lab, 'event', 'workflow_dispatch'), (self.lab, 'actor', {'login': 'stranger'}),
            (self.lab, 'id', 25), (self.lab, 'created_at', '2025-12-01T05:05:05Z'),
            (self.lab, 'conclusion', 'success'), (self.lab, 'status', 'in_progress'),
            (self.lab, 'head_repository', {'full_name': 'other/fork'}),
            (self.checks.return_value, 'conclusion', 'failure')]:
            with self.subTest(key=key, bad=bad), patch.dict(target, {key: bad}), self.assertRaises(ValueError):
                operator.status(SHA, 21)
        self.assertTrue(all(op.args[0] == 'api' for op in self.gh.call_args_list))


if __name__ == '__main__':
    unittest.main()
