#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
d="${1:?pass a temporary directory}"
mkdir -p "$d"
node macos/Genie/tests/bundle.cjs "$d/Telegram.js"
node macos/Genie/channels.cjs "$d"
cp docs/iphone/icon-512.png "$d/Brand.png"
bash macos/Genie/transport.sh "$d"
files=()
for f in macos/Genie/*.swift; do [[ "$f" == */App.swift ]] || files+=("$f"); done
swiftc -target arm64-apple-macos14.4 -I "$d" -I "$d/Iroh.xcframework/macos-arm64/Headers" -L "$d" -lIrohLib \
  -L "$d/Iroh.xcframework/macos-arm64" -liroh_ffi -framework SystemConfiguration -framework CoreWLAN -framework Network \
  "${files[@]}" macos/Genie/tests/Smoke.swift -o "$d/Smoke"
"$d/Smoke" "$d"
