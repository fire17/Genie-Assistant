#!/usr/bin/env bash
set -euo pipefail
out=${1:?JNI directory}
for tool in "${ANDROID_NDK_HOME:-/nonexistent}"/toolchains/llvm/prebuilt/*/bin "$ANDROID_HOME"/ndk/*/toolchains/llvm/prebuilt/*/bin; do
  if [[ -x "$tool/clang" ]]; then tools=$tool; fi
done
: "${tools:?Install an Android NDK with LLVM}"
pids=()
for item in arm64-v8a:aarch64-linux-android armeabi-v7a:armv7a-linux-androideabi x86:i686-linux-android x86_64:x86_64-linux-android; do
  dir="$out/${item%:*}"
  mkdir -p "$dir"
  "$tools/${item#*:}29-clang" -std=c11 -Oz -fPIE -pie -Wl,-z,defs,-z,max-page-size=16384 -s \
    android/app/video/launcher.c -L"$dir" -lpython3.11 -o "$dir/libgenievideo.so" &
  pids+=("$!")
  "$tools/${item#*:}29-clang" -std=c11 -O3 -ffp-contract=off -shared -fPIC -fvisibility=hidden \
   -Wl,-z,defs,-z,max-page-size=16384,-soname,libgenie.so -Isrc/core src/core/genie.c android/core/jni.c -lm -o "$dir/libgenie.so" &
  pids+=("$!")
done
for pid in "${pids[@]}"; do wait "$pid"; done
