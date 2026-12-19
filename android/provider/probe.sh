#!/usr/bin/env bash
set -euo pipefail
export PATH="$ANDROID_HOME/build-tools/35.0.0:$ANDROID_HOME/platform-tools:$PATH"
mkdir -p build work
cd work
cat > AndroidManifest.xml <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="io.akeyo.genie.check" android:versionCode="1">
 <uses-sdk android:minSdkVersion="29" android:targetSdkVersion="35"/>
 <queries><package android:name="io.akeyo.genie.codex"/></queries>
 <uses-permission android:name="android.permission.INTERNET"/>
 <application android:label="Runtime check"><activity android:name=".Probe" android:exported="true"/></application>
</manifest>
XML
platform="$ANDROID_HOME/platforms/android-35/android.jar"
javac --release 8 -classpath "$platform" -d . ../android/provider/Probe.java
d8 --min-api 29 --lib "$platform" --output . io/akeyo/genie/check/*.class
aapt2 link -I "$platform" --manifest AndroidManifest.xml -o probe.apk
zip -q probe.apk classes.dex
keytool -genkeypair -keystore temp.jks -alias lab -keyalg RSA -keysize 2048 -validity 2 -storepass temporary -dname "CN=Local Test"
apksigner sign --ks temp.jks --ks-pass pass:temporary --out ../build/Genie.apk probe.apk
apksigner sign --ks temp.jks --ks-pass pass:temporary --out test-runtime.apk ../runtime.apk
cd ..
# Reuse the same boot path as the Android device lab.
sed '/^adb install -r build\/Genie.apk/,$d' android/lab/boot.sh >work/boot.sh
bash work/boot.sh
adb install work/test-runtime.apk
adb install build/Genie.apk
adb shell am start -n io.akeyo.genie.check/.Probe
for i in {1..45}; do
  adb logcat -d -s GenieProbe >work/report
  if grep -q 'PASS' work/report; then cat work/report; exit 0; fi
  if grep -q 'FAIL' work/report; then break; fi
  sleep 1
done
adb logcat -d -s GenieProbe AndroidRuntime libc DEBUG |tail -55
exit 1
