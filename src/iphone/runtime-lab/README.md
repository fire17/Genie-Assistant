# Browser Linux compatibility probe

The optional [probe](../../../scripts/test-iphone-runtime.cjs) starts an ARM64 Alpine guest in a dedicated browser worker. It checks that loopback is the only interface. An optional read-only mount presents the unmodified executable to the guest. The [Codex app server](https://developers.openai.com/codex/app-server/) check verifies signed-out state, lists offline model and effort choices, and reads a synthetic binary attachment from a selected guest path. The probe never authenticates, opens a model session, reads chats, mounts user files or connects a proxy. It serves verified static assets over a temporary loopback listener and stops the worker on completion. The installed PWA has a separate [on-device preview](../CODEX.md). It downloads files only after the user chooses a connection.

## Browser support

[Safari 27 added JavaScript Promise Integration](https://webkit.org/blog/18325/webkit-features-for-safari-27-0/). Check the actual engine and a dedicated worker before fetching the kernel. The following commands require only Node, Playwright Core and the target browser.

```sh
node scripts/test-iphone-runtime.cjs --check
GENIE_TEST_WEBKIT=1 node scripts/test-iphone-runtime.cjs --check
```

The manual [WebKit workflow](../../../.github/workflows/ios-runtime-lab.yml) checks worker suspension in desktop WebKit, boots Linux if supported and then tests Codex. The job has read-only access and keeps no artifacts. A JSPI skip is explicitly marked in the summary.

## Reproduce locally

Start from the repository root with Node, Playwright Core and Chrome installed. Use a temporary directory with enough free space for one provider. Only download public release files from the listed publishers. The test verifies the SHA-256 of each required input before serving it. Version pins describe this test only.

1. Unpack [unkernel 0.3.0-261202-b033dc7](https://registry.npmjs.org/unkernel/-/unkernel-0.3.0-261202-b033dc7.tgz) into the temporary directory. The archive SHA-256 is `8d080d9446794c444e5a86704781d23e7ce33638c795d2293338a728977a91c3`.
2. Place the matching [Alpine image](https://github.com/pithings/unkernel/releases/download/v0.3.0-261202-b033dc7/alpine.erofs) alongside the unpacked `package` directory.
3. For Codex, verify the compressed [Linux ARM64 musl app-server](https://github.com/openai/codex/releases/download/rust-v0.179.0/codex-app-server-aarch64-unknown-linux-musl.zst) against [the release](https://github.com/openai/codex/releases/tag/rust-v0.179.0), then decompress it to `codex-app-server`.
4. For Antigravity, use the ARM64 musl Linux build of [the official CLI](https://antigravity.google/docs/cli/) at version 1.6.1. Verify the archive against Google's release manifest before extracting `antigravity`.

With `LAB` pointing to the temporary directory, run the desired checks separately.

```sh
node scripts/test-iphone-runtime.cjs "$LAB/package/dist" "$LAB/alpine.erofs"
node scripts/test-iphone-runtime.cjs "$LAB/package/dist" "$LAB/alpine.erofs" codex "$LAB/codex-app-server"
node scripts/test-iphone-runtime.cjs "$LAB/package/dist" "$LAB/alpine.erofs" antigravity "$LAB/antigravity"
```

Set `GENIE_TEST_WEBKIT=1` for an installed Playwright WebKit build. Exit 77 indicates missing JavaScript Promise Integration (JSPI). Other failures return 1. Delete the temporary downloads after testing.

## Observed compatibility

| Engine | Guest memory | Result |
| --- | ---: | --- |
| Chromium 159 | 160 MiB | Alpine shell active with only loopback |
| Chromium 159 | 160 MiB | Codex 0.179.0 initialized, confirmed signed-out state, listed 12 offline entries with effort choices and read the fixture |
| Chromium 159 | 640 MiB | Antigravity ACP exited with signal 4 before replying |
| [WebKit 27.2](https://github.com/fire17/Genie-Assistant/actions/runs/50875904899) on Linux | 160 MiB | Worker resumed, ARM64 Alpine booted, signed-out Codex listed 12 offline entries with effort choices and read the binary fixture |
| Playwright WebKit 26.0 | None | JSPI unavailable, skipped before fetching the kernel |

The previous copy into guest temporary storage used 512 MiB of guest RAM for Codex. The new mount reads slices of a browser Blob as requested. Guest allocations exclude the browser, its storage and the 225 MiB executable. Offline model entries establish the protocol shape only. Account availability still needs a signed-in test.

These are desktop engine checks. A real iPhone still needs verification of memory pressure, foreground execution and resumption. [Browser networking for unkernel](https://github.com/pithings/unkernel#add-a-network) requires an explicit transport for guest TCP connections. This lab has none. The separate preview uses a restricted network adapter and an ephemeral guest session. A signed-in test on the target iPhone remains pending.
