# Exposure model (rules v1)

Bitcoin's signatures (ECDSA and Schnorr over secp256k1) are safe against classical computers. A large fault-tolerant quantum computer running Shor's algorithm could derive a private key from a **public key**. Most output types only publish a **hash** of the public key until the coins are spent, so they are safe until then. Keel finds coins whose public key is already visible.

## Definitions

- **Exposed at rest**: the public key (or every key in the script) that can spend the UTXO is already public, whether on-chain or off-chain. An attacker would not need to race a pending transaction.
- **Short-range exposure**: while a spend sits in the mempool, its public key is visible until it confirms. Every spend has this. Keel reports it as a note (`UNCONFIRMED_REVEAL`), not as a separate status.

## Rules

Rules are evaluated in order; the first match wins (`packages/exposure/src/classify.ts`).

| # | ID | Applies to | Condition | Status | Confidence |
|---|---|---|---|---|---|
| 1 | `P2PK` | `p2pk`, `p2ms` (bare multisig) | always | exposed | onchain |
| 2 | `P2TR_KEYPATH` | `p2tr` | always | exposed | onchain |
| 3 | `REUSE_SPENT` | `p2pkh`, `p2wpkh`, `p2sh-p2wpkh` | any confirmed or unconfirmed spend from the same script | exposed | onchain |
| 4 | `SCRIPT_REVEALED` | `p2sh`, `p2wsh`, `p2sh-p2wsh` | any spend from the same script | exposed | onchain |
| 5 | `KEY_SPENT_ELSEWHERE` | `p2pkh`, `p2wpkh`, `p2sh-p2wpkh` | the same key was spent from in another script form, or paid to as a bare P2PK output (`when: siblingRevealed`) | exposed | onchain |
| 6 | `XPUB_SHARED` | any | user declared the xpub/descriptor shared | exposed | declared |
| 7 | `NONSTANDARD` | `p2a`, `op_return`, unknown | always | unknown | none |
| 8 | `UNCHECKED` | any | spend history unavailable (offline import) | unknown | none |
| 9 | `HIDDEN` | any | otherwise | hidden | onchain |

### Decisions

**Taproot is always exposed.** The output program of a P2TR output is the tweaked key `Q = P + t·G`. Whoever can solve the discrete log of `Q` gets a valid key-path signing key, whatever the internal key `P` is. That includes the NUMS "unspendable" internal keys used by script-path-only wallets. This resolves the plan's open question: Keel never recommends P2TR as a destination for moving exposed coins, and the note `TR_SCRIPT_PATH` explains why.

**Destination advice.** Until a post-quantum output type such as BIP-360 (P2MR) is activated, Keel suggests a fresh, never-used P2WPKH (`bc1q…`) address.

**P2SH from an address alone.** A `3…` address could be P2SH-P2WPKH or a P2SH multisig. When Keel derives the script itself (ypub, `sh(wpkh())`, `sh(wsh())`) it knows the inner type; for a bare address it reports `SCRIPT_REVEALED`, which is correct for both.

**Taproot script trees are out of scope.** `tr(KEY,{…})` descriptors are rejected; use `tr(KEY)` or an address list. Taproot is exposed regardless.

**Multisig cosigner reuse is out of scope for v1.** A cosigner key revealed in one multisig is also exposed in another that reuses it. Detecting that needs the cosigner's other scripts, which Keel cannot see.

**Same key, different address types (sibling scripts).** One key can be used in several forms: P2PKH, P2WPKH, P2SH-P2WPKH, and (long ago) a bare compressed P2PK output. Spending from any of them publishes the key, so coins in the others are exposed. For every *used* script of kind `p2pkh`, `p2wpkh` or `p2sh-p2wpkh` that holds coins and has no spend of its own, Keel derives the other two hashed forms from the same hash160 and queries their history. If either has any spend, the coin is `KEY_SPENT_ELSEWHERE`. When Keel derived the public key itself (xpub, ypub/zpub, descriptor) it also checks the compressed P2PK script `<33-byte key> OP_CHECKSIG`: if it ever received anything (`txCount > 0`) the key is public. That is 2 or 3 extra lookups per address with coins; they are counted in `scriptsChecked`. A rule hit only applies after `REUSE_SPENT` and `SCRIPT_REVEALED`, so an address that was itself spent from keeps its own reason.

