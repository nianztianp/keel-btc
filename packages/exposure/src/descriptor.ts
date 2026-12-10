import { hex } from '@scure/base';
import type { HDKey } from '@scure/bip32';
import { p2ms, p2pk, p2pkh, p2sh, p2tr, p2wpkh, p2wsh } from '@scure/btc-signer';
import { descriptorChecksum } from './checksum.ts';
import { addressNetwork, addressToScript, btcNetwork, kindOfScript, scriptToAddress } from './script.ts';
import type { Network, ScriptKind } from './types.ts';
import { looksLikeXpub, parseExtendedKey } from './xpub.ts';

export type DescriptorErrorCode =
  | 'checksum'
  | 'syntax'
  | 'unsupported'
  | 'hardened-after-xpub'
  | 'bad-key'
  | 'multipath-mismatch'
  | 'network-mismatch'
  | 'uncompressed-key'
  | 'too-many-keys';

export class DescriptorError extends Error {
  readonly code: DescriptorErrorCode;
  readonly detail: string;
  constructor(code: DescriptorErrorCode, detail = '') {
    super(`${code}${detail ? `: ${detail}` : ''}`);
    this.name = 'DescriptorError';
    this.code = code;
    this.detail = detail;
  }
}

type PathStep = number | { alt: number[] };

export type KeyExpr =
  | { kind: 'const'; pubkey: Uint8Array }
  | { kind: 'hd'; hd: HDKey; steps: PathStep[]; wildcard: boolean; network: Network };

export type DescNode =
  | { t: 'pk' | 'pkh' | 'wpkh' | 'tr'; key: KeyExpr }
  | { t: 'multi' | 'sortedmulti'; k: number; keys: KeyExpr[] }
  | { t: 'sh' | 'wsh'; inner: DescNode }
  | { t: 'addr'; script: Uint8Array; network: Network }
  | { t: 'raw'; script: Uint8Array };

export interface Descriptor {
  source: string;
  node: DescNode;
  network: Network | undefined;
  /** Number of chains (multipath alternatives, e.g. <0;1> → 2). */
  chains: number;
  /** Labels for each chain, e.g. [0, 1] for <0;1>. */
  chainLabels: number[];
  /** true when the chains come from a <a;b> multipath step */
  multipath: boolean;
  ranged: boolean;
}

/**
 * Human label for a chain: "receive" for 0 and "change" for 1 (a single chain, or a multipath
 * that is exactly <0;1>); any other multipath is labelled by its value.
 */
export function chainLabelName(d: Descriptor, c: number): string {
  const v = d.chainLabels[c]!;
  if (d.multipath && !(d.chains === 2 && d.chainLabels[0] === 0 && d.chainLabels[1] === 1)) return String(v);
  return v === 0 ? 'receive' : v === 1 ? 'change' : String(v);
}

export interface DerivedScript {
  script: Uint8Array;
  /** Public key of single-key scripts (p2pkh, p2wpkh, p2sh-p2wpkh), when known. */
  pubkey?: Uint8Array;
  kind: ScriptKind;
  address?: string;
}

// ---- tokenizer / parser -------------------------------------------------

