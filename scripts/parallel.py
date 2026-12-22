"""Submit an exact reviewed worktree change to the repository's shared integration queue."""
import argparse
from contextlib import contextmanager
import fcntl
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
import tempfile
import time

sys.dont_write_bytecode = True
from parallel_checks import check, generated
from parallel_requirements import merge_requirements

NOTES = 'src/chat/releases.json'
TRACKER = 'requirements.json'
WORK = 'genie/work/'
FULL = re.compile('[0-9a-f]{40}')
SLUG = re.compile('[a-z][a-z0-9-]{0,47}')
ORIGIN = 'refs/remotes/origin/main'
REPO = 'fire17/Genie-Assistant'


class Retry(Exception):
    """Infrastructure failure, keep all pending jobs intact."""


def require(ok, why):
    if not ok:
        raise ValueError(why)


def git(cwd, *args, data=None, raw=False):
    try:
        p = subprocess.run(['git', *args], cwd=cwd, input=data, capture_output=True, timeout=120)
    except subprocess.TimeoutExpired:
        raise Retry('Git timed out, reconcile with drain') from None
    if p.returncode:
        # Exclude paths, URLs and diff fragments from infrastructure errors.
        raise RuntimeError('Git command failed: ' + args[0])
    return p.stdout if raw else p.stdout.decode().rstrip('\n')


def changed(cwd, before, after=None, staged=False):
    args = ['diff', '--name-only', '--no-renames', '-z']
    if staged:
        args.append('--cached')
    names = git(cwd, *args, before, *([after] if after else []), '--', raw=True)
    return set(names.decode().split('\0')) - {''}


def scratch_checkout(root, path, rev, branch=None):
    git(root, 'worktree', 'add', '-q', '--no-checkout',
        *(['-b', branch, '--no-track'] if branch else ['--detach']), str(path), rev)
    # The asset gallery is 136 MB and is not a build input for the app.
    git(path, 'sparse-checkout', 'set', '--no-cone', '/*', '!/docs/library/')
    git(path, 'checkout', '-q')


def admissible(path):
    return not (path.startswith(('/', '.git/', 'docs/library/')) or '..' in Path(path).parts
                or any(ord(c) < 32 for c in path) or Path(path).name.startswith('.env')
                or Path(path).name in ('owner.json', 'credentials.json', 'auth.json')
                or path.endswith(('.apk', '.jks', '.keystore', '.pem', '.key', '.db', '.sqlite')))


def public_text(value):
    require(value and value.strip() == value and len(value) <= 240 and
            all(c.isprintable() for c in value), 'Supply a short public release note')
    reject_private(value.encode())


def reject_private(data):
    if re.search(rb'(?:/Us' rb'ers/[a-zA-Z0-9_.-]+/|/pri' rb'vate/var/folders/|GDU1-[a-f0-9]{64}|'
                 rb'-----BEGIN [A-Z ]*PRIVATE KEY-----|GC1-[a-zA-Z0-9_-]{64}|GENIE-ASSISTANT(?:\s+|:)\S{16,})', data):
        raise ValueError('Review private data before submission')


def release_notes(root, number, rows):
    path = root / NOTES
    original = path.read_text()
    history = json.loads(original)
    if number <= history[0]['version']:
        raise Retry('Waiting for the preceding Android build number')
    note = dict(version=number, stage='development', title={'en': 'What’s new in Genie', 'he': 'מה חדש בג׳יני'},
                changes={lang: list(dict.fromkeys(r[lang] for r in rows if r[lang]))
                         for lang in ('he', 'en')})
    first = json.dumps(note, indent=2, ensure_ascii=False).replace('\n', '\n  ')
    path.write_text('[\n  ' + first + ',\n' + original.split('[', 1)[1].lstrip('\n'))


