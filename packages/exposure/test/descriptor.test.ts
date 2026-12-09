import { describe, expect, it } from 'vitest';
import { chainLabelName, descriptorsForXpub, deriveScript, parseDescriptor, parseExtendedKey } from '../src/index.ts';

const ZPUB84 = 'zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs';
const XPUB44 = 'xpub6BosfCnifzxcFwrSzQiqu2DBVTshkCXacvNsWGYJVVhhawA7d4R5WSWGFNbi8Aw6ZRc1brxMyWMzG3DSSSSoekkudhUd9yLb6qx39T9nMdj';
const XPUB86 = 'xpub6BgBgsespWvERF3LHQu6CnqdvfEvtMcQjYrcRzx53QJjSxarj2afYWcLteoGVky7D3UKDP9QyrLprQ3VCECoY49yfdDEHGCtMMj92pReUsQ';
const C1 = '02f9308a019258c31049344f85f89d5229b531c845836f99b08601f113bce036f9';
const C2 = '03a0434d9e47f3c86235477c7b1ae6ae5d3442d49b1943c2b752a68e2a47e247c7';
const U = '0479be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8';

describe('descriptor validation', () => {
  it('rejects uncompressed keys in SegWit scripts, accepts them in legacy ones', () => {
    for (const d of [`wpkh(${U})`, `sh(wpkh(${U}))`, `wsh(pk(${U}))`, `wsh(multi(1,${U},${C1}))`, `sh(wsh(multi(1,${C1},${U})))`])
      expect(() => parseDescriptor(d), d).toThrow(/uncompressed/);
    expect(() => parseDescriptor(`pkh(${U})`)).not.toThrow();
    expect(() => parseDescriptor(`sh(multi(1,${U},${C1}))`)).not.toThrow();
  });
  it('rejects duplicate multipath values', () => {
    expect(() => parseDescriptor(`wpkh(${ZPUB84}/<0;0>/*)`)).toThrow(/duplicate/);
    expect(() => parseDescriptor(`wpkh(${ZPUB84}/<0;1;1>/*)`)).toThrow(/duplicate/);
    expect(() => parseDescriptor(`wpkh(${ZPUB84}/<0;1>/*)`)).not.toThrow();
  });
  it('limits multisig sizes: 15 keys in sh, 20 in wsh', () => {
    const keys = (n: number) => Array.from({ length: n }, () => C1).join(',');
    expect(() => parseDescriptor(`sh(multi(2,${keys(15)}))`)).not.toThrow();
    expect(() => parseDescriptor(`sh(multi(2,${keys(16)}))`)).toThrow(/more than 15/);
    expect(() => parseDescriptor(`wsh(multi(2,${keys(20)}))`)).not.toThrow();
    expect(() => parseDescriptor(`wsh(multi(2,${keys(21)}))`)).toThrow(/more than 20/);
    expect(() => parseDescriptor(`sh(wsh(multi(2,${keys(20)})))`)).not.toThrow();
  });
  it('validates key origins', () => {
    expect(() => parseDescriptor(`wpkh([d34db33f/84h/0h/0']${ZPUB84}/0/*)`)).not.toThrow();
    expect(() => parseDescriptor(`wpkh([d34db33f]${ZPUB84}/0/*)`)).not.toThrow();
    for (const o of ['[d34db3/84h]', '[d34db33f/84x]', '[zzzzzzzz/84h]', '[d34db33f//84h]', '[d34db33f/84h/]', '[/84h]'])
      expect(() => parseDescriptor(`wpkh(${o}${ZPUB84}/0/*)`), o).toThrow(/key origin/);
  });
  it('rejects leading zeros and odd multisig thresholds', () => {
    expect(() => parseDescriptor(`wsh(multi(01,${C1},${C2}))`)).toThrow(/threshold/);
    expect(() => parseDescriptor(`wsh(multi(0,${C1},${C2}))`)).toThrow(/threshold/);
    expect(() => parseDescriptor(`wsh(multi(3,${C1},${C2}))`)).toThrow(/threshold/);
    expect(() => parseDescriptor(`wsh(multi(+1,${C1},${C2}))`)).toThrow(/threshold/);
    expect(() => parseDescriptor(`wsh(multi(2,${C1},${C2}))`)).not.toThrow();
  });
  it('labels chains: receive/change only for exactly <0;1> or a plain 0 / 1 step', () => {
    const name = (s: string) => {
      const d = parseDescriptor(s);
      return d.chainLabels.map((_, c) => chainLabelName(d, c));
    };
    expect(name(`wpkh(${ZPUB84}/<0;1>/*)`)).toEqual(['receive', 'change']);
    expect(name(`wpkh(${ZPUB84}/<1;0>/*)`)).toEqual(['1', '0']);
    expect(name(`wpkh(${ZPUB84}/<2;3>/*)`)).toEqual(['2', '3']);
    expect(name(`wpkh(${ZPUB84}/<0;1;2>/*)`)).toEqual(['0', '1', '2']);
    expect(name(`wpkh(${ZPUB84}/0/*)`)).toEqual(['receive']);
    expect(name(`wpkh(${ZPUB84}/1/*)`)).toEqual(['change']);
    expect(name(`wpkh(${ZPUB84}/7/*)`)).toEqual(['7']);
  });
  it('still refuses tr() with a script tree', () => {
    expect(() => parseDescriptor(`tr(${XPUB86}/0/*,pk(${XPUB44}/0/*))`)).toThrow(/script tree/);
  });
});

describe('derivation carries the public key', () => {
  it('for single-key scripts only', () => {
    const [p2wpkh] = descriptorsForXpub(parseExtendedKey(ZPUB84), ['p2wpkh']);
    expect(deriveScript(p2wpkh!, 0, 0, 'mainnet').pubkey).toHaveLength(33);
    const [p2sh] = descriptorsForXpub(parseExtendedKey(XPUB44), ['p2sh-p2wpkh']);
    expect(deriveScript(p2sh!, 0, 0, 'mainnet').pubkey).toHaveLength(33);
    const [tr] = descriptorsForXpub(parseExtendedKey(XPUB86), ['p2tr']);
    expect(deriveScript(tr!, 0, 0, 'mainnet').pubkey).toBeUndefined();
    expect(deriveScript(parseDescriptor(`wsh(multi(1,${C1},${C2}))`), 0, 0, 'mainnet').pubkey).toBeUndefined();
  });
});
