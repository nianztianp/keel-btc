# Threat model

## Assets

1. **Secrets** (seed phrases, private keys): must never be entered, stored or sent.
2. **Wallet metadata** (xpub, descriptors, the set of addresses and the fact that they belong together, balances): must go only where the user chooses.

## Adversaries and mitigations

| Adversary | Risk | Mitigation |
|---|---|---|
| Public block explorer | Links every address of a wallet to one IP when an xpub is scanned | Default to own node; Tor option; clearnet needs an explicit acknowledgement for wallet scans; CLI never picks a server |
| Keel's host / CDN | Serves modified JS that exfiltrates input | Single-file release with published SHA-256; run it from disk; reproducible build |
| Injected script (XSS) | Reads the textarea | No HTML injection paths (Preact escapes text); strict CSP with hashed inline script/style, `default-src 'none'`, `form-action 'none'` |
| User mistake | Pastes a seed into a tool | Seeds, WIF, xprv and hex keys refused before parsing; textarea cleared; CLI exits 3 without echoing |
| Shoulder surfing / exports | Report files contain addresses | Exports happen only on click; filenames contain no addresses |
| Malicious backend | Lies about history | Out of scope; use your own node. Keel reports the backend used in every report |

## Known limits

- `connect-src` allows any `http(s)` origin, because the user picks the backend at run time. A CSP cannot express "only the URL typed into this box".
- `localStorage` keeps the language and the backend choice/URL (not inputs). A shared computer will remember the node URL.
- Timing and order of lookups reveal wallet structure to the backend. Only your own node fully avoids that.
