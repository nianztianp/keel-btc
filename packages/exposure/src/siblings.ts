import { hex } from '@scure/base';
import { hash160 } from '@scure/btc-signer/utils.js';
import type { ScriptKind, ScriptTarget } from './types.ts';

/** Kinds whose key can also appear in the other single-key script forms. */
export const SIBLING_KINDS: readonly ScriptKind[] = ['p2pkh', 'p2wpkh', 'p2sh-p2wpkh'];

export const isSiblingKind = (k: ScriptKind) => (SIBLING_KINDS as readonly string[]).includes(k);

export interface Siblings {
  /** The other hashed forms of the same key (P2PKH / P2WPKH / P2SH-P2WPKH, minus the target's own). */
  hashed: { kind: ScriptKind; scriptHex: string }[];
  /** The compressed bare-pubkey form, only when the public key is known. */
  p2pk?: { kind: ScriptKind; scriptHex: string };
}

const forms = (h: Uint8Array): Record<string, string> => {
  const wpkh = '0014' + hex.encode(h);
  return {
    p2pkh: '76a914' + hex.encode(h) + '88ac',
    p2wpkh: wpkh,
    'p2sh-p2wpkh': 'a914' + hex.encode(hash160(hex.decode(wpkh))) + '87',
  };
};

/** hash160 of the key behind a single-key script, if we can tell. */
function keyHash(t: ScriptTarget): Uint8Array | undefined {
  if (t.pubkeyHex) {
    const pk = hex.decode(t.pubkeyHex);
    return pk.length === 33 ? hash160(pk) : undefined; // uncompressed keys have no SegWit forms
  }
  if (t.kind === 'p2pkh' && /^76a914[0-9a-f]{40}88ac$/.test(t.scriptHex)) return hex.decode(t.scriptHex.slice(6, 46));
  if (t.kind === 'p2wpkh' && /^0014[0-9a-f]{40}$/.test(t.scriptHex)) return hex.decode(t.scriptHex.slice(4));
  return undefined; // a P2SH script does not reveal the key hash
}

/** The other script forms that the same key could have been used in. */
export function siblingScripts(t: ScriptTarget): Siblings | undefined {
  if (!isSiblingKind(t.kind)) return undefined;
  const h = keyHash(t);
  if (!h) return undefined;
  const all = forms(h);
  const hashed = Object.entries(all)
    .filter(([k]) => k !== t.kind)
    .map(([k, scriptHex]) => ({ kind: k as ScriptKind, scriptHex }));
  const out: Siblings = { hashed };
  if (t.pubkeyHex && hex.decode(t.pubkeyHex).length === 33) out.p2pk = { kind: 'p2pk', scriptHex: `21${t.pubkeyHex}ac` };
  return out;
}
