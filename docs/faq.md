# FAQ

**Should I panic?** No. No quantum computer can break Bitcoin keys today, and serious estimates of when one might range from years to decades. Keel exists so you can plan calmly.

**What does "exposed" mean?** The public key for those coins is already visible. A future quantum computer would not need to wait for you to spend them.

**My coins are at a bc1q address I've never spent from. Are they safe?** They are "not exposed at rest": only a hash of the key is public. The key becomes visible when you spend, for the few minutes until the transaction confirms.

**Why is my Taproot (bc1p) wallet exposed?** Taproot outputs contain a public key by design. That brings other benefits (privacy, efficiency), so whether to move is a trade-off.

**Where should I move exposed coins?** To a fresh, never-used native SegWit (bc1q) address from a wallet that doesn't reuse addresses. Do it when convenient, in batches if privacy matters to you. A migration planner is coming in v0.2.

**Does Keel see my wallet?** No. There is no Keel server. The page derives addresses locally and asks only the backend you pick.

**Why does Keel refuse my seed?** No legitimate tool needs it to check exposure. Seeing one means someone is about to make a costly mistake.

**My xpub shows nothing.** For plain `xpub`/`tpub`, Keel probes common address types. If your wallet uses another derivation, export an output descriptor instead (Sparrow: Settings → Export; Bitcoin Core: `listdescriptors`).

**My descriptor has `tr(KEY,{…})` and Keel refuses it.** Taproot descriptors with a script tree are not supported yet. Export a descriptor of the key path only (`tr(KEY)`), or paste your addresses (or `txid:vout` outpoints) as a list. Taproot outputs are reported as exposed either way.

**It says a coin is exposed, but I never spent from that address.** The same key may have been used in another address type (for example a legacy `1…` address and the `bc1q…` form of the same key). Spending from one form publishes the key for all of them. The reason `Same key spent from another address type` shows this.

**The page says some results are partial.** A server refused to list an address with a huge number of coins, or the scan hit its address limit. Use your own node, or lower the gap limit (`--gap` in the CLI, Advanced in the web app) so fewer addresses are scanned. Raising it does the opposite: more addresses are checked, so the limit is reached sooner.

**Lookups from the downloaded `keel.html` fail on my own node.** A page opened from disk has the origin `null`; allow cross-origin requests (CORS) on your node's web server, or use the CLI.

**Can I check a multisig?** Yes, paste its descriptor (`wsh(sortedmulti(...))`). Ypub/Zpub alone are a single cosigner and are not enough.

**Is the loan calculator advice?** No. It is arithmetic on the numbers you enter. Lenders may use their own price index, fees or partial liquidation.

**Why does Satoshi's genesis address `1A1z…` show as not exposed?** Its public key is visible on the chain, in the genesis block's pay-to-pubkey (P2PK) output. Keel cannot connect that output to the address from the address alone, so a scan of the address does not see it (the note in the report says so). Scanning the outpoint `4a5e1e4baab89f3a32518a88c31bc87f618f76673e2cc77ab2127b7afdeda33b:0` shows it as P2PK. Nothing here is a cause for alarm; no quantum computer can break Bitcoin today.
