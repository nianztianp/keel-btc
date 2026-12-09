# Keel 龍骨 / 竜骨

**Calm, private tools for Bitcoin holders in a falling market.** English · 繁體中文 · 日本語

Keel has two tools:

1. **Quantum exposure checker.** Scan a whole wallet (xpub, zpub, output descriptor, address list, Bitcoin Core export) and see which coins already have a **visible public key**, why, and what you can do about it. Derivation happens on your device, and lookups go to **your own node** or over Tor.
2. **Loan margin-call calculator.** Enter a BTC-backed loan's terms and see the price that triggers a margin call, the price that triggers liquidation, and how much it takes to get back to safety.

> No quantum computer can break Bitcoin's keys today. Exposure is not theft. It means a public key is already visible, so those coins would be first in line if large quantum computers ever arrive. Keel helps you know which coins those are, without hurry and without leaking your wallet.

<!-- screenshot: docs/img/exposure.png -->

## Why another checker?

Single-address checkers already exist. Keel covers the step after "am I exposed?":

| | Single-address checkers | Keel |
|---|---|---|
| Whole wallet (xpub / descriptor, receive + change, gap limit) | rarely | ✓ derived locally |
| Privacy | you paste your xpub into their server | no server; your node, Tor, or offline |
| Exposure beyond address format (reuse after spend, spent multisig, Taproot, shared xpub) | format only | ✓ per-coin reason **and** the txid that revealed the key |
| Seed / private-key paste protection | – | refused and cleared (EN, JA, ZH, KO, ES wordlists) |
| What to do next | a score | plain-language next steps; migration planner in v0.2 |
| Languages | English | English, 繁體中文, 日本語 |

## Use it

**Web app.** Download `keel.html` from the [latest release](../../releases), check its SHA-256 against `SHA256SUMS`, and open it. It is one self-contained file with a strict Content-Security-Policy, and it works offline.

**From source:**

```sh
pnpm install
pnpm build            # packages/web/dist/index.html and packages/cli/dist/keel.js
pnpm test
pnpm dev              # web app with hot reload
```

**CLI:**

```sh
# your own node (best): Umbrel / Start9 / any Esplora or mempool backend
keel scan zpub6r... --backend http://umbrel.local:3006/api
export KEEL_ESPLORA=http://umbrel.local:3006/api
keel scan "wpkh([d34db33f/84h/0h/0h]xpub.../<0;1>/*)#checksum"

# over Tor
torsocks keel scan bc1q... --onion

# Bitcoin Core, fully offline (classifies by type; cannot see spend history)
bitcoin-cli listunspent | keel scan - --json

# loans
keel loan --collateral 1.5 --loan 40000 --price 42000 --target 50 --call 70 --liquidation 80 --apr 12
keel loan --preset trump-media-blockchain-com --lang ja
```

Keel never picks a public server for you. Without `--backend`, `KEEL_ESPLORA`, `--onion` or `--public`, it stops and asks.

## What counts as exposed

A coin is **exposed at rest** when the public key that controls it is already visible. The rules live in [`rules/v1.json`](rules/v1.json) and are reviewed like code. Details are in [docs/exposure-model.md](docs/exposure-model.md).

| Rule | Output type | Exposed when |
|---|---|---|
| `P2PK` | pay-to-pubkey, bare multisig | always |
| `P2TR_KEYPATH` | Taproot `bc1p…` | always (even for script-path-only wallets) |
| `REUSE_SPENT` | P2PKH, P2WPKH, P2SH-P2WPKH | anything was ever spent from the address |
| `SCRIPT_REVEALED` | P2SH, P2WSH (multisig) | anything was ever spent from the script |
| `XPUB_SHARED` | any | you say the xpub was given to a service |
| `HIDDEN` | hashed types never spent from | not exposed |

## Packages

| Package | What |
|---|---|
| [`@keel-btc/exposure`](packages/exposure) | parse, derive, classify, report. Backend-agnostic (`Backend` interface); ships Esplora and fixture backends |
| [`@keel-btc/loan`](packages/loan) | pure loan math and reviewed presets with sources |
| [`@keel-btc/cli`](packages/cli) | `keel scan` / `keel loan` / `keel rules` |
| [`@keel-btc/web`](packages/web) | static Preact app, single-file build |

Bitcoin primitives come from the audited [`@scure`](https://github.com/paulmillr/scure-btc-signer) and [`@noble`](https://github.com/paulmillr/noble-hashes) libraries. Derivation is tested against the BIP-44/49/84/86 test vectors.

## Privacy and security

- **No secrets, ever.** Seed phrases (English, Japanese, Chinese, Korean, Spanish), WIF keys, xprv/zprv and bare hex keys are refused and cleared before anything else happens.
- **No backend.** The web app is static. The only network requests are the lookups to the backend you choose. There are no analytics, no cookies and no remote fonts. Your language and backend choice are kept in `localStorage`; your input is not.
- **Explicit backend choice.** Own node first, then Tor, then clearnet only after a warning (and a checkbox for wallet-level scans).
- **Strict CSP.** The built page allows only its own hashed inline script and style, and network access only for lookups.

See [docs/threat-model.md](docs/threat-model.md) and [SECURITY.md](SECURITY.md).

## Roadmap

- **v0.1** (this release): exposure library, loan calculator, CLI and web app.
- **v0.2**: migration planner. Batch exposed UTXOs, suggest a fresh hashed destination, estimate fees, warn about the privacy cost of consolidation, export a checklist.
- **v0.3**: quantum module for [am-i-exposed](https://github.com/Copexit/am-i-exposed); Umbrel / Start9 packaging.
- **Later**: a post-quantum destination type once BIP-360 (P2MR) or a successor is activated and supported by wallets.

## FAQ

See [docs/faq.md](docs/faq.md). In short: should I panic? No. Should I move my Taproot coins? It's a trade-off. Why does Keel not accept a seed? Because nothing legitimate ever needs it.

## License

MIT. See [LICENSE](LICENSE). The name "Keel" here refers to this project only.
