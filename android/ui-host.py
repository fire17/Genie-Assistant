"""Fingerprint inputs that cannot be replaced by the packed chat page."""
import hashlib
from pathlib import Path

root = Path(__file__).resolve().parents[1]
files = set()
for name in (
    'android/jerry/paper-cat.txt', 'android/app', 'android/telegram', 'android/res', 'android/core',
    'android/AndroidManifest.xml', 'android/PhotoAsset.java', 'android/SignUI.java',
    'android/build.sh', 'android/native.sh', 'android/native.lock', 'android/deps.sh',
    'android/whatsapp.sh', 'android/meta.sh', 'src/meta', 'android/core.sh', 'android/ui-host.py',
    'src/core', 'src/whatsapp', 'src/chat/photos', 'src/chat/emoji.woff2', 'src/heebo/LICENSE',
    'src/home.webp', 'src/duplex/backdrop.webp', 'src/chat/media',
    'docs/device/irohman_web.js', 'docs/device/irohman_web_bg.wasm', 'docs/device/LICENSE.txt',
):
    path = root / name
    if not path.exists():
        raise FileNotFoundError(name)
    for entry in path.rglob('*') if path.is_dir() else (path,):
        if not entry.is_file() or 'node_modules' in entry.parts or entry.name.endswith('_test.go'):
            continue
        if entry.suffix == '.md' or 'desktop' in entry.parts or entry.name == 'desktop.sh':
            continue
        # HTML/CSS/JS in app/ are bundled into index.html, except the separate Telegram library.
        if entry.parent == root / 'android/app' and entry.suffix in ('.html', '.js', '.css'):
            continue
        files.add(entry.relative_to(root).as_posix())
digest = hashlib.sha256()
for name in sorted(files):
    digest.update(name.encode() + b'\0' + hashlib.sha256((root / name).read_bytes()).digest())
print(digest.hexdigest(), end='')
