"""Bounded, content-free QA observations from one approved Genie Link peer."""
import hashlib
import json
import os
import re
import secrets
import time

SCREENS = frozenset("""
app_start welcome link settings line pair invite verify approval paired ready assistant
wa_loading wa_welcome wa_options wa_number wa_request wa_code wa_qr wa_error wa_connected
wa_call inbox thread projects wishes calls actions agenda timer alarm event reminder message
weather app calculator preferences
""".split())
EVENTS = frozenset("""
role_open role_ok role_skip link_skip overlay_open usage_open line_mode line_route
link_create link_ready link_copy link_share link_error link_cancel link_expired link_ok
link_pause link_resume wa_start wa_manual wa_phone wa_qr_only wa_cancel wa_back wa_retry
wa_requested wa_ready wa_hold wa_hold_failed wa_approved wa_finish wa_limited wa_rejected wa_timeout wa_unavailable wa_expired wa_open
wa_copy wa_copy_fail wa_open_fail wa_linked wa_demo wa_unlink launch upgrade crash
foreground background call_connect call_listen call_speak call_end call_error mic
connection service auth model configuration unavailable timeout script_error mic_request mic_allowed mic_denied number_request number_allowed number_denied
""".split())
LINE_EVENTS = frozenset("line_chatgpt line_codex line_paired line_commit line_play line_prepare line_resumed line_deferred line_recover voice_account voice_setup voice_limit voice_region voice_reply voice_runtime voice_plan voice_storage voice_session voice_login".split())
EVENTS = EVENTS | LINE_EVENTS
DAY = 86_400_000
KEEP = 7 * DAY
ROW_LIMIT = 500
SESSION_LIMIT = 13  # current and up to 12 previous sessions
VERSION_LIMIT = 32


def save(path, record):
    """Publish one complete private snapshot. Pairing credentials also require fsync."""
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    temp = path.with_name('.'+path.name+'.'+secrets.token_hex(8))
    try:
        with open(os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as f:
            json.dump(record, f, separators=(',', ':'))
            f.flush()
            if 'secret' in record:
                os.fsync(f.fileno())
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)


def bounded(value, low, high):
    if type(value) is not int or not low <= value <= high:
        raise ValueError()
    return value


def epoch(value):
    return bounded(value, 946684800000, 4102444800000)


def build_number(value):
    return bounded(value, 44, 2_100_000_000)


def allowed(value, options):
    if not isinstance(value, str) or value not in options:
        raise ValueError()
    return value


def rows_for(data, limit):
    if not isinstance(data, dict) or not isinstance(data.get('session'), str):
        raise ValueError()
    if not re.fullmatch('[0-9a-f]{16}', data['session']):
        raise ValueError()
    rows = data.get('rows')
    if not isinstance(rows, list) or len(rows) > limit:
        raise ValueError()
    prev = 0
    for row in rows:
        if not isinstance(row, list) or len(row) != 6:
            raise ValueError()
        seq, at, kind, screen, name, duration = row
        prev = bounded(seq, prev + 1, 2**53 - 1)
        epoch(at)
        allowed(kind, ('enter', 'exit', 'event'))
        allowed(screen, SCREENS)
        allowed(name, EVENTS if kind == 'event' else ('',))
        bounded(duration, 0, DAY if kind == 'exit' else 0)
    return dict(session=data['session'], rows=rows)


def observation(data):
    """Only project validated fields. A device reporting off cannot submit rows."""
    result = dict(build=build_number(data.get('build')), installed=epoch(data.get('installed')),
                  story=allowed(data.get('story'), ('on', 'off', 'eligible')))
    if result['story'] == 'on' and 'timeline' in data:
        item = data['timeline']
        timeline = rows_for(item, 96)
        if 'pairingRows' in item:
            extra = rows_for(dict(session=timeline['session'], rows=item['pairingRows']),
                             96 - len(timeline['rows']))['rows']
            for row in extra:
                allowed(row[4], ('wa_hold', 'wa_hold_failed', 'wa_approved', 'wa_finish'))
            combined = sorted(timeline['rows'] + extra, key=lambda row: row[0])
            timeline = rows_for(dict(session=timeline['session'], rows=combined), 96)
        if 'voiceRows' in item:
            voice = rows_for(dict(session=timeline['session'], rows=item['voiceRows']),
                             96 - len(timeline['rows']))['rows']
            for row in voice:
                allowed(row[4], LINE_EVENTS)
            combined = sorted(timeline['rows'] + voice, key=lambda row: row[0])
            timeline = rows_for(dict(session=timeline['session'], rows=combined), 96)
        current = item.get('current')
        timeline['current'] = allowed(current, SCREENS) if current != '' else ''
        timeline['elapsed'] = bounded(item.get('elapsed'), 0, DAY)
        result['timeline'] = timeline
        if 'chatUi' in data and current:
            result['chatUi'] = bounded(data['chatUi'], result['build'], 2_100_000_000)
    return result


