#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
sdk=${ANDROID_HOME:?Android SDK required}
export PATH="$sdk/build-tools/35.0.0:$PATH"
platform="$sdk/platforms/android-35/android.jar"
source android/apkpack/compress.sh
mkdir -p build
out="$PWD/build"
# The two CI phases share one job-private directory on one runner. Local
# callers keep the original one-command build and need no Actions variables.
mode=${1:-all}
case "$mode" in
  all) tmp=$(mktemp -d) ;;
  prepare|finish|failed)
    : "${RUNNER_TEMP:?}" "${GITHUB_RUN_ID:?}" "${GITHUB_RUN_ATTEMPT:?}" "${GITHUB_SHA:?}"
    tmp="$RUNNER_TEMP/genie-apk"
    binding="$GITHUB_RUN_ID/$GITHUB_RUN_ATTEMPT/$GITHUB_SHA"
    if [[ "$mode" == prepare ]]; then
      mkdir -m 700 "$tmp"
    else
      [[ -f "$tmp/prepared" && ! -L "$tmp" && "$(cat "$tmp/prepared")" == "$binding" ]]
      if [[ "$mode" == finish ]]; then
        : "${GENIE_WA_LIBS:?}" "${GENIE_QA_KEY:?}" "${GENIE_QA_PASS:?}"
      fi
    fi
    ;;
  *) echo "Unknown build phase" >&2; exit 2 ;;
esac
trace=timing.txt
ui_pid=''
# The Linux runner supplies wall time in Bash and a monotonic clock in /proc.
# Record only fixed labels. A failed measurement must never change a build's exit.
timed_build=${GENIE_BUILD_TIMING:-}
mark_stage() {
  [[ "$timed_build" == 1 ]] || return 0
  local uptime
  if ! read -r uptime _ </proc/uptime ||
      ! printf '%s %s %s\n' "$1" "${EPOCHREALTIME:-}" "$uptime" >>"$tmp/${trace:-timing.txt}"; then
    timed_build=
  fi
}
export_times() {
  [[ "$timed_build" == 1 ]] || return 0
  if [[ "$1" == 0 ]]; then mark_stage success; else mark_stage failed; fi
  python3 -ISB android/build_timing.py "$tmp/timing.txt" 2>/dev/null || true
}
cleanup() {
  local code=$1
  if [[ -n "$ui_pid" ]]; then wait "$ui_pid" || true; fi
  if [[ -n "$apk_join_pid" ]]; then wait "$apk_join_pid" || true; fi
  if [[ "$mode" == prepare && "$code" == 0 ]]; then return; fi
  if [[ "$mode" == failed ]]; then code=1; fi
  export_times "$code"
  rm -rf "$tmp"
}
trap 'cleanup "$?"' EXIT
if [[ "$mode" == failed ]]; then exit 0; fi

prepare_ui() {
  mark_stage telegram
  bash android/telegram/build.sh "$tmp/assets/telegram.js"
  mark_stage assets
  cp docs/device/irohman_web{.js,_bg.wasm} docs/device/LICENSE.txt "$tmp/assets/"
  cp android/app/WebRTC-LICENSE.txt "$tmp/assets/"
  cp android/jerry/paper-cat.txt "$tmp/assets/genie-cat.txt"
  cp src/meta/LICENSE "$tmp/assets/GenieMeta-AGPL.txt"
  cp src/meta/NOTICE "$tmp/assets/GenieMeta-NOTICE.txt"
  cp android/app/PhoneAgentCompute-LICENSE.txt "$tmp/assets/LuaJ-LICENSE.txt"
  cp -R android/app/fonts "$tmp/assets/fonts"
  cp src/chat/emoji.woff2 "$tmp/assets/fonts/emoji.woff2"
  mkdir "$tmp/assets/art"
  cp src/home.webp src/duplex/backdrop.webp src/chat/media/{opal1.jpg,opal2.jpg,opal3.jpg,poster.jpg,opal.mp4} "$tmp/assets/art/"
  cp src/heebo/LICENSE "$tmp/assets/fonts/LICENSE"
  cp -R src/chat/photos "$tmp/assets/photos"
  java -Djava.awt.headless=true android/PhotoAsset.java src/chat/photos/sun.jpg "$tmp/assets/art/sun.png"
  mark_stage ui-package
  node android/pack.cjs "$tmp/assets/index.html" "$tmp/assets/art/sun.png" --apk-font --apk-art
  python3 android/ui-host.py > "$tmp/assets/ui-host.txt"
  mark_stage resources
  aapt2 compile --dir android/res -o "$tmp/res.zip"
  aapt2 link -0 webp -0 jpg -0 png -0 mp4 -I "$platform" --manifest android/AndroidManifest.xml --version-code "${GITHUB_RUN_NUMBER:-1}" --replace-version -A "$tmp/assets" -o "$tmp/base.apk" "$tmp/res.zip"
}

