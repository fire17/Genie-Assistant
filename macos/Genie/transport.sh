#!/bin/bash
# Pinned official Swift source and matching macOS archive. Only used during a build.
set -euo pipefail
dst="${1:?temporary dependency directory}"
mkdir -p "$dst"
cd "$dst"
get() {
  if ! test -f "$1"; then
    curl --proto '=https' --proto-redir '=https' --retry 2 --max-time 120 -fsSL "$3" -o "$1.part"
    mv "$1.part" "$1"
  fi
  printf '%s  %s\n' "$2" "$1" | shasum -a 256 -c -
}
get IrohLib.swift 681abdbd903ad86848571dbfbbf5540733da541584edae6592e0cabef3c3b856 https://raw.githubusercontent.com/n0-computer/iroh-ffi/v1.1.0/IrohLib/Sources/IrohLib/IrohLib.swift
get iroh.zip ad46dadf09f9224157512992923562931ed60f252414230d50893a4d515c5776 https://github.com/n0-computer/iroh-ffi/releases/download/v1.1.0/IrohLib.xcframework.zip
unzip -oq iroh.zip 'Iroh.xcframework/macos-arm64/*'
swiftc -target arm64-apple-macos14.4 -O -emit-library -static -emit-module -module-name IrohLib -I Iroh.xcframework/macos-arm64/Headers IrohLib.swift -o libIrohLib.a
