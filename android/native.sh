#!/usr/bin/env bash
# Pin the Kotlin compiler and native Android transport without requiring a Gradle daemon.
set -euo pipefail
fetch() {
 local hash=$1 file=build/$2 path=$3
 local root
 if ! test -f "$file"; then
   for root in https://repo.maven.apache.org/maven2 https://maven-central.storage-download.googleapis.com/maven2 https://repo1.maven.org/maven2; do
     if curl -fsSL --retry 1 --connect-timeout 6 --max-time 75 -o "$file.part" "$root/$path" &&
        printf '%s  %s\n' "$hash" "$file.part" | shasum -a 256 -c - >/dev/null; then
       mv "$file.part" "$file"
       break
     fi
   done
 fi
 printf '%s  %s\n' "$hash" "$file" | shasum -a 256 -c -
}
mkdir -p build/native build/tooling
pids=()
while read -r hash file path; do
 fetch "$hash" "$file" "$path" &
 pids+=("$!")
done < android/native.lock
for pid in "${pids[@]}"; do wait "$pid"; done
for name in iroh-android jna webrtc; do
 unzip -p "build/native/$name.aar" classes.jar >"build/native/$name.jar"
done
classes=$1
platform="$ANDROID_HOME/platforms/android-35/android.jar"
classpath=$(printf '%s:' build/native/*.jar)
java -cp 'build/tooling/*:build/native/*' org.jetbrains.kotlin.cli.jvm.K2JVMCompiler \
 -no-reflect -no-stdlib -jvm-target 1.8 -classpath "$classpath$platform" \
 -d "$classes" android/app/*.kt android/app/PhoneLink.java android/app/DebugStory.java android/app/StoryClock.java android/app/DeviceDev.java android/app/DeviceDevPage.java android/app/DevLabTalk.java
javac --release 8 -encoding UTF-8 -cp "$platform:build/lib/*:build/native/*:$classes" -d "$classes" android/app/*.java
