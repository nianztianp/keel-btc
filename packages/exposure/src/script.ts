import { sha256 } from '@noble/hashes/sha2.js';
import { hex } from '@scure/base';
import { Address, NETWORK, OutScript, TEST_NETWORK } from '@scure/btc-signer';
import type { Network, ScriptKind } from './types.ts';

type BtcNet = typeof NETWORK;

export const REGTEST_NETWORK: BtcNet = { ...TEST_NETWORK, bech32: 'bcrt' };

export function btcNetwork(network: Network): BtcNet {
  if (network === 'mainnet') return NETWORK;
  if (network === 'regtest') return REGTEST_NETWORK;
  return TEST_NETWORK;
}

/** Esplora/Electrum script hash: sha256(scriptPubKey), not reversed (Esplora REST). */
export function scriptHash(scriptHex: string): string {
  return hex.encode(sha256(hex.decode(scriptHex)));
}

/** Classify a raw scriptPubKey. */
export function kindOfScript(script: Uint8Array): ScriptKind {
  if (script.length > 0 && script[0] === 0x6a) return 'op_return';
  let decoded: { type: string } | undefined;
  try {
    decoded = OutScript.decode(script) as { type: string };
  } catch {
    return 'unknown';
  }
  switch (decoded.type) {
    case 'pk':
      return 'p2pk';
    case 'ms':
      return 'p2ms';
    case 'pkh':
      return 'p2pkh';
    case 'sh':
      return 'p2sh';
    case 'wpkh':
      return 'p2wpkh';
    case 'wsh':
      return 'p2wsh';
    case 'tr':
      return 'p2tr';
    case 'p2a':
      return 'p2a';
    default:
      return 'unknown';
  }
}

/** Which network an address belongs to, or undefined if it isn't one. */
export function addressNetwork(address: string): Network | undefined {
  const a = address.trim();
  const lower = a.toLowerCase();
  const tries: [Network, BtcNet][] = lower.startsWith('bcrt1')
    ? [['regtest', REGTEST_NETWORK]]
    : [
        ['mainnet', NETWORK],
        ['testnet', TEST_NETWORK],
      ];
  for (const [name, net] of tries) {
    try {
      Address(net).decode(a);
      return name;
    } catch {
      /* not this network */
    }
  }
  return undefined;
}

export function addressToScript(address: string, network: Network): Uint8Array {
  const net = btcNetwork(network);
  return OutScript.encode(Address(net).decode(address.trim()));
}

export function scriptToAddress(script: Uint8Array, network: Network): string | undefined {
  try {
    return Address(btcNetwork(network)).encode(OutScript.decode(script));
  } catch {
    return undefined;
  }
}
