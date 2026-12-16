#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
dest="${1:-$PWD/build/Genie Composer.app}"
test "$(uname)" = Darwin
mkdir -p "$(dirname "$dest")"
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
app="$temp/Genie Composer.app"
resources="$app/Contents/Resources"
mkdir -p "$resources" "$app/Contents/MacOS"
cp macos/Info.plist "$app/Contents/"
node src/composer/build.cjs mac "$resources"
if [[ -n "${GENIE_SERVICE_DIR:-}" ]]; then
  test -f "$GENIE_SERVICE_DIR/server.ts"
  plutil -create xml1 "$resources/Local.plist"
  plutil -insert Bun -string "$(command -v bun)" "$resources/Local.plist"
  plutil -insert Service -string "$GENIE_SERVICE_DIR" "$resources/Local.plist"
fi
icons="$temp/Genie.iconset"
mkdir "$icons"
for size in 16 32 128 256 512; do
  sips -z $size $size src/composer/512.png --out "$icons/icon_${size}x${size}.png" >/dev/null
  sips -z $((size*2)) $((size*2)) src/composer/512.png --out "$icons/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$icons" -o "$resources/Genie.icns"
flags=(-O -whole-module-optimization -target "$(uname -m)-apple-macos14.0")
if [[ "${COMPOSER_SMOKE:-}" = 1 ]]; then
  flags+=(-D COMPOSER_TEST)
  plutil -replace CFBundleIdentifier -string io.akeyo.genie.composer.smoke "$app/Contents/Info.plist"
fi
swiftc "${flags[@]}" macos/*.swift -o "$app/Contents/MacOS/GenieComposer"
codesign --force --sign - --timestamp=none "$app"
codesign --verify --strict "$app"
if [[ -e "$dest" ]]; then
  test "$(plutil -extract CFBundleIdentifier raw "$dest/Contents/Info.plist")" = "$(plutil -extract CFBundleIdentifier raw "$app/Contents/Info.plist")"
  mv "$dest" "$temp/old.app"
fi
mv "$app" "$dest" || { if [[ -e "$temp/old.app" ]]; then mv "$temp/old.app" "$dest"; fi; exit 1; }
echo "$dest"
