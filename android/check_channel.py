"""Check anonymous client access using the same transport as the Android app."""
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parent


def client(*args):
    # Never pass release credentials, a GitHub client or local pairing data to the probe.
    env = {k: os.environ[k] for k in ('PATH', 'JAVA_HOME', 'TMPDIR') if k in os.environ}
    with tempfile.TemporaryDirectory() as classes:
        subprocess.run(['javac', '--release', '8', '-d', classes, ROOT/'app/UpdateFeed.java',
                        ROOT/'app/UiBundle.java', ROOT/'tests/PublicUpdates.java'],
                       check=True, env=env, timeout=30)
        result = subprocess.check_output(['java', '-cp', classes, 'io.akeyo.genie.qa.PublicUpdates', *args],
                                         env=env, text=True, timeout=240)
        return int(result)


def check_assets(feed, ui, digest):
    version = client('assets', feed, str(ui.stat().st_size), digest)
    print(f'Anonymous client verified the staged OTA and both APK downloads for {version}.')


def check_feed(feed):
    version = client('feed', feed)
    print(f'Anonymous clients discovered {version} for both Android packages.')


def main():
    # Standalone read-only audit. Reuse the same signer, ABI, package, version
    # and UI checks used by the publisher, even without access to CI artifacts.
    from publish_updates import verify, verify_ui
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        version = client('live', root)
        apks = [root/f'Genie-{version}{suffix}.apk' for suffix in ('-arm64', '')]
        for apk, arm64 in zip(apks, (True, False)):
            _, cert = verify(apk, version, arm64)
            print(f'Verified {apk.name} ({apk.stat().st_size:,} bytes)')
        ui = root/f'Genie-{version}.ui'
        verify_ui(ui, version, cert, apks)
        print(f'Verified {ui.name} ({ui.stat().st_size:,} bytes) against both APKs.')


if __name__ == '__main__':
    main()
