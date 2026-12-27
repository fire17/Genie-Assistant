#!/bin/bash
# Sign locally. This script does not timestamp, notarize or distribute.
set -euo pipefail
app="${1:?Provide a staged Genie app bundle}"
id="${GENIE_MAC_SIGNING_IDENTITY:--}"
[[ "$app" = *.app && "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Contents/Info.plist")" == io.akeyo.genie.mac ]]
[[ "$id" == "-" || "$id" =~ ^[[:xdigit:]]{40}$ ]] || { echo 'Expected one signing identity fingerprint.' >&2; exit 1; }
codesign -f -s "$id" --timestamp=none -i io.akeyo.genie.mac.engine "$app/Contents/MacOS/GenieEngine"
codesign -f -s "$id" --timestamp=none "$app"
codesign --verify --deep --strict "$app"
if [[ "$id" != "-" ]]; then
  codesign --verify --strict -R='anchor apple generic and identifier "io.akeyo.genie.mac" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists' "$app"
fi
