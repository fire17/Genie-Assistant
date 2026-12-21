# Browser Linux compatibility probe

The optional [probe](../../../scripts/test-iphone-runtime.cjs) starts an ARM64 Alpine guest in a dedicated browser worker. It checks that loopback is the only interface and can run one unmodified provider executable to its initial protocol response. The probe never authenticates, opens a model session, reads chats, mounts user files or connects a proxy. It serves verified static assets over a temporary loopback listener and stops the worker on completion. The installed PWA does not download these assets.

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
| Chromium 159 | 512 MiB | Codex replied to `initialize` over stdio |
| Chromium 159 | 640 MiB | Antigravity ACP exited with signal 4 before replying |
| Playwright WebKit 26.0 | None | JSPI unavailable, skipped before fetching the kernel |

These are desktop engine checks. A real iPhone still needs verification of browser features and memory pressure. Provider sign-in, subscription verification, transport, replies and suspension remain separate checks. A successful local handshake does not establish network access or justify enabling the provider in the app.
