# Threat model

## Assets

1. **Secrets** (seed phrases, private keys): must never be entered, stored or sent.
2. **Wallet metadata** (xpub, descriptors, the set of addresses and the fact that they belong together, balances): must go only where the user chooses.

## Adversaries and mitigations

| Adversary | Risk | Mitigation |
|---|---|---|
| Public block explorer | Links every address of a wallet to one IP when an xpub is scanned | Default to own node; Tor option; clearnet needs an explicit acknowledgement for wallet scans; CLI never picks a server |
| Keel's host / CDN | Serves modified JS that exfiltrates input | Single-file release with published SHA-256, built by GitHub Actions from the tag; run it from disk (the GitHub Pages copy is the latest release file, checked against SHA256SUMS before deploy, but a host could still change it between visits; for a large wallet, use the downloaded, checksum-verified file); CI checks that two builds of the web app are byte-identical, so anyone can rebuild and compare |
| Injected script (XSS) | Reads the textarea | No HTML injection paths (Preact escapes text); strict CSP with hashed inline script/style, `default-src 'none'`, `form-action 'none'` |
| User mistake | Pastes a seed into a tool | BIP-39 seeds (ten wordlists, any separator, typos tolerated, also next to other text), SLIP-39 shares, WIF, mini keys, xprv (even with a bad checksum or split over lines), and 64/128-digit hex keys refused before parsing; textarea cleared; CLI exits 3 without echoing. Unrecognised tokens are never shown, only counted |
| Shoulder surfing / exports | Report files contain addresses | Exports happen only on click; filenames contain no addresses |
| Malicious backend | Lies about history | Out of scope; use your own node. Keel reports the backend used in every report |

## Known limits

- `connect-src` allows any `http(s)` origin, because the user picks the backend at run time. A CSP cannot express "only the URL typed into this box".
- `localStorage` keeps the language and the backend choice/URL (not inputs). A shared computer will remember the node URL.
- Timing and order of lookups reveal wallet structure to the backend. Only your own node fully avoids that.
