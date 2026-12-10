import { DescriptorError, looksLikeDescriptor, parseDescriptor, type Descriptor } from './descriptor.ts';
import { addressNetwork, addressToScript, kindOfScript } from './script.ts';
import { detectSecret, type SecretKind } from './secrets.ts';
import { hex } from '@scure/base';
import type { Network, ScriptKind } from './types.ts';
import { looksLikeXpub, parseExtendedKey, type ExtendedKey } from './xpub.ts';

export interface Outpoint {
  txid: string;
  vout: number;
}

export interface OfflineUtxo extends Outpoint {
  value: number;
  scriptHex: string;
  kind: ScriptKind;
  address?: string;
}

export type ParseErrorCode =
  | 'unrecognized'
  | 'mixed-networks'
  | 'multisig-xpub'
  | 'bad-xpub'
  | 'raw-pubkey'
  | 'descriptor'
  | 'uncompressed-key'
  | 'too-many-keys'
  | 'too-many'
  | 'bad-json';

export type ParsedInput =
  | { type: 'empty' }
  | { type: 'secret'; secret: SecretKind }
  | { type: 'error'; code: ParseErrorCode; detail?: string }
  | {
      type: 'items';
      network: Network;
      addresses: string[];
      outpoints: Outpoint[];
      /**
       * Tokens that were not addresses or outpoints. UIs MUST show only the count, never the
       * tokens: an ignored token could be a fragment of a secret.
       */
      ignored: string[];
    }
  | { type: 'xpub'; network: Network; key: ExtendedKey }
  | { type: 'descriptors'; network: Network; descriptors: Descriptor[] }
  | { type: 'listunspent'; network: Network; utxos: OfflineUtxo[] };

export const MAX_ITEMS = 2000;

const isFamily = (a: Network, b: Network) => a === b || (a !== 'mainnet' && b !== 'mainnet');

function parseDescriptors(lines: string[]): ParsedInput {
  const descriptors: Descriptor[] = [];
  for (const line of lines) {
    try {
      descriptors.push(parseDescriptor(line));
    } catch (e) {
      // DescriptorError details are fixed phrases; anything else could quote the input.
      if (e instanceof DescriptorError) {
        if (e.code === 'uncompressed-key' || e.code === 'too-many-keys') return { type: 'error', code: e.code };
        return { type: 'error', code: 'descriptor', detail: e.message };
      }
      return { type: 'error', code: 'descriptor', detail: 'syntax' };
    }
  }
  const nets = [...new Set(descriptors.map((d) => d.network).filter((n): n is Network => !!n))];
  if (nets.length > 1 && !nets.every((n) => isFamily(n, nets[0]!))) return { type: 'error', code: 'mixed-networks' };
  // de-duplicate identical descriptors (Core exports may repeat)
  const seen = new Set<string>();
  const unique = descriptors.filter((d) => (seen.has(d.source) ? false : (seen.add(d.source), true)));
  return { type: 'descriptors', network: nets[0] ?? 'mainnet', descriptors: unique };
}

function parseJson(text: string): ParsedInput | undefined {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (data && typeof data === 'object' && 'result' in data) data = (data as { result: unknown }).result;
  // Bitcoin Core `listdescriptors`
  if (data && typeof data === 'object' && Array.isArray((data as { descriptors?: unknown }).descriptors)) {
    const descs = (data as { descriptors: { desc?: string }[] }).descriptors.map((d) => d.desc).filter(Boolean) as string[];
    if (!descs.length) return { type: 'error', code: 'bad-json' };
    return parseDescriptors(descs);
  }
  // Bitcoin Core `listunspent`
  if (Array.isArray(data)) {
    const utxos: OfflineUtxo[] = [];
    let network: Network | undefined;
    for (const e of data as Record<string, unknown>[]) {
      if (typeof e?.txid !== 'string' || typeof e.vout !== 'number' || typeof e.scriptPubKey !== 'string')
        return { type: 'error', code: 'bad-json' };
      const amount = typeof e.amount === 'number' ? e.amount : Number(e.amount);
      if (
        !/^[0-9a-fA-F]{64}$/.test(e.txid) ||
        !Number.isInteger(e.vout) ||
        e.vout < 0 ||
        !/^([0-9a-fA-F]{2})+$/.test(e.scriptPubKey) ||
        !Number.isFinite(amount) ||
        amount < 0
      )
        return { type: 'error', code: 'bad-json' };
      const scriptHex = e.scriptPubKey.toLowerCase();
      let kind = kindOfScript(hex.decode(scriptHex));
      const desc = typeof e.desc === 'string' ? e.desc : '';
      if (kind === 'p2sh' && desc.startsWith('sh(wpkh(')) kind = 'p2sh-p2wpkh';
      if (kind === 'p2sh' && desc.startsWith('sh(wsh(')) kind = 'p2sh-p2wsh';
      const address = typeof e.address === 'string' ? e.address : undefined;
      if (address) {
        const n = addressNetwork(address);
        if (n && network && !isFamily(n, network)) return { type: 'error', code: 'mixed-networks' };
        network = network ?? n;
      }
      utxos.push({ txid: e.txid, vout: e.vout, value: Math.round(amount * 1e8), scriptHex, kind, address });
    }
    if (utxos.length > MAX_ITEMS) return { type: 'error', code: 'too-many' };
    return { type: 'listunspent', network: network ?? 'mainnet', utxos };
  }
  return { type: 'error', code: 'bad-json' };
}

