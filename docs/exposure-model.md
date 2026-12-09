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
| 5 | `XPUB_SHARED` | any | user declared the xpub/descriptor shared | exposed | declared |
| 6 | `NONSTANDARD` | `p2a`, `op_return`, unknown | always | unknown | none |
| 7 | `UNCHECKED` | any | spend history unavailable (offline import) | unknown | none |
| 8 | `HIDDEN` | any | otherwise | hidden | onchain |

### Decisions

**Taproot is always exposed.** The output program of a P2TR output is the tweaked key `Q = P + t·G`. Whoever can solve the discrete log of `Q` gets a valid key-path signing key, whatever the internal key `P` is. That includes the NUMS "unspendable" internal keys used by script-path-only wallets. This resolves the plan's open question: Keel never recommends P2TR as a destination for moving exposed coins, and the note `TR_SCRIPT_PATH` explains why.

**Destination advice.** Until a post-quantum output type such as BIP-360 (P2MR) is activated, Keel suggests a fresh, never-used P2WPKH (`bc1q…`) address.

**P2SH from an address alone.** A `3…` address could be P2SH-P2WPKH or a P2SH multisig. When Keel derives the script itself (ypub, `sh(wpkh())`, `sh(wsh())`) it knows the inner type; for a bare address it reports `SCRIPT_REVEALED`, which is correct for both.

**Multisig cosigner reuse is out of scope for v1.** A cosigner key revealed in one multisig is also exposed in another that reuses it. Detecting that needs the cosigner's other scripts, which Keel cannot see.

**Same key, different address types.** A key spent from as P2PKH is also exposed in its P2WPKH form. Keel only scans the script types the input describes.

## Evidence

For `REUSE_SPENT` and `SCRIPT_REVEALED`, Keel searches the script's history (newest first, up to about 100 transactions) for an input that spends from it. It reports that txid as the evidence. If none is found in that window, the note `EVIDENCE_NOT_FOUND` is added; the classification still holds, because the backend's spent counter is authoritative.

## How a wallet is scanned

1. Parse the input (secrets are refused first).
2. For a plain `xpub`/`tpub`, probe the first 3 receive addresses of BIP44/49/84/86 to find the types in use (or use `--type`).
3. Walk each chain (receive and change, or every multipath branch) until `gap` consecutive unused scripts.
4. For each used script, fetch UTXOs (skipped when funded = spent) and evidence.
5. Classify each UTXO and total them by rule.

## Changing the rules

Open a PR that edits `rules/v1.json`, adds a test case in `packages/exposure/test/scan.test.ts`, and updates this document. A breaking change to semantics bumps the version (`rules/v2.json`).
