import { sha256 } from '@noble/hashes/sha2.js';
import { validateMnemonic } from '@scure/bip39';
import { wordlist as english } from '@scure/bip39/wordlists/english.js';
import { wordlist as japanese } from '@scure/bip39/wordlists/japanese.js';
import { wordlist as korean } from '@scure/bip39/wordlists/korean.js';
import { wordlist as spanish } from '@scure/bip39/wordlists/spanish.js';
import { wordlist as zhCN } from '@scure/bip39/wordlists/simplified-chinese.js';
import { wordlist as zhTW } from '@scure/bip39/wordlists/traditional-chinese.js';
import { wordlist as french } from '@scure/bip39/wordlists/french.js';
import { wordlist as italian } from '@scure/bip39/wordlists/italian.js';
import { wordlist as portuguese } from '@scure/bip39/wordlists/portuguese.js';
import { wordlist as czech } from '@scure/bip39/wordlists/czech.js';
import { SLIP39_WORDS } from './slip39.ts';

export type SecretKind = 'mnemonic' | 'xprv' | 'wif' | 'hexkey';


/** Base58 prefixes of every extended *private* key version we know. */
const XPRV_PREFIXES = ['xprv', 'yprv', 'zprv', 'Yprv', 'Zprv', 'tprv', 'uprv', 'vprv', 'Uprv', 'Vprv'];

// ---- BIP39 wordlists ------------------------------------------------------

const LATIN = new Set(['spanish', 'french', 'italian', 'portuguese', 'czech']);
const LISTS: [string, readonly string[]][] = [
  ['english', english],
  ['japanese', japanese],
  ['korean', korean],
  ['spanish', spanish],
  ['simplified-chinese', zhCN],
  ['traditional-chinese', zhTW],
  ['french', french],
  ['italian', italian],
  ['portuguese', portuguese],
  ['czech', czech],
];

const norm = (s: string) => s.normalize('NFKD').toLowerCase();
/** NFKD, lowercased, accents removed (for people who type a seed without diacritics). */
const stripMarks = (s: string) => norm(s).replace(/\p{M}/gu, '');

let DICTS: Set<string>[] | undefined;
let CJK_CHARS: Set<string> | undefined;
function dicts(): Set<string>[] {
  if (!DICTS) {
    DICTS = LISTS.map(([name, list]) => {
      const set = new Set<string>();
      for (const w of list) {
        set.add(norm(w));
        if (LATIN.has(name) || name === 'english') set.add(stripMarks(w));
      }
      return set;
    });
  }
  return DICTS;
}
function cjkChars(): Set<string> {
  if (!CJK_CHARS) CJK_CHARS = new Set([...zhTW, ...zhCN]);
  return CJK_CHARS;
}

/** Function words of a few languages. Prose has plenty; a seed with typos has none. */
const STOPWORDS = new Set(
  (
    'the a an and or but of to in on at by for with from as is are was were be been it its this that these those i you he she we they my your our their me us ' +
    'not no do does did have has had will would can could should may might if then than so just very there here what which who how when where why please ' +
    'de la el los las un una y o en que es por para con se su sus al del lo como mas pero ' +
    'le les des du et ou est une dans pour pas sur ' +
    'il di che per non sono ' +
    'um uma os as em com nao ' +
    'und der die das ein eine nicht mit ist'
  ).split(' '),
);

// ---- tokens ---------------------------------------------------------------

const isMixedAlnum = (t: string) => /[a-z]/.test(t) && /[A-Z]/.test(t) && /\d/.test(t);

function isXprvLike(t: string): boolean {
  if (!/^[A-Za-z0-9]+$/.test(t)) return false;
  if (!XPRV_PREFIXES.some((p) => t.startsWith(p))) return false;
  return t.length >= 107 && t.length <= 115; // 111 chars when intact; tolerate edits, no checksum needed
}

function isWifLike(t: string): boolean {
  // mainnet 5 (uncompressed, 51) / K, L (compressed, 52); testnet 9 / c. Checksum is not required.
  if (!/^[5KL9c][A-Za-z0-9]{50,51}$/.test(t) || !isMixedAlnum(t)) return false;
  if (t.length === 51) return t[0] === '5' || t[0] === '9';
  return t[0] === 'K' || t[0] === 'L' || t[0] === 'c';
}

/** Casascius-style mini private key: 'S' + 21 or 29 base58 chars, sha256(key + '?') starts with 0x00. */
function isMiniKey(t: string): boolean {
  if (!/^S[1-9A-HJ-NP-Za-km-z]{21}$|^S[1-9A-HJ-NP-Za-km-z]{29}$/.test(t)) return false;
  return sha256(new TextEncoder().encode(t + '?'))[0] === 0;
}

