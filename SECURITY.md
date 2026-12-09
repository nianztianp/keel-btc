# Security policy

Keel handles wallet metadata (addresses, xpubs, descriptors). A bug that leaks that data, or that accepts a secret, is a security bug.

## Reporting

Please **do not open a public issue**. Use GitHub's private vulnerability reporting on this repository: Security → Report a vulnerability. We aim to acknowledge within 72 hours.

In scope:

- any way Keel sends data anywhere other than the backend the user chose
- any way a seed phrase, private key or xprv is accepted, stored or transmitted
- wrong derivation or classification that would tell a user exposed coins are safe
- CSP bypass or script injection in the web build
- supply-chain issues in the release build

## Verifying a release

Each release publishes `keel.html`, `keel.js` (the CLI bundle) and `SHA256SUMS`, built by GitHub Actions from the tagged commit. Rebuild from the tagged commit with `pnpm install --frozen-lockfile && pnpm build`, then compare the hash with `sha256sum packages/web/dist/index.html`. CI checks that two consecutive builds produce the same bytes; a different toolchain or OS may still differ, in which case please open an issue with both hashes.
