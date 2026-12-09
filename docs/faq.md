# FAQ

**Should I panic?** No. No quantum computer can break Bitcoin keys today, and serious estimates of when one might range from years to decades. Keel exists so you can plan calmly.

**What does "exposed" mean?** The public key for those coins is already visible. A future quantum computer would not need to wait for you to spend them.

**My coins are at a bc1q address I've never spent from. Are they safe?** They are "not exposed at rest": only a hash of the key is public. The key becomes visible when you spend, for the few minutes until the transaction confirms.

**Why is my Taproot (bc1p) wallet exposed?** Taproot outputs contain a public key by design. That brings other benefits (privacy, efficiency), so whether to move is a trade-off.

**Where should I move exposed coins?** To a fresh, never-used native SegWit (bc1q) address from a wallet that doesn't reuse addresses. Do it when convenient, in batches if privacy matters to you. A migration planner is coming in v0.2.

**Does Keel see my wallet?** No. There is no Keel server. The page derives addresses locally and asks only the backend you pick.

**Why does Keel refuse my seed?** No legitimate tool needs it to check exposure. Seeing one means someone is about to make a costly mistake.

**My xpub shows nothing.** For plain `xpub`/`tpub`, Keel probes common address types. If your wallet uses another derivation, export an output descriptor instead (Sparrow: Settings → Export; Bitcoin Core: `listdescriptors`).

**Can I check a multisig?** Yes, paste its descriptor (`wsh(sortedmulti(...))`). Ypub/Zpub alone are a single cosigner and are not enough.

**Is the loan calculator advice?** No. It is arithmetic on the numbers you enter. Lenders may use their own price index, fees or partial liquidation.