prepare_native() {
  mark_stage native-compile
  bash android/native.sh "$tmp/classes"
  mark_stage dex
  jar cf "$tmp/app.jar" -C "$tmp/classes" .
  d8 --lib "$platform" --min-api 29 --output "$tmp" "$tmp/app.jar" build/lib/{okhttp,okio}.jar build/native/*.jar
  mark_stage native-assemble
  for aar in build/native/*.aar; do
   unzip -qo "$aar" 'jni/arm64-v8a/*' 'jni/armeabi-v7a/*' 'jni/x86_64/*' 'jni/x86/*' -d "$tmp"
  done
  python3 -ISB android/app/video/stage.py native "$tmp/jni"
  bash android/core.sh "$tmp/jni"
}

if [[ "$mode" != finish ]]; then
  mkdir "$tmp/assets" "$tmp/classes"
  mark_stage dependencies
  prepare_apk_join "$tmp"
  bash android/deps.sh
  if [[ "$mode" == prepare && $(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 1) -ge 4 ]] &&
     awk '/^MemAvailable:/ {ok = $2 >= 4194304} END {exit !ok}' /proc/meminfo; then
    # The UI writes only assets, res.zip and base.apk. No shared timing file.
    (
      trace=timing-ui.txt
      trap 'if [[ $? == 0 ]]; then mark_stage success; else mark_stage failed; fi' EXIT
      prepare_ui
    ) &
    ui_pid=$!
  else
    prepare_ui
  fi
  prepare_native
  if [[ -n "$ui_pid" ]]; then
    mark_stage native-end
    wait "$ui_pid"
    ui_pid=''
  fi
  python3 -ISB android/app/video/stage.py assets "$tmp/base.apk"
  if [[ "$mode" == prepare ]]; then
    finish_apk_join "$tmp"
    mark_stage abi-join
    printf '%s\n' "$binding" > "$tmp/prepared"
    exit 0
  fi
fi

if [[ -n "${GENIE_WA_LIBS:-}" ]]; then
  for abi in arm64-v8a armeabi-v7a x86 x86_64; do
    cp "$GENIE_WA_LIBS/$abi/libgeniewa.so" "$GENIE_WA_LIBS/$abi/libgeniemeta.so" "$tmp/jni/$abi/"
  done
else
  bash android/whatsapp.sh "$tmp/jni"
  bash android/meta.sh "$tmp/jni"
fi
mark_stage apk-package
# Compress the bytecode and all native modules once. Both packages use
# identical assets and ARM64 payloads by default.
package_apk "$tmp"
cp "$tmp/base.apk" "$tmp/arm64.apk"
zip -qd "$tmp/arm64.apk" 'lib/armeabi-v7a/*' 'lib/x86/*' 'lib/x86_64/*'
# Only explicitly requested ARM64 distributions preload a signed runtime.
if [[ -n "${GENIE_PRELOAD_CODEX_APK:-}" ]]; then
  mark_stage runtime-stage
  python3 android/provider/stage.py "$GENIE_PRELOAD_CODEX_APK" --out "$tmp/preload"
  (cd "$tmp/preload" && zip -q -9 -r "$tmp/arm64.apk" lib assets)
  unzip -p "$tmp/arm64.apk" lib/arm64-v8a/libcodex_app_server.so | cmp - "$tmp/preload/lib/arm64-v8a/libcodex_app_server.so"
fi
mark_stage key
if [[ -n "${GENIE_QA_KEY:-}" ]]; then
  printf '%s' "$GENIE_QA_KEY" | base64 -d > "$tmp/qa.jks"
else
  GENIE_QA_PASS="$(openssl rand -hex 24)"
  export GENIE_QA_PASS
  keytool -genkeypair -keystore "$tmp/qa.jks" -alias qa -keyalg RSA -keysize 2048 -validity 30 -storepass:env GENIE_QA_PASS -dname "CN=Local Genie Test"
fi
sign_genie_package() {
  mark_stage "$3-align"
  zipalign -f 4 "$tmp/$1.apk" "$tmp/unsigned.apk"
  mark_stage "$3-sign"
  apksigner sign --ks "$tmp/qa.jks" --ks-pass env:GENIE_QA_PASS --out "$out/$2.apk" "$tmp/unsigned.apk"
  mark_stage "$3-content"
  unzip -p "$out/$2.apk" assets/fonts/emoji.woff2 | cmp - src/chat/emoji.woff2
  # AssetFileDescriptor requires uncompressed APK entries for bounded seeks.
  python3 - "$out/$2.apk" "$tmp/assets/art" <<'PY_ART'
from pathlib import Path
import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as apk:
    for path in Path(sys.argv[2]).iterdir():
        asset = apk.getinfo('assets/art/' + path.name)
        if asset.compress_type != zipfile.ZIP_STORED or apk.read(asset) != path.read_bytes():
            raise SystemExit('Invalid Android artwork asset ' + path.name)
PY_ART
}
sign_genie_package arm64 Genie-arm64 arm64
sign_genie_package base Genie universal
mark_stage ui-sign
java android/SignUI.java "$tmp/qa.jks" "$tmp/assets" "${GITHUB_RUN_NUMBER:-1}" "$out/Genie.ui"
