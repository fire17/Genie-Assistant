#!/usr/bin/env bash
# Ship the same generated Genie Chat page with a locally scoped Go host.
set -euo pipefail
cd "$(dirname "$0")/../.."
dest="${1:-$PWD/build/Genie Chat}"
mkdir -p "$(dirname "$dest")"
dest="$(cd "$(dirname "$dest")" && pwd)/$(basename "$dest")"
target="$dest"
assets="$target"
binary=genie-chat
case "$(go env GOOS)" in
 darwin)
  [[ "$dest" == *.app ]] || dest="$dest.app"
  target="$dest/Contents/MacOS"
  assets="$dest/Contents/Resources"
  mkdir -p "$target" "$assets"
  cat > "$dest/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>genie-chat</string>
<key>CFBundleIdentifier</key><string>io.akeyo.genie.chat</string>
<key>CFBundleName</key><string>Genie Chat</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleIconFile</key><string>Genie.icns</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundleShortVersionString</key><string>0.18</string>
<key>LSUIElement</key><true/>
</dict></plist>
PLIST
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  mkdir "$tmp/Genie.iconset"
  for size in 16 32 128 256 512; do
   for scale in 1 2; do
    suffix=''; if [[ "$scale" == 2 ]];then suffix='@2x';fi
    sips -z $((size*scale)) $((size*scale)) src/composer/512.png --out "$tmp/Genie.iconset/icon_${size}x${size}$suffix.png" >/dev/null
   done
  done
  iconutil -c icns "$tmp/Genie.iconset" -o "$dest/Contents/Resources/Genie.icns"
  ;;
 windows) binary=genie-chat.exe;;
esac
mkdir -p "$target"
(cd src/whatsapp && CGO_ENABLED=1 go build -mod=readonly -tags sqlite_omit_load_extension -trimpath -ldflags '-s -w' -o "$target/$binary" ./cmd/desktop)
mkdir -p "$assets/device"
cp docs/demo/index.html "$assets/index.html"
cp docs/device/{irohman_web.js,irohman_web_bg.wasm,LICENSE.txt} "$assets/device/"
if [[ "$(go env GOOS)" == darwin ]];then
 codesign --force --sign - "$dest"
 codesign --verify --deep --strict "$dest"
fi
