#!/bin/bash
# JDK 21 on PATH. Use loopback by default. Internet testing is an explicit choice.
set -euo pipefail
cd "$(dirname "$0")/../../.."
case "${1:---local}" in --local|--internet|--browser) ;; *) exit 2;; esac
D=$(mktemp -d)
trap 'rm -rf "$D"' EXIT
bash macos/Genie/transport.sh "$D"
mkdir -p "$D/test"
(cd src/whatsapp && CGO_ENABLED=1 go build -mod=readonly -tags sqlite_omit_load_extension -ldflags '-s -w -linkmode=internal' -o "$D/test/GenieEngine" ./cmd/genie-mac)
files=()
for f in macos/Genie/*.swift;do [[ $f == */App.swift ]] || files+=("$f");done
driver=Remote
if [[ "${1:-}" = --browser ]]; then driver=Browser; fi
swiftc -DTEST_NETWORK -target arm64-apple-macos14.4 -I "$D" -I "$D/Iroh.xcframework/macos-arm64/Headers" -L "$D" -lIrohLib "$D/Iroh.xcframework/macos-arm64/libiroh_ffi.a" -framework SystemConfiguration -framework CoreWLAN -framework Network "${files[@]}" "macos/Genie/tests/$driver.swift" -o "$D/test/Driver"
if [[ "$driver" = Browser ]]; then
  mkdir "$D/home"
  HOME="$D/home" TMPDIR="$D/home" "$D/test/Driver"
else
  python3 -B macos/Genie/tests/remote.py "$D/test/Driver" "${1:---local}"
fi