def scope(phone):
    if not re.fullmatch('[a-f0-9]{64}', phone):
        raise ValueError()
    return hashlib.sha256(b'genie/debug/1/' + bytes.fromhex(phone)).hexdigest()


def arm_debug(root):
    """Owner-only opt-in for the existing QA pairing, never a future device."""
    with (root/'owner.json').open() as source:
        owner = scope(json.load(source)['phone'])
    save(root/'debug-owner.json', dict(owner=owner))


def read_private(path, owner):
    try:
        if path.stat().st_size < 128 * 1024:
            data = json.loads(path.read_bytes())
            if isinstance(data, dict) and data.get('owner') == owner:
                return data
    except (OSError, ValueError, RecursionError):
        pass
    return {}


class History:
    def __init__(self, root, phone):
        self.path = root/'story-history.json'
        self.marker = root/'debug-owner.json'
        self.owner = scope(phone)
        self.versions, self.sessions = [], []
        self.live = {}
        self.last_seen = None
        data = read_private(self.path, self.owner)
        try:
            self.versions = [
                dict(build=build_number(v['build']), installed=epoch(v['installed']), seen=epoch(v['seen']))
                for v in data['versions'][-VERSION_LIMIT:]]
            self.sessions = [
                dict(build=build_number(s['build']), **rows_for(s, ROW_LIMIT))
                for s in data['sessions'][-SESSION_LIMIT:]]
        except (KeyError, TypeError, ValueError):
            self.versions, self.sessions = [], []
            self.path.unlink(missing_ok=True)
        if not read_private(self.marker, self.owner):
            self.marker.unlink(missing_ok=True)
        self.trim()
        if data and self.archive() != data and self.path.is_file():
            save(self.path, self.archive())

    def armed(self):
        return bool(read_private(self.marker, self.owner))

    def trim(self):
        """Use row time, never the arrival time of a repeated heartbeat."""
        now = int(time.time() * 1000)
        left = ROW_LIMIT
        kept = []
        for session in reversed(self.sessions[-SESSION_LIMIT:]):
            rows = [row for row in session['rows'] if now - KEEP <= row[1] <= now + DAY][-left:]
            if rows:
                kept.append(dict(session, rows=rows))
                left -= len(rows)
                if not left:
                    break
        self.sessions = kept[::-1]
        self.versions = [v for v in self.versions[-VERSION_LIMIT:] if v['seen'] >= now - KEEP]

    def archive(self):
        return dict(owner=self.owner, versions=self.versions, sessions=self.sessions)

    def merge(self, info, now):
        build, installed = info['build'], info['installed']
        if not self.versions or (self.versions[-1]['build'], self.versions[-1]['installed']) != (build, installed):
            self.versions.append(dict(build=build, installed=installed, seen=now))
        if info['story'] != 'eligible':
            self.marker.unlink(missing_ok=True)
        self.live = {k: info[k] for k in ('build', 'installed', 'story')}
        if info['story'] != 'on':
            self.sessions = []
            return
        if 'timeline' not in info:
            return
        t = info['timeline']
        self.live['timeline'] = {k: t[k] for k in ('session', 'current', 'elapsed')}
        sid = t['session']
        rows = {}
        for session in self.sessions:
            if session['session'] == sid and session['build'] == build:
                rows = {r[0]: r for r in session['rows']}
                self.sessions.remove(session)
                break
        # Phone sends a rolling snapshot. Keep the first observation of each sequence.
        for row in t['rows']:
            rows.setdefault(row[0], row)
        self.sessions.append(dict(session=sid, build=build, rows=[rows[i] for i in sorted(rows)]))

    def report(self, info=None):
        """One report for the loopback console. Only a live health ping carries call state."""
        before = self.archive()
        now = int(time.time() * 1000)
        result = {}
        if info is not None:
            self.last_seen = now
            if 'build' not in info:
                self.live = {}
                return info
            self.versions = self.versions.copy()
            self.sessions = self.sessions.copy()
            self.merge(info, now)
            result = {k: info[k] for k in ('state', 'assistant', 'fault', 'chatUi') if k in info}
        self.trim()
        if self.archive() != before:
            save(self.path, self.archive())
        result.update(self.live)
        if self.last_seen and self.live:
            result['lastSeen'] = self.last_seen
        if self.versions:
            result['versions'] = self.versions
        if 'timeline' in result:
            current = result['timeline']
            matching = self.sessions and self.sessions[-1]['session'] == current['session'] and self.sessions[-1]['build'] == result['build']
            result['timeline'] = dict(current, rows=self.sessions[-1]['rows'] if matching else [])
            result['sessions'] = self.sessions[:-1] if matching else self.sessions[-12:]
        elif self.sessions:
            result['sessions'] = self.sessions[-12:]
        return result
