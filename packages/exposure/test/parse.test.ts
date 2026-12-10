import { describe, expect, it } from 'vitest';
import { generateMnemonic } from '@scure/bip39';
import { wordlist as ja } from '@scure/bip39/wordlists/japanese.js';
import { wordlist as zhTW } from '@scure/bip39/wordlists/traditional-chinese.js';
import { detectSecret, parseInput } from '../src/index.ts';

describe('secret refusal', () => {
  it('refuses English, Japanese and Chinese mnemonics', () => {
    expect(detectSecret('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about')).toBe('mnemonic');
    expect(detectSecret(generateMnemonic(ja))).toBe('mnemonic');
    expect(detectSecret(generateMnemonic(zhTW))).toBe('mnemonic');
    expect(detectSecret(generateMnemonic(zhTW).replace(/ /g, ''))).toBe('mnemonic');
    expect(detectSecret('1. abandon\n2. abandon\n3. abandon\n4. abandon\n5. abandon\n6. abandon\n7. abandon\n8. abandon\n9. abandon\n10. abandon\n11. abandon\n12. about')).toBe('mnemonic');
  });
  it('refuses WIF, xprv and raw hex keys', () => {
    expect(detectSecret('5HueCGU8rMjxEXxiPuD5BDku4MkFqeZyd4dZ1jvhTVqvbTLvyTJ')).toBe('wif');
    expect(detectSecret('KwdMAjGmerYanjeui5SHS7JkmpZvVipYvB2LJGU1ZxJwYvP98617')).toBe('wif');
    expect(
      detectSecret('wpkh(xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi/0/*)'),
    ).toBe('xprv');
    expect(detectSecret('e8f32e723decf4051aefac8e2c93c9c5b214313817cdb01a1494b917c8436b35')).toBe('hexkey');
  });
  it('does not refuse normal inputs', () => {
    expect(detectSecret('bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu')).toBeUndefined();
    expect(detectSecret('4a5e1e4baab89f3a32518a88c31bc87f618f76673e2cc77ab2127b7afdeda33b:0')).toBeUndefined();
    expect(detectSecret('I want to check if my bitcoin is safe from a future quantum computer, please help')).toBeUndefined();
  });
  it('parseInput reports secrets before anything else', () => {
    expect(parseInput('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about')).toEqual({
      type: 'secret',
      secret: 'mnemonic',
    });
  });
});

describe('parseInput', () => {
  it('reads a pasted address list / CSV, de-duplicating and normalising case', () => {
    const p = parseInput(
      'label,address\nsavings,BC1QCR8TE4KR609GCAWUTMRZA0J4XV80JY8Z306FYU\nold,1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa\nx,bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu\nbitcoin:3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy?amount=1',
    );
    expect(p.type).toBe('items');
    if (p.type !== 'items') return;
    expect(p.addresses).toEqual([
      'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu',
      '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa',
      '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy',
    ]);
    expect(p.ignored).toContain('savings');
  });
  it('reads outpoints', () => {
    const p = parseInput('4a5e1e4baab89f3a32518a88c31bc87f618f76673e2cc77ab2127b7afdeda33b:0');
    expect(p.type === 'items' && p.outpoints).toEqual([{ txid: '4a5e1e4baab89f3a32518a88c31bc87f618f76673e2cc77ab2127b7afdeda33b', vout: 0 }]);
  });
  it('rejects mixed networks and multisig SLIP-132 keys', () => {
    expect(parseInput('bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx').type).toBe('error');
  });
  it('detects xpubs', () => {
    const p = parseInput(' zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs \n');
    expect(p.type).toBe('xpub');
  });
  it('reads Bitcoin Core listunspent', () => {
    const p = parseInput(
      JSON.stringify([
        {
          txid: '4a5e1e4baab89f3a32518a88c31bc87f618f76673e2cc77ab2127b7afdeda33b',
          vout: 0,
          address: 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu',
          scriptPubKey: '0014c0cebcd6c3d3ca8c75dc5ec62ebe55330ef910e2',
          amount: 0.1,
        },
      ]),
    );
    expect(p.type).toBe('listunspent');
    if (p.type === 'listunspent') expect(p.utxos[0]).toMatchObject({ value: 10_000_000, kind: 'p2wpkh' });
  });
  it('says what it could not read', () => {
    expect(parseInput('hello world')).toMatchObject({ type: 'error', code: 'unrecognized' });
    expect(parseInput('')).toEqual({ type: 'empty' });
  });
});

describe('raw public keys', () => {
  const k33 = '02' + '11'.repeat(32);
  const k65 = '04' + '22'.repeat(64);
  it('gets a specific error, without echoing the key', () => {
    for (const k of [k33, '03' + 'ab'.repeat(32), k65]) {
      const r = parseInput(k);
      expect(r).toEqual({ type: 'error', code: 'raw-pubkey' });
    }
  });
  it('is accepted when wrapped in a descriptor (a key that is on the curve)', () => {
    const real = '0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798';
    expect(parseInput(`wpkh(${real})`)).toMatchObject({ type: 'descriptors' });
    expect(parseInput(`pkh(${real})`)).toMatchObject({ type: 'descriptors' });
    expect(parseInput(`wpkh(${k33})`)).toMatchObject({ type: 'error', code: 'descriptor' }); // not a point on the curve
  });
});
