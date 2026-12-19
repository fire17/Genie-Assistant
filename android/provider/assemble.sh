#!/usr/bin/env bash
# Separate signed Android package: no Activity, receiver, permissions or dex.
# Never execute vendor code in the signing job.
set -euo pipefail
abi=$1
case "$abi" in
 arm64-v8a) arch=aarch64;;
 x86_64) arch=x86_64;;
 *) exit 1;;
esac
name=codex-app-server-$arch-unknown-linux-musl
tag=$(jq -r '.tag_name' release.json)
[[ "$tag" =~ ^rust-v[0-9]+\.[0-9]+\.[0-9]+$ ]]
version=${tag#rust-v}
code=$(python3 -c 'import sys
a,b,c=map(int,sys.argv[1].split("."))
assert a < 2100 and b < 1000 and c < 1000
print(a*1000000+b*1000+c)' "$version")
[[ "$code" -gt 0 ]]
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export PATH="$ANDROID_HOME/build-tools/35.0.0:$PATH"
mkdir -p "$work/lib/$abi" "$work/assets"
for ext in zst sigstore; do
  digest=$(jq -re --arg asset "$name.$ext" '.assets[]|select(.name==$asset)|.digest' release.json)
  [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]
  curl --proto '=https' --proto-redir '=https' -fsSL --retry 3 --max-filesize 140000000 -o "$work/server.$ext" "https://github.com/openai/codex/releases/download/$tag/$name.$ext"
  echo "${digest#sha256:}  $work/server.$ext" | sha256sum -c -
done
curl --proto '=https' --proto-redir '=https' -fsSL --retry 3 -o "$work/cosign" https://github.com/sigstore/cosign/releases/download/v2.6.1/cosign-linux-amd64
echo "064954c5d8c7e3b28188eee5b1727b31c411550bc5fefd41aa672d3c761d103a  $work/cosign" | sha256sum -c -
chmod 755 "$work/cosign"
bin="$work/lib/$abi/libcodex_app_server.so"
zstd -q -d "$work/server.zst" -o "$bin"
"$work/cosign" verify-blob --new-bundle-format=false --bundle "$work/server.sigstore" \
  --certificate-identity "https://github.com/openai/codex/.github/workflows/rust-release.yml@refs/tags/$tag" \
  --certificate-oidc-issuer "https://token.actions.githubusercontent.com" "$bin"
chmod 755 "$bin"
for doc in LICENSE NOTICE; do
  curl -fsS --retry 3 -o "$work/assets/$doc" "https://raw.githubusercontent.com/openai/codex/$tag/$doc"
done
sha256sum "$bin" | cut -d' ' -f1 > "$work/assets/runtime.sha256"
cat > "$work/AndroidManifest.xml" <<MANIFEST
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="io.akeyo.genie.codex" android:versionCode="$code" android:versionName="$version">
 <uses-sdk android:minSdkVersion="29" android:targetSdkVersion="35"/>
 <application android:label="Genie runtime for Codex" android:hasCode="false" android:allowBackup="false" android:extractNativeLibs="true"/>
</manifest>
MANIFEST
aapt2 link -I "$ANDROID_HOME/platforms/android-35/android.jar" --manifest "$work/AndroidManifest.xml" -A "$work/assets" -o "$work/raw.apk"
(cd "$work" && zip -q -6 raw.apk "lib/$abi/libcodex_app_server.so")
zipalign -f 4 "$work/raw.apk" runtime.apk
unzip -p runtime.apk "lib/$abi/libcodex_app_server.so" | cmp - "$bin"
echo "$version" > runtime-version.txt
