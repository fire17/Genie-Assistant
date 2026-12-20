#!/usr/bin/env bash
set -euo pipefail
target=${1:?Path to Android assets/telegram.js}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp "$(dirname "$0")"/{package.json,package-lock.json,client.js,cards.js,portraits.js,media.js,voice.js,build.mjs} "$tmp/"
(
 cd "$tmp"
 npm ci --no-fund --no-audit --ignore-scripts
 node build.mjs
)
cp "$tmp/telegram.js" "$target"
