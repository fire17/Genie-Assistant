#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
cc=${CC_WASM:-clang}
if [[ -n "${ANDROID_HOME:-}" ]]; then
  for tool in "$ANDROID_HOME"/ndk/*/toolchains/llvm/prebuilt/*/bin; do
    if [[ -x "$tool/wasm-ld" ]]; then cc="${CC_WASM:-$tool/clang}"; fi
  done
fi
"$cc" --target=wasm32 -std=c11 -O3 -ffp-contract=off -nostdlib -ffreestanding \
 -Wl,--no-entry,--strip-all,--allow-undefined,--export-memory,--export=start,--export=buffer,--export=frame,--export=meter,--export=compact,--export=dial,--export=glide,--export=genie_ease \
 genie.c -o genie.wasm
node -e "const fs=require('node:fs'),crypto=require('node:crypto');const hash=crypto.createHash('sha256');for(const f of ['genie.c','genie.h','style.def','genie.wasm'])hash.update(fs.readFileSync(f));fs.writeFileSync('genie.sha256',hash.digest('hex')+'\\n')"
