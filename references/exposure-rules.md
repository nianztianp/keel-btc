# Exposure rules (pointer)

The authoritative sources are:

- `rules/v1.json`: the rules, in evaluation order. First match wins.
- `docs/exposure-model.md`: definitions, decisions, notes, evidence, aggregation, limits.
- `packages/exposure/src/classify.ts`: the interpreter of `when` conditions: `always`, `spentBefore`, `declared`, `siblingRevealed`, `historyUnavailable`, `otherwise`.

## Adding or changing a rule

1. Edit `rules/v1.json` (id, status, confidence, when, scriptTypes, why). Position matters.
2. If it needs a new `when`, extend `Rule['when']` and `classify()`; add the new id to `RuleId` in `types.ts`.
3. Add locale keys `rule.<ID>.title` and `rule.<ID>.body` in en, ja, zh-TW. Run `pnpm lint`.
4. Add tests in `packages/exposure/test/scan.test.ts` (rule table plus a fixture scan).
5. Update `docs/exposure-model.md` and the table in `README.md`.
6. A change in meaning of an existing rule is a version bump: `rules/v2.json`.

## Sibling check summary

For used scripts of kind p2pkh, p2wpkh, p2sh-p2wpkh that hold coins and have no own spend: look up the other two hashed forms of the same hash160, plus the compressed P2PK script when the public key was derived locally. Any spend (hashed forms) or any receive (P2PK) means `KEY_SPENT_ELSEWHERE`. Without the public key the result carries `SIBLING_CHECK_LIMITED`.
