# Keel 龍骨 / 竜骨

**Calm, private tools for Bitcoin holders in a falling market.** English · 繁體中文 · 日本語

Keel has two tools:

1. **Quantum exposure checker.** Scan a whole wallet (xpub, zpub, output descriptor, address list, Bitcoin Core export) and see which coins already have a **visible public key**, why, and what you can do about it. Derivation happens on your device, and lookups go to **your own node** or over Tor.
2. **Loan margin-call calculator.** Enter a BTC-backed loan's terms and see the price that triggers a margin call, the price that triggers liquidation, and how much it takes to get back to safety.

> No quantum computer can break Bitcoin's keys today. Exposure is not theft. It means a public key is already visible, so those coins would be first in line if large quantum computers ever arrive. Keel helps you know which coins those are, without hurry and without leaking your wallet.

![Exposure check result: each coin with its status and the reason, in plain language](docs/img/exposure-result.png)

![Loan calculator: margin-call and liquidation prices, and the top-up needed to get back to safety](docs/img/loan.png)

![The exposure checker on a phone, in Japanese](docs/img/mobile-ja.png)

## Why another checker?

Single-address checkers already exist. Keel covers the step after "am I exposed?":

| | Single-address checkers | Keel |
|---|---|---|
| Whole wallet (xpub / descriptor, receive + change, gap limit) | rarely | ✓ derived locally |
| Privacy | you paste your xpub into their server | no server; your node, Tor, or offline |
| Exposure beyond address format (reuse after spend, same key in another address type, spent multisig, Taproot, shared xpub) | format only | ✓ per-coin reason **and**, where Keel can find it, a transaction that revealed the key |
| Seed / private-key paste protection | – | refused and cleared (BIP-39 in all ten wordlists, typo-tolerant, and SLIP-39 shares) |
| What to do next | a score | plain-language next steps; migration planner in v0.2 |
| Languages | English | English, 繁體中文, 日本語 |

## Use it

**In your browser.** Open https://nianztianp.github.io/keel-btc/. The Pages site serves the latest release's `keel.html`, verified against that release's `SHA256SUMS` before deploy. The page has no third-party scripts and makes no requests until you start a check, and then only to the server you chose. Browsers block a hosted (https) page from reaching a node at a plain `http://` address on your network, so for your own node at home use the downloaded file below, or give the node an https address.

**Web app.** Download `keel.html` from the [latest release](../../releases), check its SHA-256 against `SHA256SUMS`, and open it. It is one self-contained file with a strict Content-Security-Policy, and it works offline. Releases are built by GitHub Actions from the tagged commit. CI checks that two consecutive builds of the web app on the same runner give byte-identical output. Reproducibility across different machines is a goal, supported by a pinned lockfile, but it is not guaranteed or checked; you can try it yourself and compare hashes (`pnpm install --frozen-lockfile && pnpm build && sha256sum packages/web/dist/index.html`).

**Using your own node from the downloaded page.** A page opened from disk (`file://`) sends the request origin `null`, and most Esplora/mempool servers do not allow that origin by default. If lookups fail with a network error, either allow cross-origin requests on your node (for example `Access-Control-Allow-Origin: *` on your reverse proxy, which is harmless for a read-only public-data API on your own network), or use the CLI, which is not subject to CORS.

**From source:**

```sh
pnpm install
pnpm build            # packages/web/dist/index.html and packages/cli/dist/keel.js
pnpm test
pnpm dev              # web app with hot reload
```

**CLI** (`node keel.js …` from the release, or `pnpm keel …` from source; `keel` below stands for either):

```sh
# your own node (best): Umbrel / Start9 / any Esplora or mempool backend
keel scan zpub6r... --backend http://umbrel.local:3006/api
export KEEL_ESPLORA=http://umbrel.local:3006/api
keel scan "wpkh([d34db33f/84h/0h/0h]xpub.../<0;1>/*)#checksum"

# over Tor: --onion only selects mempool.space's .onion address;
# run under torsocks (or another Tor-aware proxy) so the traffic really goes through Tor
torsocks keel scan bc1q... --onion

# Bitcoin Core, fully offline (classifies by type; cannot see spend history)
bitcoin-cli listunspent | keel scan - --json

# loans
keel loan --collateral 1.5 --loan 40000 --price 42000 --target 50 --call 70 --liquidation 80 --apr 12
keel loan --preset trump-media-blockchain-com --lang ja
```

Keel never picks a public server for you. Without `--backend`, `KEEL_ESPLORA`, `--onion` or `--public`, it stops and asks. (`--public` is not available for regtest.)

Percentages in loan options are written `50` or `50%`. A bare number of 1.5 or less (`0.5`) is ambiguous and is refused rather than guessed.

**Exit codes**

| Code | Meaning |
|---|---|
| `0` | scan finished and no exposed coins were found (or a loan calculation succeeded) |
| `1` | error: lookup failed, rate-limited, network problem |
| `2` | bad input or options (unknown network or type, ambiguous percentage, unreadable file, no backend chosen) |
| `3` | a seed, private key or similar secret was refused |
| `4` | scan finished and **exposed coins were found** |

