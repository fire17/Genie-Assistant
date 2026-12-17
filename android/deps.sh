#!/usr/bin/env bash
# Pin both the release and the bytes consumed by D8 and the independent compiler.
set -eu
mkdir -p build/lib
fetch_jar(){
 local path=$1 file=build/lib/$2 sha=$3
 if ! test -f "$file"; then
   curl --fail --silent --show-error --retry 3 -o "$file" "https://repo.maven.apache.org/maven2/com/squareup/$path.jar"
 fi
 printf '%s  %s\n' "$sha" "$file" | shasum -a 256 -c -
}
fetch_jar okhttp3/okhttp/3.14.9/okhttp-3.14.9 okhttp.jar 2570fab55515cbf881d7a4ceef49fc515490bc027057e666776a2832465aeca0
fetch_jar okio/okio/1.17.2/okio-1.17.2 okio.jar f80ce42d2ffac47ad4c47e1d6f980d604d247ceb1a886705cf4581ab0c9fe2b8
