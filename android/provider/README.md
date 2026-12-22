# Choosing the Android Codex package

The standard build stays small. It fetches the signed ARM64 companion on demand. Android keeps that package installed across Genie host updates.

For an explicit preloaded ARM64 build, use the **signed** companion produced from the verified release. The optional staging tool runs on the build machine with Python 3, a JDK and Android SDK Build Tools 35. It reads the pinned Genie signer from `UpdateFeed.java`, checks the package, SDK, version, ABI and server digest, and never runs the executable. From the repository root, verify without extracting with

```sh
export PATH="$ANDROID_HOME/build-tools/35.0.0:$PATH"
python3 android/provider/stage.py "$SIGNED_CODEX_APK"
```

To preload only the ARM64 build, pass a local path to the signed companion. The universal build stays lightweight.

```sh
GENIE_PRELOAD_CODEX_APK="$SIGNED_CODEX_APK" bash android/build.sh
```

The staging directory must be new. The output contains only the original ARM64 server, both upstream notices, the digest and the numeric version marker. Keep the regular host signing and verification steps. This choice applies to that host build. A subsequent lightweight host can use a previously installed companion or fetch one on demand. Never include account state or sign-in credentials in either package.
