"""Pin Android Checks for the build commit before promoting a public QA release."""
import json
import os
import re
import sys
import time

from ship import gh

REPO = 'fire17/Genie-Assistant'
API = f'repos/{REPO}/actions'
REQUIRED = {'checks', 'whatsapp', 'viewport', 'agent-chats', 'jerry-voice', 'linked-chat', 'chat-media'}
PENDING = {'requested', 'queued', 'waiting', 'pending', 'in_progress'}


def checks_run(sha):
    if not re.fullmatch('[0-9a-f]{40}', sha):
        raise ValueError('Invalid Android build commit')
    # A success filter could select an older result over a failed or pending run.
    query = f'event=push&branch=main&head_sha={sha}&per_page=2'
    data = json.loads(gh('api', f'{API}/workflows/android-checks.yml/runs?{query}'))
    if data['total_count'] != 1 or len(data['workflow_runs']) != 1:
        raise ValueError('Expected exactly one Android Checks push for this build commit')
    run = data['workflow_runs'][0]
    if (run['path'] != '.github/workflows/android-checks.yml' or run['head_sha'] != sha or
            run['head_branch'] != 'main' or run['event'] != 'push' or
            run['repository']['full_name'] != REPO or run['head_repository']['full_name'] != REPO or
            run['actor']['login'] != REPO.split('/')[0] or run['triggering_actor']['login'] != REPO.split('/')[0] or
            any(type(run[k]) is not int or run[k] < 1 for k in ('id', 'run_attempt'))):
        raise ValueError('Android Checks does not match the trusted main push')
    return run


def verify_jobs(run):
    # Rerunning just the failed jobs leaves prior successes in effect. Choose
    # the highest attempt per job, independent of the order returned by GitHub.
    data = json.loads(gh('api', f"{API}/runs/{run['id']}/jobs?filter=all&per_page=100"))
    if data['total_count'] != len(data['jobs']):
        raise ValueError('Incomplete Android Checks job history')
    latest = {}
    seen = set()
    for job in data['jobs']:
        name, attempt = job['name'], job['run_attempt']
        if (job['run_id'] != run['id'] or job['head_sha'] != run['head_sha'] or
                type(attempt) is not int or not 1 <= attempt <= run['run_attempt'] or
                (name, attempt) in seen):
            raise ValueError('Unexpected Android Checks job identity')
        seen.add((name, attempt))
        if name not in latest or attempt > latest[name]['run_attempt']:
            latest[name] = job
    if (not REQUIRED.issubset(latest) or max(j['run_attempt'] for j in latest.values()) != run['run_attempt'] or
            any(j['status'] != 'completed' or j['conclusion'] != 'success' for j in latest.values())):
        raise ValueError('Every required Android Checks job must have passed')


def passing_run(sha, delays=()):
    for delay in (*delays, 0):
        run = checks_run(sha)
        if run['status'] == 'completed' and run['conclusion'] == 'success':
            return run
        if not delay or run['status'] not in PENDING or run['conclusion'] is not None:
            raise ValueError(f"Android Checks {run['id']} has not passed. After it passes, "
                             'rerun the failed QA eligibility job in this publication run.')
        print(f"Waiting {delay}s for Android Checks {run['id']}", file=sys.stderr)
        time.sleep(delay)


def identity(run):
    return f"{run['head_sha']}:{run['id']}:{run['run_attempt']}"


def approval(sha, delays=(15, 30, 45)):
    run = passing_run(sha, delays=delays)
    verify_jobs(run)
    return identity(run)


def recheck(sha, pinned):
    if identity(passing_run(sha)) != pinned:
        raise ValueError('Android Checks was superseded during promotion')


if __name__ == '__main__':
    # The package workflow starts as soon as the build completes. Checks
    # run independently and the longest job can take fourteen minutes.
    print('approval=' + approval(os.environ['BUILD_SHA'], delays=(15,) * 60))
