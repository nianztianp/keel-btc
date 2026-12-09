# Keel (龍骨 / 竜骨)

Privacy-first tools for Bitcoin holders: a **quantum exposure checker** (which coins already have a visible public key, and why) and a **BTC-backed loan calculator** (margin-call and liquidation prices). Static web app, CLI and two pure libraries. No server, no analytics, no secrets.

Details live in `references/`; read the one you need instead of everything.

## Layout

| Path | What |
|---|---|
| `packages/exposure` | parse input, refuse secrets, derive scripts, classify against rules. Backend-agnostic |
| `packages/loan` | pure loan math and reviewed presets (`presets/*.json`, with sources) |
| `packages/cli` | `keel scan | loan | rules`, bundled by esbuild to `dist/keel.js` |
| `packages/web` | Preact single-file app (Vite), CSP injected in `scripts/postbuild.mjs` |
| `rules/v1.json` | the exposure rules, as data |
| `locales/` | `en.json`, `ja.json`, `zh-TW.json`, `glossary.md` |
| `docs/` | exposure model, loan math, threat model, FAQ |
| `references/` | architecture, exposure rules, release process |

## Commands

```sh
pnpm install
pnpm test          # vitest, no network, fixtures only
pnpm lint          # typecheck all packages + locale key check
pnpm build         # web -> packages/web/dist/index.html, cli -> packages/cli/dist/keel.js
pnpm dev           # web with hot reload
pnpm keel scan <address|xpub|descriptor> --backend <esplora url>
```

CLI exit codes: 0 nothing exposed, 1 error, 2 bad input, 3 secret refused, 4 exposed coins found.

## Conventions

- **Rules are data.** Exposure semantics live in `rules/v1.json`; the engine in `classify.ts` only interprets `when` conditions. A rule change needs a test in `packages/exposure/test`, a note in `docs/exposure-model.md`, and the locale strings `rule.<ID>.title/.body`.
- **All user-facing strings live in `locales/`** (en, ja, zh-TW, same keys and `{placeholders}`; `scripts/check-locales.mjs` enforces it). Never hard-code text in a UI or the CLI. Use the terms in `locales/glossary.md`.
- **No network in the core.** `@keel-btc/exposure` reaches the chain only through the `Backend` interface. Tests use `createFixtureBackend` or a fake `fetch`; they never touch the network.
- **No new runtime dependencies.** Bitcoin primitives come from `@scure/*` and `@noble/*`.
- **Secrets are refused, never echoed.** `detectSecret` is deliberately paranoid. Never display ignored or unrecognised tokens (show a count only); they may be fragments of a secret.
- **Tone: inform, never alarm.** "Exposed" is not "stolen". No red for exposed, no countdowns, no "act now". Say that no quantum computer can break Bitcoin today.
- **Privacy defaults.** Keel never picks a public server for the user; own node first, then Tor, clearnet only with an explicit choice.
- **Be honest in docs.** README and docs describe only what exists. Limits (Taproot script trees, miniscript, cosigner reuse, partial results) are documented.
- Numbers: satoshis are integers; format BTC with `formatBtc`; percentages in the CLI are `50` or `50%`.

## Working notes

- Tests first for classification changes; run `pnpm test` before and after.
- Do not commit unless asked. Keep PRs small.
- Presets must cite sources and mark estimated fields in `estimates`.
- Delegating to a cheaper model is not needed for routine edits here; the repo is small.

See `references/architecture.md`, `references/exposure-rules.md`, `references/release.md`.
