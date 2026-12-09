import { createBase58check } from '@scure/base';
import { sha256 } from '@noble/hashes/sha2.js';
import { HDKey } from '@scure/bip32';
import type { Network, ScriptKind } from './types.ts';

const b58c = createBase58check(sha256);

export const MAINNET_VERSIONS = { private: 0x0488ade4, public: 0x0488b21e };
export const TESTNET_VERSIONS = { private: 0x04358394, public: 0x043587cf };

interface XpubVersion {
  prefix: string;
  version: number;
  testnet: boolean;
  /** Script kind implied by SLIP-132, or 'ambiguous' for xpub/tpub, 'multisig' for Y/Z/U/V. */
  implies: ScriptKind | 'ambiguous' | 'multisig';
}

const VERSIONS: XpubVersion[] = [
  { prefix: 'xpub', version: 0x0488b21e, testnet: false, implies: 'ambiguous' },
  { prefix: 'ypub', version: 0x049d7cb2, testnet: false, implies: 'p2sh-p2wpkh' },
  { prefix: 'zpub', version: 0x04b24746, testnet: false, implies: 'p2wpkh' },
  { prefix: 'Ypub', version: 0x0295b43f, testnet: false, implies: 'multisig' },
  { prefix: 'Zpub', version: 0x02aa7ed3, testnet: false, implies: 'multisig' },
  { prefix: 'tpub', version: 0x043587cf, testnet: true, implies: 'ambiguous' },
  { prefix: 'upub', version: 0x044a5262, testnet: true, implies: 'p2sh-p2wpkh' },
  { prefix: 'vpub', version: 0x045f1cf6, testnet: true, implies: 'p2wpkh' },
  { prefix: 'Upub', version: 0x024289ef, testnet: true, implies: 'multisig' },
  { prefix: 'Vpub', version: 0x02575483, testnet: true, implies: 'multisig' },
];

export interface ExtendedKey {
  hd: HDKey;
  network: Network;
  prefix: string;
  implies: XpubVersion['implies'];
  /** The key re-encoded as plain xpub/tpub, for use in descriptors. */
  normalized: string;
}

export function looksLikeXpub(token: string): boolean {
  return VERSIONS.some((v) => token.startsWith(v.prefix)) && token.length >= 100 && token.length <= 120;
}

/** Decode any SLIP-132 public extended key. Throws on bad checksum or unknown version. */
export function parseExtendedKey(token: string, network?: Network): ExtendedKey {
  const payload = b58c.decode(token.trim());
  if (payload.length !== 78) throw new Error('bad-length');
  const version = ((payload[0]! << 24) | (payload[1]! << 16) | (payload[2]! << 8) | payload[3]!) >>> 0;
  const v = VERSIONS.find((x) => x.version === version);
  if (!v) throw new Error('unknown-version');
  const target = v.testnet ? TESTNET_VERSIONS.public : MAINNET_VERSIONS.public;
  const p = payload.slice();
  p[0] = (target >>> 24) & 0xff;
  p[1] = (target >>> 16) & 0xff;
  p[2] = (target >>> 8) & 0xff;
  p[3] = target & 0xff;
  const normalized = b58c.encode(p);
  const hd = HDKey.fromExtendedKey(normalized, v.testnet ? TESTNET_VERSIONS : MAINNET_VERSIONS);
  const net: Network = v.testnet ? (network && network !== 'mainnet' ? network : 'testnet') : 'mainnet';
  return { hd, network: net, prefix: v.prefix, implies: v.implies, normalized };
}