From a plain address Keel cannot know the public key, so it cannot build the P2PK script. A `HIDDEN` result of kind `p2pkh`, `p2wpkh` or `p2sh-p2wpkh` then carries the note `SIBLING_CHECK_LIMITED`. A P2SH-P2WPKH script does not reveal its key hash, so for a `3…` address (read as plain `p2sh`) no sibling check is possible at all.

## Evidence

For `REUSE_SPENT` and `SCRIPT_REVEALED`, Keel searches the script's history (newest first, up to about 100 transactions) for an input that spends from it and reports it as evidence: a transaction that revealed the key (the backend does not say it was the first). For `KEY_SPENT_ELSEWHERE` the evidence is looked up on the sibling script that revealed the key. If nothing is found in that window, the note `EVIDENCE_NOT_FOUND` is added; the classification still holds, because the backend's spent counter is authoritative. If the evidence lookup itself fails (rate limit, timeout), no `EVIDENCE_NOT_FOUND` note is added; the report gets the warning `evidence-lookup-failed:<n>` and is marked partial. A cancelled scan stops instead.

## Notes

| Note | Meaning |
|---|---|
| `UNCONFIRMED_REVEAL` | the key was revealed only by an unconfirmed spend |
| `TR_SCRIPT_PATH` | Taproot is exposed even for script-path-only wallets |
| `ALSO_DECLARED` | the user also declared the xpub shared |
| `EVIDENCE_NOT_FOUND` | no revealing transaction in the history window |
| `UTXO_UNCONFIRMED` | the coin itself is unconfirmed |
| `AGGREGATED` | the row stands for every coin of an address the backend refused to list (see below) |
| `SIBLING_CHECK_LIMITED` | the bare-pubkey (P2PK) form of the key could not be checked |

## Addresses with too many UTXOs

When a backend refuses to list the UTXOs of a script (`BackendError` `too-many-utxos`), Keel reads the script's totals (`funded_txo_sum - spent_txo_sum`, confirmed plus mempool) and emits **one** row with `aggregated: true`, `txid: ''`, `vout: -1`, value = the balance, classified like any other coin of that script and carrying the note `AGGREGATED`. The warning `too-many-utxos:<address>` is kept and `Report.partial` is `true`. In CSV the txid and vout cells of such a row are empty. If the backend gives no totals, no row can be made: the warning and `partial` still tell you the scan is incomplete.

## Limits and partial results

`Report.partial` is `true` when an aggregated row was used, a server refusal dropped a script, an evidence lookup failed, or the script cap (`maxScripts`, default 5000) stopped the scan. In the last case the scan returns what it found and adds the warning `script-limit:<n>`; it no longer throws.

## How a wallet is scanned

1. Parse the input (secrets are refused first).
2. For a plain `xpub`/`tpub`, probe receive addresses 0-4 and change addresses 0-1 of BIP44/49/84/86 to find the types in use (or use `--type`). If none shows activity Keel does not guess: the scan fails with `ScanError` code `xpub-type-unknown` (CLI exit code 2) and asks the user to choose the type, so an empty probe is never reported as "nothing exposed".
3. Walk each chain (receive and change, or every multipath branch) until `gap` consecutive unused scripts.
4. For each used script, fetch UTXOs (skipped when funded = spent), check the sibling forms of its key, and look for evidence.
5. Classify each UTXO and total them by rule.

## Changing the rules

Open a PR that edits `rules/v1.json`, adds a test case in `packages/exposure/test/scan.test.ts`, and updates this document. A breaking change to semantics bumps the version (`rules/v2.json`).

## Descriptor limits

Multisig descriptors are accepted with up to 15 keys inside `sh()` and 16 otherwise (17 to 20 keys are valid on chain but the script builder Keel uses cannot produce them). `tr()` accepts only compressed or x-only keys. Keys that are not valid curve points are rejected when the descriptor is read. These are reported as friendly parse errors (`too-many-keys`, `uncompressed-key`, `descriptor`) that never quote the input.
