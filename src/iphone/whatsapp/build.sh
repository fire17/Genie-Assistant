#!/usr/bin/env bash
# Build the isolated PWA companion using the same pinned engine as Android.
set -euo pipefail
cd "$(dirname "$0")/../../.."
root="$PWD"
# A normal deterministic build never consults WhatsApp. Explicit refresh is
# for releases to avoid stale companion revisions unsupported by the server.
if [[ "${1:-}" == --refresh-version ]]; then
  (cd src/whatsapp && go run ../iphone/whatsapp/refresh.go)
  shift
fi
revision="$(cat src/iphone/whatsapp/client-version)"
[[ "$revision" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 1
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
out="${1:-docs/iphone/wa}"
mkdir -p "$stage/out"
(
  cd src/whatsapp
  # coder/websocket 1.8.15 blocks inside the JS error callback waiting for
  # the subsequent close callback. WebKit emits the pair on cancellation.
  # Schedule the existing close logic asynchronously in the browser build
  # only, leaving the module cache and all native builds untouched.
  ws="$(go list -f '{{.Dir}}' github.com/coder/websocket)"
  client="$(go list -f '{{.Dir}}' github.com/polymorfa/hypermeow)"
  mkdir -p "$stage/companion/pwa"
  cp ./*.go go.mod go.sum "$stage/companion/"
  cp ../iphone/whatsapp/{main,sqlite}.go "$stage/companion/pwa/"
  cp -R "$ws" "$stage/companion/browser-websocket"
  cd "$stage/companion"
  cp -R "$client" browser-client
  chmod -R u+w browser-websocket browser-client
  python3 - <<'PYFIX'
from pathlib import Path
p = Path('browser-websocket/ws_js.go')
src = p.read_text()
marker = 'c.setCloseErr(errors.New(v.Get("message").String()))\n\t\tc.closeWithInternal()'
if src.count(marker) != 1:
    raise SystemExit("Check whether the WebSocket error callback still needs asynchronous close")
src = src.replace(marker, marker.replace('c.closeWithInternal()', 'go c.closeWithInternal()'))
# A one-shot worker must detach before Go exits. Browser WebSockets reject
# reserved close codes (including GoingAway) and can wait indefinitely for
# a peer to close. The interactive client retains its normal close handshake.
marker = 'err := c.ws.Close(int(code), reason)'
if src.count(marker) != 1:
    raise SystemExit("Review the browser WebSocket close lifecycle")
p.write_text(src.replace(marker, """if js.Global().Get("genieWake").Type() == js.TypeObject {
        c.releaseOnClose()
        c.releaseOnError()
        c.releaseOnMessage()
        err := c.ws.Close(1000, "")
        c.close(net.ErrClosed, err == nil)
        return err
    }
    """ + marker))
# Respect caller cancellation during the initial network wait. The pinned
# upstream wait otherwise holds the database for 20 seconds on a dead link.
p = Path('browser-client/handshake.go')
src = p.read_text()
marker = 'case <-time.After(NoiseHandshakeResponseTimeout):'
if src.count(marker) != 1:
    raise SystemExit("Review client cancellation while connecting")
p.write_text(src.replace(marker, 'case <-ctx.Done():\n\t\treturn ctx.Err()\n\t' + marker))
PYFIX
  go mod edit -replace=github.com/coder/websocket=./browser-websocket -replace=github.com/polymorfa/hypermeow=./browser-client
  export GOOS=js GOARCH=wasm CGO_ENABLED=0
  go build -trimpath -buildvcs=false -ldflags="-s -w -buildid= -X main.clientVersion=$revision" -o "$stage/engine.wasm" ./pwa
  go list -deps -f '{{with .Module}}{{.Path}} {{.Dir}}{{end}}' ./pwa | LC_ALL=C sort -u > "$stage/modules"
  go_root="$(go env GOROOT)"
  cp "$go_root/lib/wasm/wasm_exec.js" "$stage/out/"
  if ! test -f "$go_root/LICENSE"; then go_root="$go_root/.."; fi
  cp "$go_root/LICENSE" "$stage/Go-LICENSE"
)
# The public distribution includes the prebuilt assets. Build time is the
# only point at which the registry is needed. Never evaluate package scripts.
(
  cd "$stage"
  npm pack --ignore-scripts --silent '@sqlite.org/sqlite-wasm@3.55.0-build1' >/dev/null
  python3 - <<'PY'
import base64, gzip, hashlib, pathlib, shutil, tarfile
path = pathlib.Path
pkg = path('sqlite.org-sqlite-wasm-3.55.0-build1.tgz')
expected = '2ajHNbyUy2uYQRSRJzHOV/AofeV2Cf0EuXg/3oCvlvJa7QXurx2BEn5YiDsCpnUcilXbtc178Tf5um1ZpYZ5BA=='
if base64.b64encode(hashlib.sha512(pkg.read_bytes()).digest()).decode() != expected:
    raise SystemExit("SQLite package failed integrity check")
with tarfile.open(pkg) as archive:
    for src, dst in [
        ('dist/sqlite3-bundler-friendly-CKJF5XEn.mjs', 'sqlite3.mjs'),
        ('dist/sqlite3.wasm', 'sqlite3.wasm'),
    ]:
        path('out', dst).write_bytes(archive.extractfile('package/'+src).read())
    path('out/NOTICE.txt').write_bytes(
        b'Distribution of Go web runtime and @sqlite.org/sqlite-wasm 3.55.0-build1\n\n'
        + path('Go-LICENSE').read_bytes() + b'\n' + archive.extractfile('package/LICENSE.md').read())
with path('out/NOTICE.txt').open('ab') as notice:
    for line in path('modules').read_text().splitlines():
        if not line or line.startswith('genie/whatsapp '):
            continue
        module, directory = line.split(' ', 1)
        notice.write(f'\n\n{module}\n'.encode())
        for file in sorted(path(directory).glob('LICENSE*')):
            if file.is_file():
                notice.write(file.read_bytes().strip() + b'\n')
# Normalize trailing whitespace in license text and blank comment lines.
for filename in ['out/NOTICE.txt', 'out/sqlite3.mjs']:
    dest = path(filename)
    dest.write_bytes(b'\n'.join(line.rstrip(b' \t') for line in dest.read_bytes().split(b'\n')).rstrip(b'\n') + b'\n')
with path('engine.wasm').open('rb') as src, path('out/engine.wasm.gz').open('wb') as dest:
    with gzip.GzipFile(filename='', fileobj=dest, mode='wb', mtime=0, compresslevel=6) as stream:
        shutil.copyfileobj(src, stream)
PY
)
cp "$root/src/iphone/whatsapp/worker.js" "$stage/out/"
mkdir -p "$out"
cp "$stage/out/"* "$out/"