A partial result (aggregated rows for addresses with very many coins, or a script limit reached) does not change the exit code: it is `0` or `4` depending on what was found so far, and the report says "partial".

If you typed a secret on the command line it may be in your shell history. Keel reminds you when it refuses one.

## What counts as exposed

A coin is **exposed at rest** when the public key that controls it is already visible. The rules live in [`rules/v1.json`](rules/v1.json) and are reviewed like code. Details are in [docs/exposure-model.md](docs/exposure-model.md).

| Rule | Output type | Exposed when |
|---|---|---|
| `P2PK` | pay-to-pubkey, bare multisig | always |
| `P2TR_KEYPATH` | Taproot `bc1p…` | always (even for script-path-only wallets) |
| `REUSE_SPENT` | P2PKH, P2WPKH, P2SH-P2WPKH | anything was ever spent from the address |
| `SCRIPT_REVEALED` | P2SH, P2WSH (multisig) | anything was ever spent from the script |
| `KEY_SPENT_ELSEWHERE` | P2PKH, P2WPKH, P2SH-P2WPKH | the same key was spent from in another address type, or was ever paid to as a bare public key (P2PK) |
| `XPUB_SHARED` | any | you say the xpub was given to a service |
| `HIDDEN` | hashed types never spent from | not exposed |

**Same key, other address types.** A wallet that once used a key as a legacy `1…` address and now holds coins at the `bc1q…` form of the same key is exposed too. For every used single-key script Keel also looks up the other two hashed forms (and, when it derived the key itself from an xpub or descriptor, the bare P2PK form) and applies `KEY_SPENT_ELSEWHERE` if any of them revealed the key. These are two or three extra lookups per address with coins, and they count toward "addresses checked". From a plain address Keel cannot know the public key, so it cannot check the P2PK form; such results carry a note saying so.

**Addresses with very many coins.** Some servers refuse to list the coins of an address with thousands of UTXOs. Keel then uses the address totals (received minus spent) and shows **one aggregated row** for the address, classified like any other and marked in the report; the result is flagged as partial and Keel suggests using your own node.

## Limits

Keel is honest about what it does not see:

- **Taproot script trees.** `tr(KEY,{…})` with a script tree is not supported. Export a descriptor of the key path only (`tr(KEY)`) or use an address list. Taproot outputs are reported as exposed either way.
- **Miniscript.** Only `pk`, `pkh`, `wpkh`, `tr(KEY)`, `multi`, `sortedmulti`, `sh`, `wsh`, `addr` and `raw` are understood.
- **Multisig cosigner reuse.** A cosigner key revealed in one multisig is also exposed in another that reuses it. Keel cannot see your cosigners' other scripts.
- **Backends.** Keel trusts the backend's history. A malicious or incomplete server can hide spends; your own node is the reference.
- **Partial results.** If a script limit (`--gap`, 5000 scripts) or a server refusal stops the scan early, the report says so (`partial`).
## Packages

| Package | What |
|---|---|
| [`@keel-btc/exposure`](packages/exposure) | parse, derive, classify, report. Backend-agnostic (`Backend` interface); ships Esplora and fixture backends |
| [`@keel-btc/loan`](packages/loan) | pure loan math and reviewed presets with sources |
| [`@keel-btc/cli`](packages/cli) | `keel scan` / `keel loan` / `keel rules` |
| [`@keel-btc/web`](packages/web) | static Preact app, single-file build |

Bitcoin primitives come from the audited [`@scure`](https://github.com/paulmillr/scure-btc-signer) and [`@noble`](https://github.com/paulmillr/noble-hashes) libraries. Derivation is tested against the BIP-44/49/84/86 test vectors.

## Privacy and security

- **No secrets, ever.** BIP-39 seed phrases (all ten wordlists, separated any way, with a few typos, also when mixed with other text or addresses), SLIP-39 shares (20 or 33 words), WIF and mini private keys, xprv/zprv (even with a bad checksum, or split over lines or groups), and bare 64-digit or 128-digit hex keys are refused and cleared before anything else happens. Old Electrum-format seeds (a different wordlist) are not recognised. Unrecognised tokens and parts of the input are never echoed back, not even in error messages.
- **No backend.** The web app is static. It has no third-party scripts and makes no network requests until you start a check, and then only to the server you chose. There are no analytics, no cookies and no remote fonts. Your language and backend choice are kept in `localStorage`; your input is not.
- **Explicit backend choice.** Own node first, then Tor, then clearnet only after a warning (and a checkbox for wallet-level scans).
- **Strict CSP.** Scripts and style elements must match the page's own hashes, and the CSP blocks inline and foreign scripts. It does not restrict destinations: `connect-src` allows any `http(s)` origin because you can type any node URL, so the "only to the server you chose" guarantee comes from the code, not from the CSP. Inline style *attributes* are permitted (`style-src-attr 'unsafe-inline'`), which the page uses for bar widths; they cannot run script.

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
