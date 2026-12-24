"""Build a bounded catalogue of stable, upstream-signed zipapps. No phone data."""
import hashlib
import json
from datetime import datetime
from pathlib import Path
import re
import subprocess
import sys
import tempfile

PUBLIC_KEY = '45d6b415928b5f3e228b461fa9e6d7eb56a824931c785ece00279a06c7a6d6e5'
PUBLISHER = 'AC0CBBE6848D6A873464AF4E57CF65933B5A7581'


def get(url, limit=131072):
    return subprocess.check_output(['curl', '--proto', '=https', '-fsSL', '--max-filesize',
                                    str(limit), '--max-time', '40', '--retry', '2', url])


def generate(directory):
    key = get('https://raw.githubusercontent.com/yt-dlp/yt-dlp/master/public.key')
    if hashlib.sha256(key).hexdigest() != PUBLIC_KEY:
        raise ValueError('Review upstream public key change')
    gpg = ['gpg', '--homedir', str(directory), '--batch', '--no-auto-key-retrieve']
    subprocess.run(gpg + ['--import'], input=key, check=True)
    releases = json.loads(get('https://api.github.com/repos/yt-dlp/yt-dlp/releases?per_page=8', 1048576))
    rows = []
    for release in releases:
        tag = release['tag_name']
        if release['draft'] or release['prerelease'] or not re.fullmatch(r'20\d\d\.\d\d\.\d\d(?:\.\d+)?', tag):
            continue
        epoch = int(datetime.fromisoformat(release['published_at'].replace('Z', '+00:00')).timestamp())
        asset, = [a for a in release['assets'] if a['name'] == 'yt-dlp']
        base = 'https://github.com/yt-dlp/yt-dlp/releases/download/' + tag + '/'
        sums, sig = directory / 'checksums', directory / 'sig'
        sums.write_bytes(get(base + 'SHA2-256SUMS'))
        sig.write_bytes(get(base + 'SHA2-256SUMS.sig'))
        result = subprocess.check_output(gpg + ['--status-fd', '1', '--verify', str(sig), str(sums)])
        if not any(line.startswith('[GNUPG:] VALIDSIG ') and line.endswith(' ' + PUBLISHER)
                   for line in result.decode().splitlines()):
            raise ValueError('Unrecognized yt-dlp signer')
        digest, = re.findall('^([a-f0-9]{64})  yt-dlp$', sums.read_text(), flags=re.M)
        if asset['digest'] != 'sha256:' + digest or not 1000000 <= asset['size'] <= 12582912:
            raise ValueError('Invalid zipapp asset')
        rows.append(f"{tag} {epoch} {asset['size']} {digest}\n")
    if not rows:
        raise ValueError('No stable release found')
    return ''.join(rows)


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp:
        Path(sys.argv[1]).write_text(generate(Path(tmp)), encoding='ascii')
