#!/usr/bin/env bash
set -euo pipefail
echo "Preparing a disposable Android 34 AVD"
sudo chmod 666 /dev/kvm
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"
export ANDROID_USER_HOME="$RUNNER_TEMP/genie-android"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
export ANDROID_EMULATOR_HOME="$ANDROID_USER_HOME"
mkdir -p "$ANDROID_AVD_HOME"
image='system-images;android-34;google_apis;x86_64'
# Do not force a runtime upgrade on a runner with a working emulator.
# Only install missing components. A truncated download must not skip QA.
packages=()
if [[ ! -s "$ANDROID_HOME/system-images/android-34/google_apis/x86_64/system.img" ]]; then
  packages+=("$image")
fi
if ! emulator -version >/dev/null 2>&1; then
  packages+=('emulator')
fi
if (( ${#packages[@]} )); then
  for attempt in 1 2 3; do
    if sdkmanager "${packages[@]}" >/dev/null; then break; fi
    if (( attempt == 3 )); then exit 1; fi
    echo "Retrying Android SDK preparation after a failed download"
    sleep "$((attempt * 4))"
  done
fi
echo no | avdmanager create avd --force --name genie --package "$image" --path "$ANDROID_AVD_HOME/genie.avd"
test -s "$ANDROID_AVD_HOME/genie.avd/config.ini"
printf 'avd.ini.encoding=UTF-8\npath=%s/genie.avd\ntarget=android-34\n' "$ANDROID_AVD_HOME" > "$ANDROID_AVD_HOME/genie.ini"
emulator -list-avds |grep -x genie
pulseaudio --start --exit-idle-time=-1
pactl load-module module-null-sink sink_name=genie_out rate=48000 >/dev/null
pactl set-default-sink genie_out
export QEMU_AUDIO_DRV=pa
ulimit -c 0
emulator @genie -feature -Vulkan -no-window -no-snapshot -no-boot-anim -gpu swiftshader_indirect -cores 2 -memory 3072 -no-metrics >"$RUNNER_TEMP/avd.log" 2>&1 &
echo $! > "$RUNNER_TEMP/avd.pid"
sleep 4
kill -0 "$(cat "$RUNNER_TEMP/avd.pid")" || { tail -20 "$RUNNER_TEMP/avd.log"; exit 1; }
timeout 90 adb wait-for-device || { tail -20 "$RUNNER_TEMP/avd.log"; exit 1; }
timeout 150 bash -c 'until adb shell getprop sys.boot_completed | grep -q 1; do sleep 2; done'
boot_ready=$SECONDS
adb shell input keyevent 82
adb shell wm size 540x1170
adb shell wm density 220
adb shell settings put system screen_off_timeout 1800000
adb shell svc power stayon true
if [[ "${GENIE_AGENT_PROOF:-}" == 1 || "${GENIE_AGENT_PROOF:-}" == only ]]; then
  bash android/tests/phone-agent-lab/run.sh
  if [[ "$GENIE_AGENT_PROOF" == only ]]; then
    bash android/tests/native-voice-lab/run.sh
    exit 0
  fi
fi
adb install -r build/Genie.apk
if [[ "${GENIE_ROTATION_PROOF:-}" == 1 || "${GENIE_OTA_PROOF:-}" == 1 ]]; then
  [[ -z "${TICKET:-}" ]]
  if [[ "${GENIE_OTA_PROOF:-}" == 1 ]]; then
    [[ "${GITHUB_WORKFLOW:-}" == 'Android · UI update proof' ]]
    proof_script=(android/lab/ota.py observe)
  else
    [[ "${GITHUB_WORKFLOW:-}" == 'Android · Rotation proof' ]]
    proof_script=(android/lab/rotation.py)
  fi
  bash android/lab/fixture/install.sh
  # As in the main lab, let first-boot content providers finish restarting
  # before interacting with the launcher and inbox.
  remaining=$((105 - (SECONDS - boot_ready)))
  if (( remaining > 0 )); then sleep "$remaining"; fi
  timeout 30 adb shell am wait-for-broadcast-barrier >/dev/null
  python3 -Bu "${proof_script[@]}"
  exit 0
fi
pkg=io.akeyo.genie.qa
# Model the three user permissions on this disposable CI guest only.
adb shell pm grant "$pkg" android.permission.RECORD_AUDIO
adb shell appops set "$pkg" SYSTEM_ALERT_WINDOW allow
adb shell appops set "$pkg" GET_USAGE_STATS allow
mkdir -p proof
# Keep Android's package installer out of the interval measured between
# the clean launcher intent and the onboarding UI assertion.
bash android/lab/fixture/install.sh
# A fresh API 34 guest lost a content provider during early setup.
# Separate that window from a *cold* Genie launch. Count the
# preceding lab and install work toward the settling time. No app prewarm,
# process restart, retry or change to the launch/picker assertions.
remaining=$((105 - (SECONDS - boot_ready)))
if (( remaining > 0 )); then
  echo "Allowing first boot services to settle for ${remaining}s before cold launch"
  sleep "$remaining"
fi
timeout 30 adb shell am wait-for-broadcast-barrier >/dev/null
python3 android/lab/launcher.py
adb forward tcp:37111 localabstract:genie.qa.v1
adb shell getprop ro.hardware
adb shell dumpsys webviewupdate |grep 'Current WebView' || true
for i in {1..30}; do
  kill -0 "$(cat "$RUNNER_TEMP/avd.pid")" || { tail -15 "$RUNNER_TEMP/avd.log"; exit 1; }
  if adb shell cat /proc/net/unix | grep -q genie.qa.v1; then break; fi
  sleep 1
done
sleep 5
trap 'timeout 8 adb logcat -d -s Genie:I AndroidRuntime:E RoleManagerService:I RoleControllerService:I VoiceInteractionManagerService:I VoiceInteractionServiceInfo:I | tail -25 || true' EXIT
export GENIE_GUEST_TEST=1
python3 android/lab/choose.py
adb shell dumpsys role > "$RUNNER_TEMP/roles"
adb shell settings get secure assistant
adb logcat -d -s Genie:I |tail -12
# The emulator can die after adb get-state succeeds. Record only its exit
# category so an incomplete run does not get diagnosed as a missing UI.
finish_proof() {
  local status=$1 pid emulator_status=0
  pid=$(cat "$RUNNER_TEMP/avd.pid")
  if [[ $status != 0 ]] && ! kill -0 "$pid" 2>/dev/null; then
    wait "$pid" || emulator_status=$?
    if [[ $emulator_status == 139 ]]; then
      echo "::error::Android emulator process crashed during proof (SIGSEGV)"
      touch "$RUNNER_TEMP/genie-emulator-crash"
    fi
  elif [[ ${disconnected:-0} == 0 ]]; then
    timeout 8 adb logcat -d -s Genie:I AndroidRuntime:E | tail -24 || true
  fi
}
trap 'finish_proof "$?"' EXIT
result=0
python3 android/lab/proof.py || result=1
# adb logcat waits for a replacement device following an emulator crash.
# There is no second guest in this job. Fail closed and retain proof logs.
if ! kill -0 "$(cat "$RUNNER_TEMP/avd.pid")" 2>/dev/null || ! timeout 8 adb get-state | grep -qx device; then
  disconnected=1
  echo "::error::Android lab guest disconnected during proof"
  exit 1
fi
if [[ $result != 0 ]]; then
  timeout 8 adb shell dumpsys activity activities |grep -E 'mResumedActivity|topResumedActivity|io.akeyo.genie' |head -20 || true
  timeout 8 adb logcat -d -s ActivityTaskManager:I VoiceInteractionManagerService:I |grep -E 'genie|assistant'|tail -14 || true
fi
# Only explicit settings navigation should reopen the activity.
python3 android/lab/linkcheck.py
adb uninstall io.akeyo.genie.lab
exit "$result"