const HEX64 = /(?<![0-9a-fA-F])[0-9a-fA-F]{64}(?![0-9a-fA-F]|:\d)/g;
const HEX128 = /(?<![0-9a-fA-F])[0-9a-fA-F]{128}(?![0-9a-fA-F])/;

/** Base58 runs that people wrap over lines or write in groups: rejoin them before the key checks. */
function joinedKeyKind(text: string): SecretKind | undefined {
  // Pieces separated by whitespace (and the usual grouping punctuation), alphanumeric only.
  const runs = text.split(/[^A-Za-z0-9\s\-_.,:;|]+/); // stop at brackets, quotes, slashes etc.
  for (const run of runs) {
    const toks = run.split(/[\s\-_.,:;|]+/).filter(Boolean);
    if (toks.length < 2) continue;
    for (let i = 0; i < toks.length; i++) {
      let acc = '';
      for (let j = i; j < toks.length && acc.length <= 115; j++) {
        acc += toks[j];
        if (j === i) continue;
        // Real xprv/WIF always mix digits and letters; a run of plain lowercase words is a seed phrase.
        if (!/[A-Z0-9]/.test(acc)) continue;
        if (isXprvLike(acc)) return 'xprv';
        if (isWifLike(acc)) return 'wif';
      }
    }
  }
  return undefined;
}

function keyTokenKind(text: string): SecretKind | undefined {
  for (const t of text.split(/[^A-Za-z0-9]+/)) {
    if (!t) continue;
    if (isXprvLike(t)) return 'xprv';
    if (isWifLike(t)) return 'wif';
    if (isMiniKey(t)) return 'wif';
  }
  return undefined;
}

/**
 * A 64-hex token is a possible private key. The only legitimate places for one are the x-only key
 * directly inside tr(...) and the script inside raw(...).
 */
function exemptHex64(text: string, start: number, end: number): boolean {
  const before = text.slice(Math.max(0, start - 200), start);
  const after = /^\s*([),])/.exec(text.slice(end, end + 20))?.[1];
  if (!after) return false;
  if (/(?<![a-z])raw\(\s*$/.test(before)) return after === ')';
  return /(?<![a-z])tr\(\s*(\[[^\]]*\]\s*)?$/.test(before);
}

/** Two or more hex groups separated only by spaces, colons or dashes. */
const HEX_GROUP = '(?<![A-Za-z0-9])[0-9a-fA-F]{1,128}(?![A-Za-z0-9])';
const HEX_GROUPS = new RegExp(`${HEX_GROUP}(?:[ \\t:\\-]+${HEX_GROUP})+`, 'g');

/** A key written in groups (4x16, 8x8, bytes with colons...): rejoin consecutive groups and test the total length. */
function groupedHex(text: string): boolean {
  for (const m of text.matchAll(HEX_GROUPS)) {
    const groups = m[0].split(/[ \t:\-]+/).filter(Boolean);
    for (let i = 0; i < groups.length - 1; i++) {
      let len = 0;
      for (let j = i; j < groups.length && len < 128; j++) {
        len += groups[j]!.length;
        if (j > i && (len === 64 || len === 128)) return true;
      }
    }
  }
  return false;
}

function hexKind(text: string): SecretKind | undefined {
  if (HEX128.test(text)) return 'hexkey'; // BIP-32 master seed
  for (const m of text.matchAll(HEX64)) {
    if (!exemptHex64(text, m.index!, m.index! + 64)) return 'hexkey';
  }
  if (groupedHex(text)) return 'hexkey';
  return undefined;
}

/** Split on whitespace, ideographic space, commas and the separators people number seeds with. */
const SEPARATORS = /[\s　,;:|/.\\\-–—_()[\]{}<>"'`、，；：。·•*#=+]+/u;

export function mnemonicTokens(text: string): string[] {
  return text
    .normalize('NFKD')
    .split(SEPARATORS)
    .map((t) => t.toLowerCase().replace(/^\d+/, ''))
    .filter((t) => t && !/^\d+$/.test(t));
}

/** Edit distance, giving up (returning max+1) once it exceeds `max`. */
function within(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return false;
    prev = cur;
  }
  return prev[b.length]! <= max;
}

/** Could `t` be a mistyped seed word? Only for alphabetic tokens; CJK typos cannot be told from other text. */
function looksMistyped(t: string, d: Set<string>): boolean {
  if (t.length < 4 || !/^\p{Script=Latin}+$/u.test(t)) return false;
  const max = t.length < 6 ? 1 : 2;
  for (const w of d) if (within(t, w, max)) return true;
  return false;
}

