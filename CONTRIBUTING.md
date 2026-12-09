# Contributing

Thanks for helping. Keel is small on purpose; please keep it that way.

## Ground rules

- **No new runtime dependencies** without discussion. Bitcoin primitives come from `@scure/*` and `@noble/*` only.
- **No network access in the core.** `@keel-btc/exposure` talks to chains only through the `Backend` interface.
- **Rules are data.** A change to `rules/v1.json` needs a test case in `packages/exposure/test/scan.test.ts` and a note in `docs/exposure-model.md`.
- **Every user-facing string goes in `locales/`.** Add the English text, then the zh-TW and ja text (or open the PR with English and ask for a translation). `pnpm lint` checks that keys and `{placeholders}` match. Use the terms in [locales/glossary.md](locales/glossary.md).
- **Tone.** Inform, never alarm. No red for "exposed", no countdowns, no "act now".

## Development

```sh
pnpm install
pnpm test        # vitest, no network
pnpm lint        # typecheck + locale check
pnpm dev         # web app
pnpm build
```

New languages (Simplified Chinese, Spanish, Korean…) are very welcome: copy `locales/en.json`, translate it, and add the language in `packages/web/src/i18n.ts`.

## Code of conduct

Be kind, assume good faith, and keep discussion about the work. Maintainers may remove comments or contributors that make the project unwelcoming.
