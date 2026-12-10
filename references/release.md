# Release process

1. Make sure `main` is green: `pnpm install --frozen-lockfile && pnpm lint && pnpm test && pnpm build`.
2. Bump the version in every `packages/*/package.json` (`packages/web/package.json` decides the release tag; `packages/cli/package.json` feeds `keel --version`) and the changelog or README roadmap if needed.
3. Check the CI "build is reproducible" step passes: it builds the web app twice and compares SHA-256.
4. Push to `main`. No tag push is needed (cloud sessions cannot push tags or create releases): `.github/workflows/release.yml` runs on every push to `main`, on `v*` tags and by hand, and publishes only when release `v<version>` has no `keel.html` yet; otherwise it skips.
5. When it publishes, it creates the tag `v<version>` itself, installs with a frozen lockfile, tests, builds, copies `packages/web/dist/index.html` to `keel.html`, takes `packages/cli/dist/keel.js`, writes `SHA256SUMS` for both, and creates the GitHub release with the three files.
6. Verify: download the files, `sha256sum -c SHA256SUMS`, rebuild from the tag and compare `sha256sum packages/web/dist/index.html` with the published `keel.html`.

Notes

- The web build inlines everything and injects a CSP with script and style hashes (`packages/web/scripts/postbuild.mjs`). Any change to the page changes the hash; that is expected.
- Do not claim bit-for-bit reproducibility across machines: CI guarantees two builds in the same environment match.