/** The typo-tolerant rule, applied to an already tokenised run of words. */
function tokensQualify(tokens: string[], d: Set<string>, isHit: (t: string) => boolean): boolean {
  if (tokens.length < 8) return false;
  const hits = tokens.filter(isHit).length;
  if (hits < 8 || hits / tokens.length < 0.5) return false;
  // Prose is full of function words ("the", "is") that are not seed words; a seed with
  // typos is not. A stop word that is also a seed word ("and", "are") still counts as a hit.
  const proseMisses = tokens.filter((t) => STOPWORDS.has(t) && !isHit(t)).length;
  if (proseMisses / tokens.length >= 0.15) return false;
  // The rest must look like typos of seed words. Addresses, labels and sentences do not,
  // and a handful of stray tokens ("seed:", a label) is tolerated.
  const allowed = Math.max(1, Math.floor(tokens.length * 0.15));
  let unexplained = 0;
  for (const t of tokens) {
    if (isHit(t) || looksMistyped(t, d)) continue;
    if (++unexplained > allowed) return false;
  }
  return true;
}

const EXACT = new Map<readonly string[], Set<string>>();
const WINDOW_LENGTHS = [12, 15, 18, 21, 24];

function hanMnemonic(text: string): boolean {
  // Chinese mnemonics are often written without spaces.
  const han = [...text.replace(/[\s　,，、]/g, '')];
  if (han.length < 12 || han.length > 48) return false;
  const cjk = cjkChars();
  return han.filter((c) => cjk.has(c)).length / han.length >= 0.9;
}

let SLIP39: Set<string> | undefined;
const slip39 = () => (SLIP39 ??= new Set(SLIP39_WORDS.split(' ')));

/** SLIP-39 shares are 20 or 33 words from a fixed 1024-word list (one stray token tolerated). */
function slip39Kind(tokens: string[]): boolean {
  const list = slip39();
  const hit = tokens.map((t) => (list.has(t) ? 1 : 0));
  for (const len of [20, 33]) {
    if (tokens.length < len - 1) continue;
    let sum = 0;
    for (let i = 0; i < tokens.length; i++) {
      sum += hit[i]!;
      if (i >= len) sum -= hit[i - len]!;
      if (i >= len - 1 && sum >= len - 1) return true;
    }
  }
  return false;
}

/**
 * Runs of consecutive tokens that are exact seed words of one list and whose BIP-39 checksum is
 * valid, in any window of 12/15/18/21/24 words. Catches a seed spread over lines or fields next
 * to other content. Exact words only, so a list of labels is very unlikely to pass.
 */
function checksumWindow(tokens: string[]): boolean {
  for (const [, list] of LISTS) {
    let set = EXACT.get(list);
    if (!set) EXACT.set(list, (set = new Set(list.map(norm))));
    let run: string[] = [];
    const flush = (): boolean => {
      for (const len of WINDOW_LENGTHS) {
        for (let i = 0; i + len <= run.length; i++) {
          if (validateMnemonic(run.slice(i, i + len).join(' '), list as string[])) return true;
        }
      }
      run = [];
      return false;
    };
    for (const t of tokens) {
      if (set.has(t)) run.push(t);
      else if (run.length >= 12 && flush()) return true;
      else run = [];
    }
    if (run.length >= 12 && flush()) return true;
  }
  return false;
}

/** The typo-tolerant rule on a whole run of tokens, and optionally on every window of it. */
function tokensMnemonic(tokens: string[], windows: boolean): boolean {
  if (tokens.length < 8) return false;
  for (const d of dicts()) {
    const isHit = (t: string) => d.has(t) || d.has(stripMarks(t));
    if (tokensQualify(tokens, d, isHit)) return true;
    if (!windows) continue;
    const prefix = [0];
    for (const t of tokens) prefix.push(prefix[prefix.length - 1]! + (isHit(t) ? 1 : 0));
    for (const len of WINDOW_LENGTHS) {
      for (let i = 0; i + len <= tokens.length; i++) {
        const hits = prefix[i + len]! - prefix[i]!;
        if (hits < 8 || hits / len < 0.5) continue;
        if (tokensQualify(tokens.slice(i, i + len), d, isHit)) return true;
      }
    }
  }
  return false;
}

// ---- Japanese without separators -------------------------------------------

let JA_WORDS: Set<string> | undefined;
let JA_MAX = 0;
const KANA_RUN = /[\u3041-\u3096\u3099\u309a\u30fc]{12,}/g;

