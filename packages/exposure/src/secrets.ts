import { createBase58check } from '@scure/base';
import { sha256 } from '@noble/hashes/sha2.js';
import { wordlist as english } from '@scure/bip39/wordlists/english.js';
import { wordlist as japanese } from '@scure/bip39/wordlists/japanese.js';
import { wordlist as zhTW } from '@scure/bip39/wordlists/traditional-chinese.js';
import { wordlist as zhCN } from '@scure/bip39/wordlists/simplified-chinese.js';
import { wordlist as korean } from '@scure/bip39/wordlists/korean.js';
import { wordlist as spanish } from '@scure/bip39/wordlists/spanish.js';

export type SecretKind = 'mnemonic' | 'xprv' | 'wif' | 'hexkey';

const b58c = createBase58check(sha256);

/** Base58 prefixes of every extended *private* key version we know. */
const XPRV_PREFIXES = ['xprv', 'yprv', 'zprv', 'Yprv', 'Zprv', 'tprv', 'uprv', 'vprv', 'Uprv', 'Vprv'];

const norm = (s: string) => s.normalize('NFKD').toLowerCase();
let WORDS: Set<string> | undefined;
let CJK_CHARS: Set<string> | undefined;
function words(): Set<string> {
  if (!WORDS) {
    WORDS = new Set();
    for (const list of [english, japanese, zhTW, zhCN, korean, spanish]) for (const w of list) WORDS.add(norm(w));
  }
  return WORDS;
}
function cjkChars(): Set<string> {
  if (!CJK_CHARS) CJK_CHARS = new Set([...zhTW, ...zhCN]);
  return CJK_CHARS;
}

function isWif(token: string): boolean {
  if (!/^[5KLc9][1-9A-HJ-NP-Za-km-z]{50,51}$/.test(token)) return false;
  try {
    const p = b58c.decode(token);
    return (p[0] === 0x80 || p[0] === 0xef) && (p.length === 33 || (p.length === 34 && p[33] === 0x01));
  } catch {
    return false;
  }
}

function isXprv(token: string): boolean {
  if (!XPRV_PREFIXES.some((p) => token.startsWith(p))) return false;
  try {
    return b58c.decode(token).length === 78;
  } catch {
    return false;
  }
}

/**
 * Returns the kind of secret found in `text`, if any. Keel refuses these: it never
 * needs a private key or seed, and seeing one means the user is about to make a mistake.
 */
export function detectSecret(text: string, opts: { allowHex?: boolean } = {}): SecretKind | undefined {
  const base58Tokens = text.split(/[^1-9A-HJ-NP-Za-km-z]+/).filter(Boolean);
  for (const t of base58Tokens) {
    if (isXprv(t)) return 'xprv';
    if (isWif(t)) return 'wif';
  }
  // A bare 64-hex token (not part of txid:vout) may be a raw private key.
  // Skipped for JSON exports (txids) and descriptors (x-only keys in tr()).
  if (!opts.allowHex && /(?<![0-9a-fA-F])[0-9a-fA-F]{64}(?![0-9a-fA-F]|:\d)/.test(text)) return 'hexkey';
  // Mnemonics: 12+ tokens from a BIP39 wordlist (any language we ship).
  const tokens = text
    .normalize('NFKD')
    .split(/[\s　,;、，]+/)
    .map((t) => t.toLowerCase().replace(/^\d+[.)]/, ''))
    .filter(Boolean);
  const dict = words();
  const hits = tokens.filter((t) => dict.has(t)).length;
  if (hits >= 12 && hits / tokens.length >= 0.6) return 'mnemonic';
  // Chinese mnemonics are often written without spaces.
  const han = [...text.replace(/[\s　,，、]/g, '')];
  if (han.length >= 12 && han.length <= 48) {
    const cjk = cjkChars();
    if (han.filter((c) => cjk.has(c)).length / han.length >= 0.9) return 'mnemonic';
  }
  return undefined;
}
