"""Offline checks. Requires API 35, pinned build/lib jars and build/json.jar.
Set GENIE_VIDEO_CLI to the verified 2026.12.12 zipapp and install desktop
python3.11 to also test the actual extractor against synthetic metadata only.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
import hashlib
import os
import runpy
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
ANDROID = ROOT / 'android'
SOURCE = ANDROID / 'app/video'
SHA = '64dc23fcd1838b1c085d20b4e60c63add7d8847f93348f58f28dc91ddf9a07cf'


def connections():
    guard = runpy.run_path(str(SOURCE / 'metadata.py'))['network_guard'](('youtube.com',))
    guard('urllib.Request', ('https://www.youtube.com/watch',))
    guard('socket.getaddrinfo', ('www.youtube.com', 443))
    guard('socket.connect', (None, ('8.8.8.8', 443)))
    cases = [('socket.connect', (None, (addr, 443))) for addr in (
        'localhost', '10.0.0.1', '169.254.169.254', '0.0.0.0', '100.64.1.1', '127.0.0.1',
        '::ffff:127.0.0.1', 'fe80::1', 'fc00::1', '::1', '2002:7f00:1::', 'ff02::1', '224.1.2.3')]
    cases.extend([('socket.getaddrinfo', ('local', 443)), ('socket.connect', (None, ('8.8.8.8', 80))),
                  ('urllib.Request', ('http://www.youtube.com/',)), ('urllib.Request', ('https://127.0.0.1/',)),
                  ('urllib.Request', ('https://www.youtube.com@evil.invalid/',)), ('subprocess.Popen', ())])
    for event, args in cases:
        try:
            guard(event, args)
        except PermissionError:
            continue
        raise AssertionError(event)
    print('Metadata redirects and socket destination checks passed')


def java(temp):
    deps = runpy.run_path(str(ANDROID / 'test-friend-native.py'))
    jar = deps['dependency'](deps['DESKTOP'][1], temp)
    platform = Path(os.environ['ANDROID_HOME']) / 'platforms/android-35/android.jar'
    cp = os.pathsep.join([str(ROOT / 'build/lib/*'), jar])
    stub = temp / 'WhatsApp.java'
    stub.write_text('package io.akeyo.genie.qa; class WhatsApp {byte[] noteBytes(byte[] b){throw new AssertionError();}}')
    classes = [ANDROID / 'app' / (n + '.java') for n in (
        'VideoRuntime', 'VideoStream', 'PhoneCodexTunnel', 'ChatPlayback', 'UpdateFeed', 'VideoEngine', 'LinkedVideo')]
    subprocess.run(['javac', '--release', '8', '-cp', cp + os.pathsep + str(platform), '-d', temp, *classes,
                    stub, ANDROID / 'tests/VideoRuntimeTest.java', ANDROID / 'tests/VideoEngineTest.java'], check=True)
    subprocess.run(['java', '-ea', '-cp', os.pathsep.join([str(temp), cp, str(platform)]),
                    'io.akeyo.genie.qa.VideoEngineTest', temp], check=True, timeout=12)
    subprocess.run(['java', '-ea', '-cp', str(temp) + os.pathsep + cp,
                    'io.akeyo.genie.qa.VideoRuntimeTest', sys.executable], check=True, timeout=12)


def extractor(tmp, cli):
    assert hashlib.sha256(cli.read_bytes()).hexdigest() == SHA
    apk = tmp / 'base.apk'
    subprocess.run([sys.executable, '-ISB', SOURCE / 'stage.py', 'assets', apk], cwd=ROOT, check=True)
    env = dict(PATH=os.environ['PATH'], PYTHONPATH=str(apk) + '/assets/genie_video', PYTHONHOME=str(tmp))
    def run(code):
        return subprocess.check_output(['python3.11', '-B', '-S', '-P', '-X', 'utf8', '-c', code, tmp, cli],
                                       input=b'\n', env=env, timeout=10).decode().strip()
    assert run('import bootstrap') == '2026.12.12'
    for host in ('www.instagram.com', 'www.youtube.com', 'www.tiktok.com'):
        result = run("""
import sys, json
sys.path[:] = [sys.path[0], sys.argv[2]]
def offline(event, args):
    if event.startswith('socket.'):
        raise AssertionError(event)
sys.addaudithook(offline)
import metadata, yt_dlp
def sample(self, url, *, download=True, process=True, **kwargs):
    assert not download and not process
    assert self.params['simulate'] and self.params['skip_download'] and not self.params['check_formats']
    assert not self.params.get('cookiefile') and not self.params.get('js_runtimes')
    assert len(self._ies) == 1
    return {'title':'Example', 'id':'EX123', 'duration':45.2, 'availability':'public', 'formats':[
        {'url':'https://cdn.invalid/video.mp4', 'ext':'mp4', 'vcodec':'h264', 'acodec':'aac'},
        {'url':'https://cdn.invalid/adaptive.mp4', 'ext':'mp4', 'vcodec':'h264', 'acodec':'none'}]}
yt_dlp.YoutubeDL.extract_info = sample
metadata.main('https://""" + host + """/')
""")
        assert 'video.mp4' in result and 'adaptive' not in result
    print('Pinned zipapp with packaged stdlib and synthetic extractor results passed')


if __name__ == '__main__':
    with TemporaryDirectory() as directory:
        temp = Path(directory)
        connections()
        java(temp)
        if 'GENIE_VIDEO_CLI' in os.environ:
            extractor(temp, Path(os.environ['GENIE_VIDEO_CLI']).resolve())