/** Fold katakana to hiragana so a seed typed in katakana still matches the wordlist. */
const foldKana = (s: string) => s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

/**
 * A Japanese BIP-39 seed written with no separators is one long run of kana. Segment each run
 * against the wordlist (dynamic programming): if the whole run splits into wordlist words, and
 * at least 12 of them, it is a seed. Ordinary Japanese text does not split into 12 list words.
 */
function japaneseRunMnemonic(text: string): boolean {
  if (!JA_WORDS) {
    JA_WORDS = new Set(japanese.map(norm));
    for (const w of JA_WORDS) JA_MAX = Math.max(JA_MAX, w.length);
  }
  const folded = foldKana(text.replace(/[\s\u3000]/g, '').normalize('NFKD'));
  for (const m of folded.matchAll(KANA_RUN)) {
    const run = m[0];
    const best: number[] = new Array(run.length + 1).fill(-1); // most words that exactly cover run[0..i)
    best[0] = 0;
    for (let i = 1; i <= run.length; i++) {
      for (let l = 1; l <= JA_MAX && l <= i; l++) {
        const prev = best[i - l]!;
        if (prev >= 0 && JA_WORDS.has(run.slice(i - l, i))) best[i] = Math.max(best[i]!, prev + 1);
      }
    }
    if (best[run.length]! >= 12) return true;
  }
  return false;
}

function mnemonicKind(text: string): SecretKind | undefined {
  // The whole input, then every line, then every window of consecutive tokens inside a field
  // (split at commas and line ends), so a seed pasted next to addresses, labels or other text is
  // still caught. Windows never span fields: labels in a CSV are not a seed.
  const all = mnemonicTokens(text);
  if (tokensMnemonic(all, false) || hanMnemonic(text) || japaneseRunMnemonic(text) || slip39Kind(all) || checksumWindow(all)) return 'mnemonic';
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (tokensMnemonic(mnemonicTokens(line), false) || hanMnemonic(line)) return 'mnemonic';
    for (const field of line.split(/[,;，；、]+/)) {
      if (tokensMnemonic(mnemonicTokens(field), true)) return 'mnemonic';
    }
  }
  return undefined;
}

// ---- structured input -----------------------------------------------------

/** Keys whose values are hashes, scripts or ids: skip hex and word checks (still look for keys). */
const HASHY_KEYS = new Set([
  'txid', 'wtxid', 'hash', 'blockhash', 'bestblockhash', 'scriptpubkey', 'redeemscript', 'witnessscript', 'hex', 'desc', 'parent_descs', 'merkleroot',
]);

function plain(text: string): SecretKind | undefined {
  return keyTokenKind(text) ?? hexKind(text) ?? mnemonicKind(text) ?? joinedKeyKind(text);
}

function scanJson(value: unknown, strings: string[]): SecretKind | undefined {
  if (typeof value === 'string') {
    strings.push(value);
    return plain(value);
  }
  if (Array.isArray(value)) {
    for (const v of value) {
      const k = scanJson(v, strings);
      if (k) return k;
    }
    return undefined;
  }
  if (value && typeof value === 'object') {
    for (const [key, v] of Object.entries(value)) {
      if (HASHY_KEYS.has(key.toLowerCase())) {
        const k = hashyValue(v);
        if (k) return k;
        continue;
      }
      const k = scanJson(v, strings);
      if (k) return k;
    }
  }
  return undefined;
}

/** Values under id/script keys: only private-key shapes matter there. */
function hashyValue(v: unknown): SecretKind | undefined {
  if (typeof v === 'string') return keyTokenKind(v) ?? joinedKeyKind(v);
  if (Array.isArray(v)) for (const x of v) if (hashyValue(x)) return hashyValue(x);
  return undefined;
}

/**
 * Returns the kind of secret found in `text`, if any. Keel refuses these: it never
 * needs a private key or seed, and seeing one means the user is about to make a mistake.
 *
 * The check is deliberately paranoid: key-shaped tokens are refused by prefix and length even
 * when their checksum fails, and a seed phrase with a few typos still counts.
 */
export function detectSecret(text: string): SecretKind | undefined {
  const t = text.trim();
  if (t.startsWith('{') || t.startsWith('[')) {
    let data: unknown;
    try {
      data = JSON.parse(t);
    } catch {
      data = undefined;
    }
    if (data !== undefined) {
      const strings: string[] = [];
      const k = scanJson(data, strings);
      if (k) return k;
      // A seed split over several JSON values, one word each.
      return mnemonicKind(strings.join(' '));
    }
  }
  return plain(text);
}