function splitTopLevel(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(' || ch === '{' || ch === '[') depth++;
    if (ch === ')' || ch === '}' || ch === ']') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}

function parseStep(s: string): PathStep {
  const m = /^<([0-9;]+)>$/.exec(s);
  if (m) {
    const alt = m[1]!.split(';').map((n) => parseIndex(n));
    if (new Set(alt).size !== alt.length) throw new DescriptorError('syntax', 'duplicate multipath values');
    return { alt };
  }
  return parseIndex(s);
}

function parseIndex(s: string): number {
  if (/^\d+['hH]$/.test(s)) throw new DescriptorError('hardened-after-xpub');
  if (!/^\d+$/.test(s)) throw new DescriptorError('syntax', 'path step');
  const n = Number(s);
  if (n >= 0x80000000) throw new DescriptorError('syntax', 'path index out of range');
  return n;
}

function parseKey(expr: string, ctx: { xonlyOk: boolean; compressedOnly?: boolean }): KeyExpr {
  let s = expr.trim();
  if (s.startsWith('[')) {
    const end = s.indexOf(']');
    if (end < 0) throw new DescriptorError('syntax', 'key origin');
    if (!/^\[[0-9a-fA-F]{8}(\/\d+['hH]?)*\]$/.test(s.slice(0, end + 1))) throw new DescriptorError('syntax', 'key origin');
    s = s.slice(end + 1);
  }
  if (/^[0-9a-fA-F]+$/.test(s)) {
    if (s.length % 2) throw new DescriptorError('bad-key', 'key');
    const b = hex.decode(s.toLowerCase());
    const ok =
      (b.length === 33 && (b[0] === 2 || b[0] === 3)) || (b.length === 65 && b[0] === 4) || (ctx.xonlyOk && b.length === 32);
    if (!ok) throw new DescriptorError('bad-key', 'key');
    if (ctx.compressedOnly && b.length === 65) throw new DescriptorError('uncompressed-key', 'uncompressed keys are not allowed in SegWit scripts');
    return { kind: 'const', pubkey: b };
  }
  const [base, ...rest] = s.split('/');
  if (!base || !looksLikeXpub(base)) throw new DescriptorError('bad-key', 'key');
  let ek;
  try {
    ek = parseExtendedKey(base);
  } catch {
    throw new DescriptorError('bad-key', 'key'); // never echo the decoder's message: it can quote the input
  }
  let wildcard = false;
  if (rest.length && (rest[rest.length - 1] === '*' || /^\*['hH]$/.test(rest[rest.length - 1]!))) {
    if (rest[rest.length - 1] !== '*') throw new DescriptorError('hardened-after-xpub', '*h');
    wildcard = true;
    rest.pop();
  }
  return { kind: 'hd', hd: ek.hd, steps: rest.map(parseStep), wildcard, network: ek.network };
}

function parseNode(s: string, depth: number, parent: string | null): DescNode {
  const m = /^([a-z]+)\((.*)\)$/s.exec(s.trim());
  if (!m) throw new DescriptorError('syntax', 'expression');
  const fn = m[1]!;
  const args = m[2]!;
  switch (fn) {
    case 'pk':
    case 'pkh':
      return { t: fn, key: parseKey(args, { xonlyOk: false, compressedOnly: parent === 'wsh' }) };
    case 'wpkh':
      if (parent && parent !== 'sh') throw new DescriptorError('unsupported', `wpkh inside ${parent}`);
      return { t: 'wpkh', key: parseKey(args, { xonlyOk: false, compressedOnly: true }) };
    case 'tr': {
      if (parent) throw new DescriptorError('unsupported', 'tr must be top level');
      const parts = splitTopLevel(args);
      if (parts.length > 1) throw new DescriptorError('unsupported', 'tr() with a script tree: export a descriptor of the key path only, or use an address list');
      return { t: 'tr', key: parseKey(parts[0]!, { xonlyOk: true, compressedOnly: true }) };
    }
    case 'multi':
    case 'sortedmulti': {
      const [k, ...keys] = splitTopLevel(args);
      if (!/^[1-9]\d{0,2}$/.test(k ?? '')) throw new DescriptorError('syntax', 'multisig threshold');
      const kn = Number(k);
      if (kn > keys.length) throw new DescriptorError('syntax', 'multisig threshold');
      // 15 keys is the P2SH script-size limit; the script builder Keel uses supports 16 at most (17 to 20 are valid on chain but not derivable here).
      const maxKeys = parent === 'sh' ? 15 : 16;
      if (keys.length > maxKeys) throw new DescriptorError('too-many-keys', `multisig has more than ${maxKeys} keys`);
      return { t: fn, k: kn, keys: keys.map((x) => parseKey(x, { xonlyOk: false, compressedOnly: parent === 'wsh' })) };
    }
    case 'sh':
      if (parent) throw new DescriptorError('unsupported', 'nested sh');
      return { t: 'sh', inner: parseNode(args, depth + 1, 'sh') };
    case 'wsh':
      if (parent && parent !== 'sh') throw new DescriptorError('unsupported', `wsh inside ${parent}`);
      return { t: 'wsh', inner: parseNode(args, depth + 1, 'wsh') };
    case 'addr': {
      if (parent) throw new DescriptorError('unsupported', 'nested addr');
      const network = addressNetwork(args);
      if (!network) throw new DescriptorError('syntax', 'address');
      return { t: 'addr', script: addressToScript(args, network), network };
    }
    case 'raw':
      if (parent) throw new DescriptorError('unsupported', 'nested raw');
      if (!/^([0-9a-fA-F]{2})+$/.test(args)) throw new DescriptorError('syntax', 'raw hex');
      return { t: 'raw', script: hex.decode(args.toLowerCase()) };
    default:
      throw new DescriptorError('unsupported', 'function');
  }
}

function keysOf(n: DescNode): KeyExpr[] {
  switch (n.t) {
    case 'pk':
    case 'pkh':
    case 'wpkh':
    case 'tr':
      return [n.key];
    case 'multi':
    case 'sortedmulti':
      return n.keys;
    case 'sh':
    case 'wsh':
      return keysOf(n.inner);
    default:
      return [];
  }
}

export function looksLikeDescriptor(line: string): boolean {
  return /^(sh|wsh|wpkh|pkh|pk|tr|multi|sortedmulti|addr|raw|combo|rawtr)\(/.test(line.trim());
}

export function parseDescriptor(text: string): Descriptor {
  let s = text.trim();
  const hashAt = s.lastIndexOf('#');
  if (hashAt >= 0) {
    const body = s.slice(0, hashAt);
    const sum = s.slice(hashAt + 1);
    if (descriptorChecksum(body) !== sum) throw new DescriptorError('checksum');
    s = body;
  }
  s = s.replace(/\s+/g, '');
  const node = parseNode(s, 0, null);
  const keys = keysOf(node);
  let chains = 1;
  let chainLabels = [0];
  let ranged = false;
  let multipath = false;
  let network: Network | undefined = node.t === 'addr' ? node.network : undefined;
  for (const k of keys) {
    if (k.kind !== 'hd') continue;
    if (network && network !== k.network && !(network !== 'mainnet' && k.network !== 'mainnet'))
      throw new DescriptorError('network-mismatch');
    network = network ?? k.network;
    if (k.wildcard) ranged = true;
    const alts = k.steps.filter((x): x is { alt: number[] } => typeof x !== 'number');
    if (alts.length > 1) throw new DescriptorError('syntax', 'more than one <a;b> step');
    if (alts.length === 1) {
      if (chains !== 1 && chains !== alts[0]!.alt.length) throw new DescriptorError('multipath-mismatch');
      multipath = true;
      chains = alts[0]!.alt.length;
      chainLabels = alts[0]!.alt;
    } else if (k.wildcard && chains === 1 && k.steps.length > 0) {
      chainLabels = [k.steps[k.steps.length - 1] as number];
    }
  }
  if (keys.some((k) => k.kind === 'hd' && k.wildcard) && keys.some((k) => k.kind === 'hd' && !k.wildcard))
    throw new DescriptorError('syntax', 'mixed ranged and unranged keys');
  const d: Descriptor = { source: text.trim(), node, network, chains, chainLabels, multipath, ranged };
  // Derive one script now, so a key the script builder rejects (not on the curve, ...) is a parse error, not a crash mid-scan.
  deriveScript(d, 0, 0, 'mainnet');
  return d;
}

// ---- derivation ---------------------------------------------------------

function resolveKey(k: KeyExpr, chain: number, index: number): Uint8Array {
  if (k.kind === 'const') return k.pubkey;
  let hd = k.hd;
  for (const step of k.steps) {
    const i = typeof step === 'number' ? step : step.alt[chain];
    if (i === undefined) throw new DescriptorError('multipath-mismatch');
    hd = hd.deriveChild(i);
  }
  if (k.wildcard) hd = hd.deriveChild(index);
  if (!hd.publicKey) throw new DescriptorError('bad-key');
  return hd.publicKey;
}

type Payment = { type: string; script: Uint8Array; address?: string };

function compile(n: DescNode, chain: number, index: number, net: ReturnType<typeof btcNetwork>): Payment {
  switch (n.t) {
    case 'pk':
      return p2pk(resolveKey(n.key, chain, index), net) as Payment;
    case 'pkh':
      return p2pkh(resolveKey(n.key, chain, index), net) as Payment;
    case 'wpkh':
      return p2wpkh(resolveKey(n.key, chain, index), net) as Payment;
    case 'tr': {
      const pk = resolveKey(n.key, chain, index);
      return p2tr(pk.length === 33 ? pk.slice(1) : pk, undefined, net) as Payment;
    }
    case 'multi':
    case 'sortedmulti': {
      const pubs = n.keys.map((k) => resolveKey(k, chain, index));
      if (n.t === 'sortedmulti') pubs.sort((a, b) => (hex.encode(a) < hex.encode(b) ? -1 : 1));
      return p2ms(n.k, pubs, true) as Payment;
    }
    case 'sh':
      return p2sh(compile(n.inner, chain, index, net) as never, net) as Payment;
    case 'wsh':
      return p2wsh(compile(n.inner, chain, index, net) as never, net) as Payment;
    case 'addr':
    case 'raw':
      return { type: 'raw', script: n.script };
  }
}

function kindOf(n: DescNode, script: Uint8Array): ScriptKind {
  if (n.t === 'sh' && n.inner.t === 'wpkh') return 'p2sh-p2wpkh';
  if (n.t === 'sh' && n.inner.t === 'wsh') return 'p2sh-p2wsh';
  return kindOfScript(script);
}

export function deriveScript(d: Descriptor, chain: number, index: number, network: Network): DerivedScript {
  try {
    const net = btcNetwork(network);
    const pay = compile(d.node, chain, index, net);
    const kind = kindOf(d.node, pay.script);
    const address = pay.address ?? (kind === 'p2pk' || kind === 'p2ms' ? undefined : scriptToAddress(pay.script, network));
    const single = d.node.t === 'sh' ? d.node.inner : d.node;
    const pubkey = single.t === 'pkh' || single.t === 'wpkh' ? resolveKey(single.key, chain, index) : undefined;
    return { script: pay.script, kind, address, pubkey };
  } catch (e) {
    if (e instanceof DescriptorError) throw e;
    // Library messages can quote the input: replace them with a fixed phrase.
    throw new DescriptorError('bad-key', 'could not derive a script from these keys');
  }
}
