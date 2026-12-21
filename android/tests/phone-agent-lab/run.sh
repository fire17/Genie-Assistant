#!/usr/bin/env bash
# Run after android/lab/boot.sh. Never install a test package on a real phone.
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
pkg=io.akeyo.genie.agentlab
if device shell pm path "$pkg" | grep -q '^package:'; then exit 1; fi
lab=android/tests/phone-agent-lab
tmp=$(mktemp -d "$RUNNER_TEMP/phone-agent.XXXXXXXX")
installed=false
cleanup() {
    if "$installed"; then device uninstall "$pkg" >/dev/null || true; fi
    rm -rf "$tmp"
}
trap cleanup EXIT
mkdir "$tmp"/{classes,assets,native}
lua=$(python3 -B - "$tmp" <<'PY'
import runpy, sys
from pathlib import Path
root = Path("android")
entry, = (line.split() for line in (root / "native.lock").read_text().splitlines()
          if line.split()[1] == "native/luaj-jme.jar")
print(runpy.run_path(str(root / "test-friend-native.py"))["dependency"](entry, Path(sys.argv[1]), True))
PY
)
cp android/app/PhoneAgentCompute-LICENSE.txt "$tmp/assets/LuaJ-LICENSE.txt"
ffmpeg=$(python3 -c 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())')
"$ffmpeg" -nostdin -loglevel error -f lavfi -i 'testsrc2=size=160x96:rate=10:duration=3' \
    -f lavfi -i 'sine=frequency=440:sample_rate=48000:duration=3' \
    -c:v libx264 -profile:v baseline -pix_fmt yuv420p -bf 0 -g 10 -sc_threshold 0 \
    -c:a aac -b:a 64k -movflags +faststart "$tmp/assets/fixture.mp4"
javac --release 8 -encoding UTF-8 -cp "$sdk:$lua" -d "$tmp/classes" \
    android/app/PhoneAgent{Tools,Workspace,Media}.java android/app/PhoneMedia.java \
    android/app/Meta{Policy,Vault,Process}.java android/app/PhoneAgentCompute*.java "$lab/PhoneAgentSmoke.java"
# Exercise the same native client shipped inside the signed package, offline.
payload=(classes.dex)
scope=full
if [[ "${GENIE_AGENT_PROOF:-}" == only ]]; then
    # A manual agent-only run deliberately has no application APK.
    scope=agent
else
    unzip -q build/Genie.apk lib/x86_64/libgeniemeta.so -d "$tmp"
    payload+=(lib/x86_64/libgeniemeta.so)
fi
jar cf "$tmp/agent.jar" -C "$tmp/classes" .
aapt2 link -I "$sdk" --manifest "$lab/AndroidManifest.xml" -0 mp4 -A "$tmp/assets" -o "$tmp/base.apk"
d8 --lib "$sdk" --min-api 34 --output "$tmp" "$tmp/agent.jar" "$lua"
(
    cd "$tmp"
    zip -q base.apk "${payload[@]}"
    keytool -genkeypair -keystore lab.jks -storepass testonly -keypass testonly \
        -alias isolated -keyalg RSA -validity 1 -dname CN=Disposable >/dev/null
    zipalign -f 4 base.apk lab.apk
    apksigner sign --ks lab.jks --ks-pass pass:testonly lab.apk
)
device install "$tmp/lab.apk"
installed=true
timeout 60 adb -s "$serial" shell am instrument -w -r -e scope "$scope" "$pkg/io.akeyo.genie.qa.PhoneAgentSmoke" \
    | tr -d '\r' | tee "$tmp/result.txt"
if [[ "$scope" == full ]]; then grep -Fxq 'INSTRUMENTATION_RESULT: meta_lab=passed' "$tmp/result.txt"; fi
grep -Fxq 'INSTRUMENTATION_RESULT: agent_lab=passed' "$tmp/result.txt"
grep -Fxq 'INSTRUMENTATION_CODE: -1' "$tmp/result.txt"
