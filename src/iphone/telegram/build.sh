#!/usr/bin/env bash
# Refresh the optional module from the Android client's pinned browser SDK.
# A normal static site build uses the reviewed result without npm or secrets.
set -euo pipefail
cd "$(dirname "$0")/../../.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
out="${1:-docs/iphone/telegram.js}"
cp android/telegram/{package.json,package-lock.json,client.js,cards.js,portraits.js,media.js,voice.js,build.mjs} "$tmp/"
(
  cd "$tmp"
  unset GENIE_TELEGRAM_API_ID GENIE_TELEGRAM_API_HASH
  python3 - <<'PY'
from pathlib import Path
for path, before, after in (
    ('build.mjs', "target:'chrome100'", "target:['safari16.4','chrome100']"),
    ('client.js', "deviceModel:'Genie Chat · Android'", "deviceModel:'Genie Chat · Web'"),
):
    p=Path(path)
    source=p.read_text()
    assert source.count(before)==1
    p.write_text(source.replace(before,after))
PY
  npm ci --no-fund --no-audit --ignore-scripts --prefer-offline
  node build.mjs
)
cp "$tmp/telegram.js" "$out"
