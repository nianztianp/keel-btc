# Architecture

## Data flow

```
text input ──► parseInput ──► ParsedInput ──► scan(input, {backend}) ──► Report ──► CLI / web / CSV / JSON
                 │ detectSecret first (refuse, never echo)
                 └ items | xpub | descriptors | listunspent
```

- `parse.ts` decides what the user pasted. Secrets are detected first (`secrets.ts`); a `secret` result must make the caller discard the text.
- `descriptor.ts` parses output descriptors (pk, pkh, wpkh, tr(KEY), multi, sortedmulti, sh, wsh, addr, raw), validates them (key origins, multipath, multisig limits, compressed keys in SegWit) and derives scripts. `deriveScript` also returns the public key of single-key scripts.
- `xpub.ts` decodes SLIP-132 keys; `scan.ts` turns a plain xpub into descriptors (auto-detecting the script type by probing).
- `scan.ts` walks chains with a gap limit, then for each used script fetches UTXOs, checks the sibling forms of the key (`siblings.ts`), looks for evidence, and classifies. It stops at `maxScripts` and returns a partial report.
- `classify.ts` evaluates `rules/v1.json` in order; first match wins.
- `backend.ts` is the interface; `esplora.ts` (HTTP: timeout, retries, paging) and `offline.ts` (fixtures) implement it.
- `format.ts`: `formatBtc`, `reportToCsv`.

## Report shape

`Report` = network, backend label, rules version, `scriptsChecked`, `utxos` (each with status, ruleId, confidence, evidence, notes), `revealedEmpty`, `totals`, `warnings` (`code` or `code:detail`, rendered via `warning.<code>`), `partial`.

An aggregated row (`aggregated: true`, txid `''`, vout `-1`) stands for all coins of a script the backend refused to list.

## Packages

- `loan`: `computeLoan`, `topUpAt`, `validateLoan`, `PRESETS` (JSON files with i18n notes and sources).
- `cli`: `main(argv, io)` is pure over an `Io` object so tests can drive it; `i18n.ts` loads the locale JSON.
- `web`: Preact; reads the same locale JSON; `postbuild.mjs` computes CSP hashes and `SHA256SUMS`.

## Testing

Vitest at the root (`vitest.config.ts`). Fixture backend for scans, fake `fetch` for Esplora, no network.
