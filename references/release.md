# Release process

1. Make sure `main` is green: `pnpm install --frozen-lockfile && pnpm lint && pnpm test && pnpm build`.
2. Bump the version in every `packages/*/package.json` (`packages/web/package.json` decides the release tag; `packages/cli/package.json` feeds `keel --version`) and the changelog or README roadmap if needed.
3. Check the CI "build is reproducible" step passes: it builds the web app twice and compares SHA-256.
4. Push to `main`. No tag push is needed (cloud sessions cannot push tags or create releases): `.github/workflows/release.yml` runs on every push to `main`, on `v*` tags and by hand, and publishes only when release `v<version>` has no `keel.html` yet; otherwise it skips.
5. When it publishes, it creates the tag `v<version>` itself, installs with a frozen lockfile, tests, builds, copies `packages/web/dist/index.html` to `keel.html`, takes `packages/cli/dist/keel.js`, writes `SHA256SUMS` for both, and creates the GitHub release with the three files.
6. Verify: download the files, `sha256sum -c SHA256SUMS`, rebuild from the tag and compare `sha256sum packages/web/dist/index.html` with the published `keel.html`.

7. GitHub Pages: `.github/workflows/pages.yml` does not build anything. It downloads the latest release's `keel.html` and `SHA256SUMS`, verifies the checksum, and deploys that file. It runs when the release workflow completes successfully (a release created with `GITHUB_TOKEN` does not emit `release` events, so this `workflow_run` trigger is the one that matters), on `release: published`, on pushes to `main` (redeploying the latest release) and by hand.

Notes

- Releases publish automatically on a version bump. If you want a manual approval first, create a `release` environment in the repo settings with required reviewers and add `environment: release` to the release job; none is configured today.
- Every action in `.github/workflows` is pinned to a full commit SHA with a version comment. To update one, resolve the new tag (`git ls-remote --tags https://github.com/<owner>/<repo>`; use the peeled `^{}` commit for annotated tags) and change both the SHA and the comment.

- The web build inlines everything and injects a CSP with script and style hashes (`packages/web/scripts/postbuild.mjs`). Any change to the page changes the hash; that is expected.
- Do not claim bit-for-bit reproducibility across machines: CI guarantees two builds in the same environment match.
