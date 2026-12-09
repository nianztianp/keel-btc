import { describe, expect, it } from 'vitest';
import { hex } from '@scure/base';
import { deriveScript, descriptorChecksum, descriptorsForXpub, parseDescriptor, parseExtendedKey, parseInput } from '../src/index.ts';

// Public test vectors from BIP-44/49/84/86 (mnemonic "abandon … about").
const XPUB44 = 'xpub6BosfCnifzxcFwrSzQiqu2DBVTshkCXacvNsWGYJVVhhawA7d4R5WSWGFNbi8Aw6ZRc1brxMyWMzG3DSSSSoekkudhUd9yLb6qx39T9nMdj';
const YPUB49 = 'ypub6Ww3ibxVfGzLrAH1PNcjyAWenMTbbAosGNB6VvmSEgytSER9azLDWCxoJwW7Ke7icmizBMXrzBx9979FfaHxHcrArf3zbeJJJUZPf663zsP';
const ZPUB84 = 'zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs';
const XPUB86 = 'xpub6BgBgsespWvERF3LHQu6CnqdvfEvtMcQjYrcRzx53QJjSxarj2afYWcLteoGVky7D3UKDP9QyrLprQ3VCECoY49yfdDEHGCtMMj92pReUsQ';

describe('derivation matches BIP test vectors', () => {
  it('BIP44 p2pkh', () => {
    const [d] = descriptorsForXpub(parseExtendedKey(XPUB44), ['p2pkh']);
    expect(deriveScript(d!, 0, 0, 'mainnet').address).toBe('1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA');
  });
  it('BIP49 p2sh-p2wpkh from ypub', () => {
    const [d] = descriptorsForXpub(parseExtendedKey(YPUB49), ['p2sh-p2wpkh']);
    const s = deriveScript(d!, 0, 0, 'mainnet');
    expect(s.address).toBe('37VucYSaXLCAsxYyAPfbSi9eh4iEcbShgf');
    expect(s.kind).toBe('p2sh-p2wpkh');
  });
  it('BIP84 p2wpkh receive and change', () => {
    const [d] = descriptorsForXpub(parseExtendedKey(ZPUB84), ['p2wpkh']);
    expect(deriveScript(d!, 0, 0, 'mainnet').address).toBe('bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu');
    expect(deriveScript(d!, 0, 1, 'mainnet').address).toBe('bc1qnjg0jd8228aq7egyzacy8cys3knf9xvrerkf9g');
    expect(deriveScript(d!, 1, 0, 'mainnet').address).toBe('bc1q8c6fshw2dlwun7ekn9qwf37cu2rn755upcp6el');
  });
  it('BIP86 p2tr', () => {
    const [d] = descriptorsForXpub(parseExtendedKey(XPUB86), ['p2tr']);
    const s = deriveScript(d!, 0, 0, 'mainnet');
    expect(s.address).toBe('bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr');
    expect(s.kind).toBe('p2tr');
    expect(deriveScript(d!, 1, 0, 'mainnet').address).toBe('bc1p3qkhfews2uk44qtvauqyr2ttdsw7svhkl9nkm9s9c3x4ax5h60wqwruhk7');
  });
});

describe('descriptors', () => {
  it('computes BIP-380 checksums', () => {
    expect(descriptorChecksum('raw(deadbeef)')).toBe('89f8spxm');
  });
  it('rejects a wrong checksum', () => {
    expect(() => parseDescriptor('raw(deadbeef)#89f8spxx')).toThrow(/checksum/);
  });
  it('accepts a correct checksum and key origins, and multipath', () => {
    const body = `wpkh([73c5da0a/84h/0h/0h]${ZPUB84.replace('zpub', 'zpub')}/<0;1>/*)`;
    // zpub inside a descriptor is tolerated and normalised
    const d = parseDescriptor(`${body}#${descriptorChecksum(body)}`);
    expect(d.chains).toBe(2);
    expect(d.ranged).toBe(true);
    expect(deriveScript(d, 1, 0, 'mainnet').address).toBe('bc1q8c6fshw2dlwun7ekn9qwf37cu2rn755upcp6el');
  });
  it('sortedmulti is order independent and differs from multi', () => {
    const k1 = '02f9308a019258c31049344f85f89d5229b531c845836f99b08601f113bce036f9';
    const k2 = '03a0434d9e47f3c86235477c7b1ae6ae5d3442d49b1943c2b752a68e2a47e247c7';
    const a = deriveScript(parseDescriptor(`wsh(sortedmulti(1,${k1},${k2}))`), 0, 0, 'mainnet');
    const b = deriveScript(parseDescriptor(`wsh(sortedmulti(1,${k2},${k1}))`), 0, 0, 'mainnet');
    const c = deriveScript(parseDescriptor(`wsh(multi(1,${k2},${k1}))`), 0, 0, 'mainnet');
    expect(hex.encode(a.script)).toBe(hex.encode(b.script));
    expect(hex.encode(a.script)).not.toBe(hex.encode(c.script));
    expect(a.kind).toBe('p2wsh');
    expect(deriveScript(parseDescriptor(`sh(wsh(multi(1,${k1},${k2})))`), 0, 0, 'mainnet').kind).toBe('p2sh-p2wsh');
  });
  it('refuses hardened steps after an xpub and tr script trees', () => {
    expect(() => parseDescriptor(`wpkh(${XPUB44}/0h/*)`)).toThrow(/hardened/);
    expect(() => parseDescriptor(`tr(${XPUB86}/0/*,pk(${XPUB44}/0/*))`)).toThrow(/script tree/);
  });
  it('parses a Bitcoin Core listdescriptors export', () => {
    const json = JSON.stringify({
      wallet_name: 'w',
      descriptors: [
        { desc: `wpkh(${XPUB86}/0/*)`, internal: false },
        { desc: `wpkh(${XPUB86}/1/*)`, internal: true },
      ],
    });
    const p = parseInput(json);
    expect(p.type).toBe('descriptors');
    if (p.type === 'descriptors') expect(p.descriptors.map((d) => d.chainLabels[0])).toEqual([0, 1]);
  });
});
