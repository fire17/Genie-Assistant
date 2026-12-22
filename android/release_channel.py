"""Operate the owner Android pipeline. Only the automatic publisher uploads releases."""
import argparse
import ast
import fnmatch
import json
import os
from pathlib import Path
import re
import subprocess
import sys

sys.dont_write_bytecode = True
from promotion_checks import API, REPO, checks_run, verify_jobs
from ship import gh

ROOT = Path(__file__).resolve().parent.parent
OWNER = REPO.split('/')[0]
BUILD = 'android-build.yml'
LAB = 'android-lab.yml'
COMMAND = 'python3 -B android/release_channel.py'


def git(*args):
    return subprocess.check_output(['git', '-C', ROOT, *args], text=True, timeout=90).rstrip('\n')


def require(ok, message):
    if not ok:
        raise ValueError(message)


def revision(value):
    require(re.fullmatch('[0-9a-f]{40}', value), 'Specify the complete reviewed commit SHA.')
    return value


def owner():
    repo = json.loads(gh('api', 'repos/'+REPO))
    require(repo['full_name'] == REPO and repo['private'] is False and repo['default_branch'] == 'main'
            and repo['permissions']['push'] and gh('api', 'user', '--jq', '.login') == OWNER,
            'Use the owner account with push access to the public Genie repository.')


def main_sha():
    return revision(gh('api', 'repos/'+REPO+'/commits/main', '--jq', '.sha'))


def triggers(workflow, paths):
    # Keep one source of truth. Support the build workflow's inline list of
    # file patterns and directory subtrees, failing closed on a format change.
    line = re.search(r'^    paths: (\[.+\])$', workflow, re.M)
    require(line, 'Review the changed Android build path filter before publishing.')
    patterns = ast.literal_eval(line[1])
    for rule in patterns:
        for path in paths:
            if rule.endswith('/**') and path.startswith(rule[:-2]):
                return True
            if rule.count('/') == path.count('/') and fnmatch.fnmatchcase(path, rule):
                return True
    return False


def publish(sha):
    owner()
    urls = {f'{base}{REPO}{ext}' for base in ('https://github.com/', 'git@github.com:') for ext in ('', '.git')}
    for args in [(), ('--push',)]:
        require(git('remote', 'get-url', *args, '--all', 'origin') in urls,
                'Expected a single canonical GitHub origin for fetch and push.')
    require(git('symbolic-ref', '--short', 'HEAD') == 'main' and git('rev-parse', 'HEAD') == sha,
            'Check out the reviewed local main HEAD first.')
    require(not git('status', '--porcelain', '--untracked-files=all'), 'Review and clean the worktree first.')
    tip = main_sha()
    if tip == sha:
        print('Already on main. No push or rerun requested.')
        return status(sha)
    require(git('merge-base', tip, sha) == tip, 'Fetch origin and review a fast-forward revision.')
    paths = git('diff', '--name-only', '-z', '--no-renames', tip, sha).split('\0')
    require(triggers(git('show', sha+':.github/workflows/'+BUILD), paths),
            'No Android build trigger. Rebuild shared UI with node src/chat/build.cjs and review the change.')
    # Push exactly the reviewed commit. Never commit files, force, push tags
    # or start a manual build (manual builds cannot advance the public feed).
    git('-c', 'remote.origin.mirror=false', 'push', '--no-follow-tags', '--recurse-submodules=no',
        'origin', sha+':refs/heads/main')
    print('Pushed the reviewed revision. Signing, testing and publication run in Actions.')
    print(COMMAND, 'status', sha)


def workflow(file, event, query):
    rows = json.loads(gh('api', f'{API}/workflows/{file}/runs?event={event}&branch=main&{query}'))
    return rows['workflow_runs']


def validate(row, file, event):
    require(row['path'] == '.github/workflows/'+file and row['event'] == event and
            row['head_branch'] == 'main' and row['actor']['login'] == OWNER and
            row['repository']['full_name'] == row['head_repository']['full_name'] == REPO and
            type(row['id']) is int and row['id'] > 0, 'Unexpected workflow identity.')


