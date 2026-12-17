#!/usr/bin/env bash
set -euo pipefail
out=${1:?JNI directory}
mkdir -p "$out"
out=$(cd "$out" && pwd)
for tool in "${ANDROID_NDK_HOME:-/nonexistent}"/toolchains/llvm/prebuilt/*/bin "$ANDROID_HOME"/ndk/*/toolchains/llvm/prebuilt/*/bin; do
  if [[ -x "$tool/clang" ]]; then tools=$tool; fi
done
: "${tools:?Install an Android NDK with LLVM}"
cd src/whatsapp
for item in arm64-v8a:arm64:aarch64-linux-android armeabi-v7a:arm:armv7a-linux-androideabi x86:386:i686-linux-android x86_64:amd64:x86_64-linux-android; do
  abi=${item%%:*}
  if [[ -n "${2:-}" && "$abi" != "$2" ]]; then continue; fi
  mkdir -p "$out/$abi"
  arch=${item#*:}
  GOOS=android GOARCH=${arch%:*} GOARM=7 CGO_ENABLED=1 CC="$tools/${item##*:}29-clang" \
    go build -mod=readonly -buildmode=c-shared -trimpath -tags sqlite_omit_load_extension \
    -ldflags '-s -w -extldflags=-Wl,-z,max-page-size=16384' \
    -o "$out/$abi/libgeniewa.so" ./cmd/android
  rm -f "$out/$abi/libgeniewa.h"
done