/**
 * Work out what the user pasted. Never throws. Secrets are detected first and the
 * caller must discard the text when `type === 'secret'`.
 */
export function parseInput(text: string): ParsedInput {
  try {
    return parseInputUnsafe(text);
  } catch {
    // Never throw, and never put the underlying message (it may quote the input) in the result.
    return { type: 'error', code: 'unrecognized' };
  }
}

function parseInputUnsafe(text: string): ParsedInput {
  const t = text.trim();
  if (!t) return { type: 'empty' };
  const secret = detectSecret(t);
  if (secret) return { type: 'secret', secret };

  if (t.startsWith('{') || t.startsWith('[')) {
    const j = parseJson(t);
    if (j) return j;
  }

  const lines = t
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  if (lines.some(looksLikeDescriptor)) {
    if (!lines.every(looksLikeDescriptor)) return { type: 'error', code: 'descriptor', detail: 'mixed' };
    return parseDescriptors(lines);
  }

  const tokens = t.split(/[\s,;"'|]+/).filter(Boolean);
  if (tokens.length === 1 && looksLikeXpub(tokens[0]!)) {
    try {
      const key = parseExtendedKey(tokens[0]!);
      if (key.implies === 'multisig') return { type: 'error', code: 'multisig-xpub' };
      return { type: 'xpub', network: key.network, key };
    } catch {
      return { type: 'error', code: 'bad-xpub' };
    }
  }

  const addresses: string[] = [];
  const outpoints: Outpoint[] = [];
  const ignored: string[] = [];
  let network: Network | undefined;
  const seen = new Set<string>();
  for (const raw of tokens) {
    const tok = raw.replace(/^bitcoin:/i, '').replace(/\?.*$/, '');
    const op = /^([0-9a-fA-F]{64}):(\d{1,6})$/.exec(tok);
    if (op) {
      const key = `${op[1]!.toLowerCase()}:${op[2]}`;
      if (!seen.has(key)) {
        seen.add(key);
        outpoints.push({ txid: op[1]!.toLowerCase(), vout: Number(op[2]) });
      }
      continue;
    }
    const n = addressNetwork(tok);
    if (!n) {
      // A bare public key is not an address: say so (never echo it) and point to descriptors.
      if (/^(0[23][0-9a-fA-F]{64}|04[0-9a-fA-F]{128})$/.test(tok)) return { type: 'error', code: 'raw-pubkey' };
      if (looksLikeXpub(tok)) return { type: 'error', code: 'unrecognized', detail: 'one-xpub-at-a-time' };
      ignored.push(tok);
      continue;
    }
    if (network && !isFamily(network, n)) return { type: 'error', code: 'mixed-networks' };
    network = network ?? n;
    // normalise bech32 case so duplicates collapse
    const norm = /^(bc1|tb1|bcrt1)/i.test(tok) ? tok.toLowerCase() : tok;
    if (!seen.has(norm)) {
      seen.add(norm);
      addresses.push(norm);
    }
  }
  if (addresses.length + outpoints.length > MAX_ITEMS) return { type: 'error', code: 'too-many' };
  if (!addresses.length && !outpoints.length) return { type: 'error', code: 'unrecognized' };
  return { type: 'items', network: network ?? 'mainnet', addresses, outpoints, ignored };
}

export { addressToScript };