class Broker:
    def __init__(self, cwd):
        require(not any(k in os.environ for k in (
            'GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_COMMON_DIR','GIT_OBJECT_DIRECTORY',
            'GIT_ALTERNATE_OBJECT_DIRECTORIES','GIT_NAMESPACE','GIT_CONFIG_PARAMETERS')),
            'Start outside a Git hook or redirected checkout')
        # Desktop hosts may inject per-domain Git credentials. Allow those without
        # accepting overrides of worktree, hooks, remotes or index configuration.
        require(all(os.environ.get(f'GIT_CONFIG_KEY_{i}', '').lower().startswith(('http.','credential.'))
                    for i in range(int(os.environ.get('GIT_CONFIG_COUNT','0')))),
                'Unexpected Git configuration override')
        self.cwd = Path(git(cwd, 'rev-parse', '--show-toplevel')).resolve()
        self.common = Path(git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'))
        self.main = self.common.parent
        require(self.common.name == '.git', 'Use an ordinary local checkout')
        self.store = self.common / 'genie-queue'
        self.local = os.environ.get('GENIE_PARALLEL_LOCAL') == '1'
        self.verify_remote()
        self.store.mkdir(mode=0o700, exist_ok=True)
        require(not self.store.is_symlink() and self.store.stat().st_uid == os.getuid()
                and not self.store.stat().st_mode & 0o022, 'Use a private local queue directory')
        self.db = sqlite3.connect(self.store/'jobs.sqlite', timeout=30)
        self.db.row_factory = sqlite3.Row
        self.db.execute("""CREATE TABLE IF NOT EXISTS jobs (
            id INTEGER PRIMARY KEY, sha TEXT UNIQUE, base TEXT, branch TEXT, he TEXT, en TEXT,
            contracts TEXT, state TEXT DEFAULT 'queued', reason TEXT DEFAULT '',
            candidate TEXT, tip TEXT, android INTEGER DEFAULT 0, created INTEGER,
            finished INTEGER, observed INTEGER DEFAULT 0)""")

    def verify_remote(self):
        fetch = git(self.cwd, 'remote', 'get-url', '--all', 'origin')
        push = git(self.cwd, 'remote', 'get-url', '--push', '--all', 'origin')
        if self.local:
            require(push == fetch and Path(fetch).is_absolute() and
                    git(Path(fetch), 'rev-parse', '--is-bare-repository') == 'true',
                    'Fixtures require a local bare origin')
        else:
            urls = {base + REPO + ext for base in ('https://github.com/', 'git@github.com:')
                    for ext in ('', '.git')}
            require(fetch in urls and push in urls, 'Expected the canonical Genie origin')

    def fetch(self):
        self.verify_remote()
        git(self.cwd, 'fetch', '--no-tags', 'origin', 'refs/heads/main:' + ORIGIN)
        return git(self.cwd, 'rev-parse', ORIGIN)

    def start(self, slug):
        require(SLUG.fullmatch(slug), 'Use a short lowercase task slug')
        branch = WORK + slug
        require(not self.db.execute('SELECT 1 FROM jobs WHERE branch=?', (branch,)).fetchone(),
                'Choose a fresh task name. Previous names identify published receipts')
        path = self.main.parent / ('Genie-work-' + slug)
        require(not path.exists(), 'Task worktree already exists')
        tip = self.fetch()
        scratch_checkout(self.cwd, path, tip, branch)
        return dict(path=str(path), branch=branch, base=tip)

    def enqueue(self, sha, he, en, contracts):
        require(FULL.fullmatch(sha) and git(self.cwd, 'rev-parse', 'HEAD') == sha,
                'Review the exact committed HEAD')
        existing = self.row(sha)
        if existing:
            require((existing['he'],existing['en'],existing['contracts']) ==
                    (he,en,json.dumps(sorted(set(contracts)))) or not (he or en or contracts),
                    'This reviewed SHA already has different metadata')
            return
        branch = git(self.cwd, 'symbolic-ref', '--short', 'HEAD')
        require(branch.startswith(WORK) and SLUG.fullmatch(branch[len(WORK):]),
                'Use start for an independent task branch')
        require(not git(self.cwd, 'status', '--porcelain'), 'Commit only the reviewed task first')
        require(git(self.cwd, 'rev-parse','--is-shallow-repository') == 'false', 'Use a full repository')
        if he or en:
            public_text(he)
            public_text(en)
        require(all(SLUG.fullmatch(c) for c in contracts), 'Invalid shared contract')
        base = git(self.cwd, 'merge-base', ORIGIN, sha)
        paths = changed(self.cwd, base, sha)
        require(paths and all(admissible(p) for p in paths), 'Review excluded paths')
        require(NOTES not in paths, 'Supply --he and --en instead of versioning an individual branch')
        require(any(not generated(p) for p in paths), 'Submit the sources for generated files')
        require(not git(self.cwd, 'rev-list', '--merges', base+'..'+sha),
                'Submit a linear task. Rebase instead of merging other branches')
        for row in git(self.cwd, 'diff', '--raw', '--no-renames', base, sha).splitlines():
            require(row.split()[1] in ('000000', '100644', '100755'), 'Review linked or nested files separately')
        # This pin stays reachable across branch deletion, checkout changes and process restarts.
        with self.db:
            self.db.execute('BEGIN IMMEDIATE')
            last = self.db.execute('SELECT sha,state FROM jobs WHERE branch=? ORDER BY id DESC LIMIT 1',
                                   (branch,)).fetchone()
            require(not last or last['sha'] == sha or last['state'] in ('conflict','invalid','held'),
                    'Use a new worktree for the next change')
            git(self.cwd, 'update-ref', 'refs/genie/submissions/'+sha, sha)
            self.db.execute('''INSERT OR IGNORE INTO jobs(sha,base,branch,he,en,contracts,created)
                               VALUES(?,?,?,?,?,?,?)''',
                            (sha,base,branch,he,en,json.dumps(sorted(set(contracts))),int(time.time())))

    def row(self, sha):
        return self.db.execute('SELECT * FROM jobs WHERE sha=?', (sha,)).fetchone()

    def rows(self, state):
        return list(self.db.execute('SELECT * FROM jobs WHERE state=? ORDER BY id', (state,)))

    @staticmethod
    def describe(row):
        return dict(sha=row['sha'], task=row['branch'][len(WORK):], state=row['state'],
                    reason=row['reason'], commit=row['candidate'], android=bool(row['android']),
                    submitted=row['created'], finished=row['finished'])

    @contextmanager
    def staging(self, tip):
        # This is the only worktree the publisher is allowed to reset.
        with tempfile.TemporaryDirectory(prefix='.genie-stage-', dir=self.main.parent) as temp:
            path = Path(temp) / 'source'
            try:
                scratch_checkout(self.cwd, path, tip)
                require(Path(git(path, 'rev-parse','--show-toplevel')).resolve() == path.resolve()
                        and git(path, 'rev-parse','--abbrev-ref','HEAD') == 'HEAD'
                        and git(path, 'rev-parse','--path-format=absolute','--git-common-dir') == str(self.common),
                        'Expected isolated detached worktree')
                yield path.resolve()
            finally:
                if (path/'.git').is_file():
                    git(self.cwd, 'worktree', 'remove', '--force', str(path))

    def apply(self, root, row, paths):
        base, sha = row['base'], row['sha']
        source = sorted(p for p in paths if not generated(p) and p != TRACKER)
        if source:
            patch = git(root, '--literal-pathspecs', 'diff', '--binary', '--no-ext-diff',
                        '--full-index', '--no-renames', base, sha, '--', *source, raw=True)
            reject_private(b'\n'.join(line for line in patch.splitlines() if line.startswith(b'+')))
            try:
                git(root, 'apply', '--3way', '--index', '--whitespace=nowarn', '-', data=patch)
            except RuntimeError:
                files = git(root, 'diff', '--name-only', '--diff-filter=U').splitlines()
                raise ValueError('Overlapping changes in ' + ', '.join(files or source[:4])) from None
        if TRACKER in paths:
            path = root / TRACKER
            before = git(root, 'show', base+':'+TRACKER, raw=True)
            incoming = git(root, 'show', sha+':'+TRACKER, raw=True)
            path.write_bytes(merge_requirements(before, path.read_bytes(), incoming))
            git(root, 'add', TRACKER)

    def build_number(self):
        data = json.loads(subprocess.check_output(['gh','api',f'repos/{REPO}/actions/workflows/'
                                      'android-build.yml/runs?per_page=1'], timeout=30))
        return data['workflow_runs'][0]['run_number'] + 1

    def android_changes(self, root, paths):
        if self.local:
            return False
        return channel.triggers((root/'.github/workflows/android-build.yml').read_text(), paths)

    @staticmethod
    def stage_outputs(root, reviewed):
        require(git(root, 'write-tree') == reviewed, 'Generator changed the reviewed index')
        outputs = changed(root, reviewed)
        require(all(generated(p) for p in outputs), 'Generator modified a source file')
        if outputs:
            git(root, '--literal-pathspecs', 'add', '--', *sorted(outputs))

    def construct(self, root, tip, rows):
        require(Path(git(root, 'rev-parse','--show-toplevel')).resolve() == root
                and git(root,'rev-parse','--abbrev-ref','HEAD') == 'HEAD'
                and root.name == 'source' and root.parent.name.startswith('.genie-stage-'),
                'Expected private integration scratch space')
        git(root, 'reset', '--hard', tip)
        git(root, 'clean', '-fdxq')
        touched, accepted, labels, rejected = set(), [], set(), {}
        for row in rows:
            sha = row['sha']
            paths = changed(root, row['base'], sha)
            before = git(root, 'write-tree')
            contracts = set(json.loads(row['contracts']))
            try:
                require(not labels.intersection(contracts), 'Overlapping contract in this batch')
                if contracts:
                    for prior in self.db.execute("SELECT contracts,candidate FROM jobs WHERE state='published' AND contracts!='[]'"):
                        if contracts.intersection(json.loads(prior['contracts'])):
                            require(git(root, 'merge-base', row['base'], prior['candidate']) == prior['candidate'],
                                    'A shared contract changed upstream. Rebase and review')
                self.apply(root, row, paths)
                if not row['he'] and self.android_changes(root, {p for p in paths if not generated(p)}):
                    raise ValueError('Provide bilingual Android notes with --he and --en')
                accepted.append(row)
                labels.update(contracts)
                touched.update(paths)
            except ValueError as error:
                git(root, 'read-tree', '--reset', '-u', before)
                git(root, 'clean', '-fdxq')
                rejected[sha] = ('conflict', str(error)[:300])
        if not accepted:
            return None, False, [], rejected
        reviewed = git(root, 'write-tree')
        check(root, touched)
        self.stage_outputs(root, reviewed)
        delta = changed(root, tip, staged=True)
        android = self.android_changes(root, delta)
        if android:
            # A shared UI build can trigger Android via the generated demo alone.
            require(any(r['he'] for r in accepted), 'Android changes require --he and --en')
            release_notes(root, self.build_number(), accepted)
            git(root, 'add', '--', NOTES)
            with_notes = git(root, 'write-tree')
            check(root, {NOTES})
            self.stage_outputs(root, with_notes)
        final = changed(root, tip, staged=True)
        require(all(p in touched or p == NOTES or generated(p) for p in final),
                'Unexpected generated change')
        require(not git(root, 'ls-files', '--others', '--exclude-standard'), 'Untracked build output')
        git(root, 'diff', '--cached', '--check')
        diff = git(root, 'diff', '--cached', '--no-ext-diff', '--unified=0', raw=True)
        reject_private(b'\n'.join(s for s in diff.splitlines() if s.startswith(b'+')))
        return git(root, 'write-tree'), android, accepted, rejected

    def choose(self, root, tip, jobs):
        # Optimistic path: one regeneration and one set of checks for the whole release.
        try:
            return self.construct(root, tip, jobs)
        except (ValueError, RuntimeError):
            # A failing interaction must not stop the remaining independent submissions.
            good, failed, tree, android = [], {}, None, False
            for job in jobs:
                try:
                    result, native, subset, conflicts = self.construct(root, tip, good + [job])
                    if conflicts:
                        failed.update(conflicts)
                        continue
                    tree, android, good = result, native, subset
                except (ValueError, RuntimeError) as error:
                    failed[job['sha']] = ('invalid', str(error)[:300])
            return tree, android, good, failed

    def prepare(self, tip, jobs):
        with self.staging(tip) as root:
            tree, android, good, failed = self.choose(root, tip, jobs)
            candidate = None
            if good:
                candidate = tip
                if tree != git(root, 'rev-parse', tip+'^{tree}'):
                    subject = 'Integrate %d reviewed Genie change%s' % (len(good), 's' if len(good)!=1 else '')
                    candidate = git(root, 'commit-tree', tree, '-p', tip, '-m', subject)
                # A single parent prevents exposing private drafts or side branch history.
                git(root, 'update-ref', 'refs/genie/candidate', candidate)
            with self.db:
                for sha, (state, reason) in failed.items():
                    self.db.execute('UPDATE jobs SET state=?, reason=? WHERE sha=?', (state,reason,sha))
                for row in good:
                    self.db.execute("""UPDATE jobs SET state='publishing',candidate=?,tip=?,android=?
                                     WHERE sha=?""", (candidate,tip,android,row['sha']))

    def deliver(self, pending, current):
        candidate, tip = pending[0]['candidate'], pending[0]['tip']
        require(all((job['candidate'],job['tip']) == (candidate,tip) for job in pending),
                'Inconsistent publication record')
        if current == tip and candidate != tip:
            require(git(self.cwd, 'rev-parse', candidate+'^') == tip, 'Unexpected publication parent')
            self.verify_remote()
            try:
                git(self.cwd, '-c','remote.origin.mirror=false','push','--no-follow-tags',
                    '--recurse-submodules=no','origin',candidate+':refs/heads/main')
            except (RuntimeError, Retry):
                pass  # A dropped response may follow a successful push.
            current = self.fetch()
        if git(self.cwd, 'merge-base', candidate, current) == candidate:
            with self.db:
                self.db.execute("""UPDATE jobs SET state='published',reason='',finished=?
                                 WHERE state='publishing'""", (int(time.time()),))
            return True
        require(current != tip, 'Push unconfirmed. Use drain to reconcile the exact candidate')
        require(git(self.cwd, 'merge-base', tip, current) == tip,
                'Main history changed. Review queued versions')
        # Another clone landed first. Replay the reviewed net changes against its new base.
        with self.db:
            self.db.execute("""UPDATE jobs SET state='queued',candidate=NULL,tip=NULL,android=0
                             WHERE state='publishing'""")
        return False

    def refresh(self):
        # Never stash, reset or change an occupied workspace. New tasks use the remote tip.
        if (git(self.main, 'rev-parse', '--abbrev-ref','HEAD') == 'main'
                and not git(self.main, 'status','--porcelain')
                and git(self.main, 'merge-base', 'HEAD', ORIGIN) == git(self.main, 'rev-parse','HEAD')):
            git(self.main, 'merge', '--no-autostash','--ff-only', ORIGIN)

    def observe(self):
        # A private, optional post-publish observer receives only the public commit ID.
        # Never run observer code from a candidate. Start it detached without waiting.
        observer = self.store/'observe.py'
        if self.local or not observer.is_file():
            return
        require(not observer.is_symlink() and observer.stat().st_uid == os.getuid()
                and not observer.stat().st_mode & 0o022, 'Check observer permissions')
        for row in self.db.execute("""SELECT DISTINCT candidate FROM jobs
                                  WHERE state='published' AND android=1 AND observed=0""").fetchall():
            sha = row[0]
            subprocess.Popen([sys.executable,'-I','-B',str(observer),sha], cwd=self.main,
                             stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,
                             start_new_session=True,close_fds=True)
            with self.db:
                self.db.execute('UPDATE jobs SET observed=1 WHERE candidate=?', (sha,))

    def hold(self, candidate):
        # Never guess whether a failed push landed. Only quarantine the exact pending
        # batch on explicit request, with a fresh remote read under the same lock.
        with (self.store/'publisher.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            pending = self.rows('publishing')
            require(pending and all(j['candidate']==candidate for j in pending),
                    'Only an exact pending candidate can be held')
            current = self.fetch()
            if git(self.cwd,'merge-base',candidate,current) == candidate:
                self.deliver(pending,current)
                self.observe()
                return
            with self.db:
                self.db.execute("UPDATE jobs SET state='held',reason='Publication paused by submitter' WHERE candidate=?",
                                (candidate,))

    def drain(self):
        try:
            self._drain()
        except (Retry,RuntimeError,ValueError,subprocess.SubprocessError,OSError,sqlite3.Error) as error:
            # Detached workers must make operational failures visible without
            # revealing paths, credentials or subprocess output in the journal.
            reason = 'Retry drain after checking Git and connectivity (' + type(error).__name__ + ')'
            with self.db:
                self.db.execute("UPDATE jobs SET reason=? WHERE state IN ('queued','publishing')", (reason,))
            raise

    def _drain(self):
        # Enqueue/status use their own short SQLite transactions even while checks run.
        with (self.store/'publisher.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            if self.rows('publishing') or self.rows('queued'):
                if not self.local:
                    channel.owner()
                for _ in range(4):
                    current = self.fetch()
                    pending = self.rows('publishing')
                    if not pending:
                        jobs = self.rows('queued')
                        if not jobs:
                            break
                        try:
                            self.prepare(current, jobs)
                        except Retry:
                            if _ == 3:
                                raise
                            time.sleep(2 ** _)
                            continue
                        pending = self.rows('publishing')
                        if not pending:
                            break
                    if self.deliver(pending, current) and not self.rows('queued'):
                        break
                else:
                    raise RuntimeError('Main kept advancing. Submissions retained for drain')
            self.observe()
            if not self.local and self.db.execute("SELECT 1 FROM jobs WHERE state='published'").fetchone():
                try:
                    self.refresh()
                except (RuntimeError, Retry):
                    print('Publication confirmed. Local main could not fast-forward.', file=sys.stderr)

    def finish(self, slug):
        require(SLUG.fullmatch(slug), 'Invalid task name')
        path = self.main.parent / ('Genie-work-' + slug)
        require(git(path, 'symbolic-ref','--short','HEAD') == WORK + slug, 'Unexpected worktree')
        sha = git(path,'rev-parse','HEAD')
        record = self.row(sha)
        require(record and record['state'] == 'published' and record['branch'] == WORK + slug,
                'Only a confirmed published task may be finished')
        require(not git(path,'status','--porcelain','--ignored'), 'Keep worktree with local files')
        git(self.main,'worktree','remove',str(path))
        # Compare-and-delete only the exact local head recorded in the receipt.
        git(self.main,'update-ref','-d','refs/heads/'+WORK+slug,sha)
        git(self.main,'update-ref','-d','refs/genie/submissions/'+sha,sha)
        return self.describe(record)


def main():
    global channel
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='action', required=True)
    for action in ('start', 'finish'):
        sub.add_parser(action).add_argument('slug')
    submit = sub.add_parser('submit', help='Publish the reviewed task, combining concurrent submissions')
    submit.add_argument('--reviewed', required=True, metavar='FULL_SHA')
    submit.add_argument('--he', default='', help='Reviewed Hebrew release note for Android')
    submit.add_argument('--en', default='', help='Reviewed English release note for Android')
    submit.add_argument('--contract', action='append', default=[], help='Shared exclusive UI or logic contract')
    submit.add_argument('--detach', action='store_true', help='Return immediately with a durable receipt')
    sub.add_parser('status')
    sub.add_parser('hold', help='Set aside an unconfirmed batch after checking origin').add_argument('candidate')
    sub.add_parser('drain', help='Resume queued submissions or recover an interrupted publication')
    args = parser.parse_args()
    os.umask(0o077)
    os.environ.update(GIT_TERMINAL_PROMPT='0', GH_PROMPT_DISABLED='1', GH_HOST='github.com')
    broker = Broker(Path.cwd())
    if not broker.local:
        sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'android'))
        import release_channel as channel
    if args.action == 'start':
        print(json.dumps(broker.start(args.slug)))
    elif args.action == 'finish':
        print(json.dumps(broker.finish(args.slug)))
    elif args.action == 'submit':
        broker.enqueue(args.reviewed, args.he, args.en, args.contract)
        record = broker.row(args.reviewed)
        if record['state'] in ('queued','publishing'):
            if args.detach:
                subprocess.Popen([sys.executable,'-B',str(Path(__file__).resolve()),'drain'],
                                 cwd=broker.main, start_new_session=True,close_fds=True,
                                 stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            else:
                time.sleep(max(0,record['created'] + 4 - time.time()))
                broker.drain()
                record = broker.row(args.reviewed)
        print(json.dumps(broker.describe(record)))
        if record['state'] != 'published' and not (args.detach and record['state'] in ('queued','publishing')):
            return 2
    else:
        if args.action == 'hold':
            broker.hold(args.candidate)
        if args.action == 'drain':
            jobs = broker.rows('queued')
            if jobs and not broker.rows('publishing'):
                time.sleep(max(0,jobs[0]['created'] + 4 - time.time()))
            broker.drain()
        print(json.dumps([broker.describe(row) for row in broker.db.execute('SELECT * FROM jobs ORDER BY id')]))
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (ValueError, OSError, RuntimeError, Retry, sqlite3.Error, subprocess.SubprocessError) as error:
        print(json.dumps(dict(error=str(error)[:240])), file=sys.stderr)
        sys.exit(1)
