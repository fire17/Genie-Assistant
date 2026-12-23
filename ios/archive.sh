#!/bin/bash
# All generated sources and the Xcode build live outside the checkout.
set -euo pipefail
cd "$(dirname "$0")"
: "${1:?supply a destination xcarchive}"
archive="$1"
[[ "$archive" = /* && ! -e "$archive" ]] || exit 2
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
cp -R Genie project.yml "$temp/"
icon="$temp/Genie/Assets.xcassets/AppIcon.appiconset"
mkdir -p "$icon"
printf '%s\n' '{"info":{"author":"xcode","version":1}}' > "$icon/../Contents.json"
printf '%s\n' '{"images":[{"filename":"Icon.png","idiom":"universal","platform":"ios","size":"1024x1024"}],"info":{"author":"xcode","version":1}}' > "$icon/Contents.json"
sips -z 1024 1024 ../docs/iphone/icon-512.png --out "$icon/Icon.png" >/dev/null
cd "$temp"
xcodegen generate
plutil -lint Info.plist
if [[ "${GENIE_VALIDATE_ONLY:-0}" == 1 ]]; then swiftc -frontend -parse Genie/*.swift; exit; fi
xcodebuild archive -project Genie.xcodeproj -scheme Genie -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$archive" -derivedDataPath "$temp/derived" \
  CURRENT_PROJECT_VERSION="${GENIE_BUILD:-1}" CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY=""

# Target presets can override a project-level device family. Verify the actual binary.
app="$archive/Products/Applications/Genie.app"
plutil -extract UIDeviceFamily json -o - "$app/Info.plist" | grep -Fx '[1]'
test "$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")" = dev.fire17.geniechat
test "$(plutil -extract CFBundleSupportedPlatforms.0 raw "$app/Info.plist")" = iPhoneOS
lipo "$app/Genie" -verify_arch arm64
