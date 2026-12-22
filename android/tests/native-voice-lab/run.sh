#!/usr/bin/env bash
# After android/lab/boot.sh, only on the disposable hosted emulator.
set -euo pipefail
cd "$(dirname "$0")/../../.."
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_OS:-}" == Linux && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || exit 1
export PATH="$JAVA_HOME_21_X64/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/build-tools/35.0.0:$PATH"
sdk="$ANDROID_HOME/platforms/android-35/android.jar"
serial=$(adb get-serialno)
[[ "$serial" =~ ^emulator-[0-9]+$ ]] || exit 1
device() { adb -s "$serial" "$@"; }
prop() { device shell getprop "$1" | tr -d '\r'; }
[[ "$(prop ro.build.version.sdk)" == 34 && "$(prop ro.product.cpu.abi)" == x86_64 ]] || exit 1
[[ "$(prop ro.boot.qemu)" == 1 || "$(prop ro.kernel.qemu)" == 1 ]] || exit 1
# The production peer opens the emulator's normal capture path after session.started.
# Require a virtual sink and no physical input devices on the host.
pactl list short sources | awk '$2=="genie_out.monitor"{ok=1} $2 !~ /[.]monitor$/{bad=1} END{exit bad||!ok}'
pkg=io.akeyo.genie.voicelab
if device shell pm path "$pkg" | grep -q '^package:'; then exit 1; fi
lab=android/tests/native-voice-lab
tmp=$(mktemp -d "$RUNNER_TEMP/native-voice.XXXXXXXX")
installed=false
cleanup() {
    if "$installed"; then device uninstall "$pkg" >/dev/null || true; fi
    rm -rf "$tmp"
}
trap cleanup EXIT
mkdir -p "$tmp/classes" "$tmp/lib/x86_64"
read -r digest path route < <(awk '$2=="native/webrtc.aar"' android/native.lock)
[[ "$digest" =~ ^[a-f0-9]{64}$ && "$route" == io/github/webrtc-sdk/android/* ]] || exit 1
aar="build/$path"
if [[ ! -s "$aar" ]]; then
    aar="$tmp/webrtc.aar"
    for repo in https://repo.maven.apache.org/maven2 https://maven-central.storage-download.googleapis.com/maven2 https://repo1.maven.org/maven2; do
        if curl --proto '=https' --proto-redir '=https' -fsSL --retry 2 --connect-timeout 10 --max-time 90 "$repo/$route" -o "$aar"; then break; fi
    done
fi
printf '%s  %s\n' "$digest" "$aar" | sha256sum -c -
so=libjingle_peerconnection_so.so
unzip -p "$aar" classes.jar > "$tmp/webrtc.jar"
unzip -p "$aar" "jni/x86_64/$so" > "$tmp/lib/x86_64/$so"
# Run the candidate capture path with WebRTC as the sole recording owner.
sed '/audio.setAudioRecordEnabled(/d' android/app/NativeVoicePeer.java > "$tmp/NativeVoicePeer.java"
javac --release 8 -encoding UTF-8 -cp "$sdk:$tmp/webrtc.jar" -d "$tmp/classes" \
    "$tmp/NativeVoicePeer.java" android/app/NativeVoiceSession.java "$lab/NativeVoiceSmoke.java"
jar cf "$tmp/lab.jar" -C "$tmp/classes" .
aapt2 link -I "$sdk" --manifest "$lab/AndroidManifest.xml" -o "$tmp/base.apk"
d8 --lib "$sdk" --min-api 34 --output "$tmp" "$tmp/lab.jar" "$tmp/webrtc.jar"
(
    cd "$tmp"
    zip -q base.apk classes.dex "lib/x86_64/$so"
    keytool -genkeypair -keystore lab.jks -storepass testonly -keypass testonly \
        -alias isolated -keyalg RSA -validity 1 -dname CN=Disposable >/dev/null
    zipalign -f 4 base.apk lab.apk
    apksigner sign --ks lab.jks --ks-pass pass:testonly lab.apk
)
device install -g "$tmp/lab.apk"
installed=true
device logcat -b crash -c
timeout 90 adb -s "$serial" shell am instrument -w -r "$pkg/io.akeyo.genie.qa.NativeVoiceSmoke" \
    | tr -d '\r' > "$tmp/result.txt" || true
if ! grep -Fq 'native_voice_lab=passed' "$tmp/result.txt"; then
    # Only the synthetic emulator package. No device log is saved or uploaded.
    device logcat -b main -d -v raw | grep -E '(org\.webrtc\.audio\.|[A-Za-z.]+(Exception|Error):|java.lang.AssertionError)' | grep -Eiv '(password|offer:|answer:|^a=|^v=|candidate:|auth:|token:)' | cut -c1-185 | tail -36 || true
    device logcat -b crash -d -v raw | grep -E '^([[:space:]]*(#|at (org.webrtc|io.akeyo.genie.qa)|Caused by:|[A-Za-z0-9.]+(Error|Exception)|signal |Abort message:|Fatal signal|FATAL EXCEPTION))' | grep -Eiv '(password|offer:|answer:|^a=|^v=|candidate:|auth:|token:)' | cut -c1-210 | head -62 || true
    device logcat -d -v raw | grep -E '(^# (Fatal error in|Check failed)|^GENIE_LAB_[a-z_]+$)' | tail -20 || true
    grep -E 'Process crashed|INSTRUMENTATION_CODE:' "$tmp/result.txt" | cut -c1-100 || true
fi
# Print only fixed test phase names. No SDP, WebRTC logs or recorded data.
grep -E '^INSTRUMENTATION_RESULT: native_voice_lab=[a-z0-9_-]+$' "$tmp/result.txt" || exit 1
grep -Fxq 'INSTRUMENTATION_RESULT: native_voice_lab=passed' "$tmp/result.txt"
grep -Fxq 'INSTRUMENTATION_CODE: -1' "$tmp/result.txt"
