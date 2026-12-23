#!/bin/bash
# Use cloud-managed distribution signing on a trusted Mac. Do not store keys in the repo.
set -euo pipefail
: "${ASC_KEY_ID:?}" "${ASC_ISSUER_ID:?}" "${APPLE_TEAM_ID:?}" "${ASC_KEY_PATH:?}"
archive=${1:?supply the reviewed, unsigned Genie.xcarchive}
[[ -f "$ASC_KEY_PATH" && -d "$archive" ]]
app="$archive/Products/Applications/Genie.app"
[[ $(plutil -extract CFBundleIdentifier raw "$app/Info.plist") == dev.fire17.geniechat ]]
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
plist="$temp/export.plist"
plutil -create xml1 "$plist"
plutil -insert method -string app-store-connect "$plist"
plutil -insert signingStyle -string automatic "$plist"
plutil -insert teamID -string "$APPLE_TEAM_ID" "$plist"
plutil -insert manageAppVersionAndBuildNumber -bool NO "$plist"
plutil -insert destination -string upload "$plist"
xcodebuild -exportArchive -archivePath "$archive" -exportPath "$temp/export" -exportOptionsPlist "$plist" \
  -allowProvisioningUpdates -authenticationKeyPath "$ASC_KEY_PATH" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID"
