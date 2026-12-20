#!/usr/bin/env bash
# This separate, ephemeral test package never ships with Genie.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "$(adb get-serialno)" == emulator-* ]]
cd "$(dirname "$0")"
export PATH="$ANDROID_HOME/build-tools/35.0.0:$PATH"
sdk="$ANDROID_HOME/platforms/android-35/android.jar"
dir=$(mktemp -d "$RUNNER_TEMP/guest-test.XXXXXXXX")
trap 'rm -rf "$dir"' EXIT
javac --release 8 -classpath "$sdk" -d "$dir" Layout.java
aapt2 link -I "$sdk" --manifest AndroidManifest.xml -o "$dir/test.apk"
cd "$dir"
d8 --lib "$sdk" --min-api 34 --output . io/akeyo/genie/lab/Layout.class
zip -q test.apk classes.dex
keytool -genkeypair -keystore test.jks -storepass testonly -keypass testonly -alias test -keyalg RSA -validity 1 -dname CN=Guest >/dev/null
zipalign -f 4 test.apk check.apk
apksigner sign --ks test.jks --ks-pass pass:testonly check.apk
adb install --no-incremental check.apk