def report(label, run):
    print(label, run['conclusion'] or run['status'], f"https://github.com/{REPO}/actions/runs/{run['id']}")


def status(sha=None, retry=None):
    # Documentation and requirements commits on main do not build Android.
    if sha is None:
        require(retry is None, 'Specify the exact revision to retry.')
        latest = workflow(BUILD, 'push', f'actor={OWNER}&per_page=1')
        require(len(latest) == 1, 'No owner release build found.')
        validate(latest[0], BUILD, 'push')
        sha = revision(latest[0]['head_sha'])
    print('Revision', sha)
    builds = workflow(BUILD, 'push', f'head_sha={sha}&per_page=2')
    require(len(builds) == 1 and builds[0]['head_sha'] == sha,
            'Expected one owner push build for this exact SHA. Choose the Android source revision or publish a reviewed change.')
    build = builds[0]
    validate(build, BUILD, 'push')
    report('Build '+str(build['run_number']), build)
    checks = checks_run(sha)
    report('Checks', checks)
    if build['status'] != 'completed' or build['conclusion'] != 'success':
        require(retry is None, 'The original owner build must pass first.')
        return
    # workflow_run uses the default branch revision, which may have moved
    # since the build. The publication title embeds the immutable build run ID.
    title = f"Android QA · {build['id']} · proof"
    labs = [r for r in workflow(LAB, 'workflow_run', 'per_page=100')
            if r['display_title'] == title and r['created_at'] >= build['run_started_at']]
    if not labs and retry is None:
        print('No matching publication among the last 100 runs. Recheck after Actions starts it.')
        return
    require(len(labs) == 1, 'Expected one automatic publication for this build attempt.')
    lab = labs[0]
    validate(lab, LAB, 'workflow_run')
    report('Public QA updates', lab)
    failed = lab['status'] == 'completed' and lab['conclusion'] == 'failure'
    if retry is not None:
        require(failed and lab['id'] == retry, 'Only the exact failed publication can be retried.')
        owner()
        require(checks['status'] == 'completed' and checks['conclusion'] == 'success',
                'Resolve the failed or pending Android Checks before retrying.')
        verify_jobs(checks)
        gh('run', 'rerun', str(retry), '--failed', '--repo', REPO)
        print('Requested the failed jobs in the original publication run. Recheck with', COMMAND, 'status', sha)
    elif failed:
        print('After resolving the failure and passing Checks, run', COMMAND, 'retry', sha, lab['id'])
    elif lab['conclusion'] == 'success':
        # A superseded run can be green without advancing the public channel.
        feed = gh('release', 'download', 'genie-qa', '--repo', REPO, '--pattern', 'update.txt', '--output', '-')
        require(re.fullmatch(r'qa1 [1-9][0-9]*(?: [1-9][0-9]* [0-9a-f]{64}){2}', feed),
                'Unexpected public update manifest.')
        current = int(feed.split()[1])
        print('Channel version', current, '(matches build)' if current == build['run_number'] else '(different build)')
        print('Verify anonymous downloads and signatures with python3 -B android/check_channel.py')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    commands.add_parser('status', help='Inspect an exact push, defaulting to the latest owner Android build.').add_argument('sha', nargs='?')
    commands.add_parser('publish', help='Push a clean, reviewed local main revision.').add_argument('sha')
    retry = commands.add_parser('retry', help='Rerun failed jobs in the original publication run.')
    retry.add_argument('sha')
    retry.add_argument('publication', type=int)
    args = parser.parse_args()
    require(os.environ.get('GH_HOST', 'github.com') == 'github.com', 'Expected github.com.')
    os.environ['GH_HOST'] = 'github.com'
    sha = revision(args.sha) if args.sha is not None else None
    if args.command == 'publish':
        publish(sha)
    else:
        status(sha, getattr(args, 'publication', None))


if __name__ == '__main__':
    try:
        main()
    except (ValueError, KeyError, OSError, subprocess.SubprocessError) as exc:
        raise SystemExit(str(exc))
