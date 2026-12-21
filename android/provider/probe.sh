#!/usr/bin/env bash
# Usage: ANDROID_SERIAL=emulator-N bash android/provider/probe.sh /path/to/runtime.apk
# Use a disposable ARM64 AVD only. Both APKs use an ephemeral test key.
set -euo pipefail
[[ "$ANDROID_SERIAL" =~ ^emulator-[0-9]+$ ]]
export PATH="$ANDROID_HOME/build-tools/35.0.0:$ANDROID_HOME/platform-tools:$PATH"
test "$(adb shell getprop ro.product.cpu.abi)" = arm64-v8a
root=$PWD
apk=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
test -s "$apk"
lab=$(mktemp -d)
trap 'rm -rf "$lab"' EXIT
cd "$lab"
cat > AndroidManifest.xml <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="io.akeyo.genie.check" android:versionCode="1">
 <uses-sdk android:minSdkVersion="29" android:targetSdkVersion="35"/>
 <queries><package android:name="io.akeyo.genie.codex"/></queries>
 <uses-permission android:name="android.permission.INTERNET"/>
 <application android:label="Runtime check"><activity android:name="io.akeyo.genie.qa.Probe" android:exported="true"/></application>
</manifest>
XML
platform="$ANDROID_HOME/platforms/android-35/android.jar"
javac --release 8 -classpath "$platform" -d . "$root"/android/{provider/Probe,app/GenieDialogs,app/CodexPackage,app/PhoneCodex*,app/PhoneAgentTools,app/PhoneConversations}.java
d8 --min-api 29 --lib "$platform" --output . io/akeyo/genie/qa/*.class
aapt2 link -I "$platform" --manifest AndroidManifest.xml -o probe.apk
zip -q probe.apk classes.dex
keytool -genkeypair -keystore temp.jks -alias lab -keyalg RSA -keysize 2048 -validity 2 -storepass temporary -dname "CN=Local Test"
apksigner sign --ks temp.jks --ks-pass pass:temporary probe.apk
apksigner sign --ks temp.jks --ks-pass pass:temporary --out test-runtime.apk "$apk"
adb install test-runtime.apk
adb install probe.apk
adb logcat -c
adb shell am start -n io.akeyo.genie.check/io.akeyo.genie.qa.Probe
for i in {1..45}; do
  adb logcat -d -s GenieProbe >report
  if grep -q 'PASS' report; then cat report; exit 0; fi
  if grep -q 'FAIL' report; then break; fi
  sleep 1
done
adb logcat -d -s GenieProbe AndroidRuntime libc DEBUG |tail -35
exit 1
