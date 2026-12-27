#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
dest="${1:-$PWD/build/Genie for Mac.app}"
[[ $(uname) == Darwin && $(uname -m) == arm64 && "$dest" = *.app && ! -e "$dest" ]] || { echo 'Choose an unused .app destination on macOS' >&2; exit 1; }
mkdir -p "$(dirname "$dest")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
app="$tmp/Genie.app"
bin="$app/Contents/MacOS"
res="$app/Contents/Resources"
mkdir -p "$bin" "$res" "$tmp/Genie.iconset"
cp macos/Genie/Info.plist "$app/Contents"
node macos/Genie/tests/bundle.cjs "$res/Telegram.js"
cp docs/iphone/icon-512.png "$res/Brand.png"
for side in 16 32 128 256 512; do
 for scale in 1 2; do
   extra=""; if [[ "$scale" = 2 ]]; then extra="@2x"; fi
   sips -z "$((side*scale))" "$((side*scale))" "$res/Brand.png" --out "$tmp/Genie.iconset/icon_${side}x${side}${extra}.png" >/dev/null
 done
done
iconutil -c icns "$tmp/Genie.iconset" -o "$res/Genie.icns"
(cd src/whatsapp && CGO_ENABLED=1 go build -mod=readonly -tags sqlite_omit_load_extension -ldflags '-s -w -linkmode=internal' -o "$bin/GenieEngine" ./cmd/genie-mac)
bash macos/Genie/transport.sh "$tmp/iroh"
swiftc -O -whole-module-optimization -target arm64-apple-macos14.4 \
  -I "$tmp/iroh" -I "$tmp/iroh/Iroh.xcframework/macos-arm64/Headers" -L "$tmp/iroh" -lIrohLib \
  -L "$tmp/iroh/Iroh.xcframework/macos-arm64" -liroh_ffi -framework SystemConfiguration -framework CoreWLAN -framework Network \
  macos/Genie/*.swift -o "$bin/Genie"
codesign -f -s - --timestamp=none "$bin/GenieEngine"
codesign -f -s - --timestamp=none "$app"
codesign --verify --deep --strict "$app"
mv "$app" "$dest"
echo "$dest"
