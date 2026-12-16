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
sdkmanager "$image" 'emulator' >/dev/null
echo no | avdmanager create avd --force --name genie --package "$image" --path "$ANDROID_AVD_HOME/genie.avd"
test -s "$ANDROID_AVD_HOME/genie.avd/config.ini"
printf 'avd.ini.encoding=UTF-8\npath=%s/genie.avd\ntarget=android-34\n' "$ANDROID_AVD_HOME" > "$ANDROID_AVD_HOME/genie.ini"
emulator -list-avds |grep -x genie
pulseaudio --start --exit-idle-time=-1
pactl load-module module-null-sink sink_name=genie_out rate=48000 >/dev/null
pactl set-default-sink genie_out
export QEMU_AUDIO_DRV=pa
emulator @genie -no-window -no-snapshot -no-boot-anim -gpu swiftshader_indirect -cores 2 -memory 3072 -no-metrics >"$RUNNER_TEMP/avd.log" 2>&1 &
echo $! > "$RUNNER_TEMP/avd.pid"
sleep 4
kill -0 "$(cat "$RUNNER_TEMP/avd.pid")" || { tail -20 "$RUNNER_TEMP/avd.log"; exit 1; }
timeout 90 adb wait-for-device || { tail -20 "$RUNNER_TEMP/avd.log"; exit 1; }
timeout 150 bash -c 'until adb shell getprop sys.boot_completed | grep -q 1; do sleep 2; done'
adb shell input keyevent 82
adb shell wm size 540x1170
adb shell wm density 220
adb shell settings put system screen_off_timeout 1800000
adb shell svc power stayon true
adb install -r build/Genie.apk
pkg=io.akeyo.genie.qa
adb shell cmd role add-role-holder --user 0 android.app.role.ASSISTANT "$pkg"
adb shell cmd package set-home-activity --user 0 "$pkg/.Genie"
adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.HOME
adb forward tcp:37111 localabstract:genie.qa.v1
adb shell getprop ro.hardware
adb shell dumpsys webviewupdate |grep 'Current WebView' || true
for i in {1..30}; do
  if adb shell cat /proc/net/unix | grep -q genie.qa.v1; then break; fi
  sleep 1
done
sleep 5
mkdir -p proof
adb exec-out screencap -p > proof/home.png
adb shell dumpsys role > "$RUNNER_TEMP/roles"
adb shell settings get secure assistant
adb shell input keyevent KEYCODE_ASSIST
sleep 2
adb shell dumpsys activity activities | grep -m1 'mResumedActivity\|topResumedActivity' || true
adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.HOME
sleep 2
adb logcat -d -s Genie:I AndroidRuntime:E | tail -24
adb shell cat /proc/net/unix |grep genie.qa.v1 || true
python3 android/lab/proof.py
