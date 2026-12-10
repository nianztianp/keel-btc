import { describe, expect, it } from 'vitest';
import { sha256 } from '@noble/hashes/sha2.js';
import { generateMnemonic } from '@scure/bip39';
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
import { detectSecret, parseDescriptor, parseInput } from '../src/index.ts';
import { SLIP39_WORDS } from '../src/slip39.ts';

const SEED = 'abandon ability able about above absent absorb abstract absurd abuse access accident';
const XPRV = 'xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi';
const WIF = '5HueCGU8rMjxEXxiPuD5BDku4MkFqeZyd4dZ1jvhTVqvbTLvyTJ';
const WIFC = 'KwdMAjGmerYanjeui5SHS7JkmpZvVipYvB2LJGU1ZxJwYvP98617';
const HEX = 'e8f32e723decf4051aefac8e2c93c9c5b214313817cdb01a1494b917c8436b35';
const TXID = '4a5e1e4baab89f3a32518a88c31bc87f618f76673e2cc77ab2127b7afdeda33b';
const ADDR = 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu';

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function miniKey(len: 22 | 30): string {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  for (;;) {
    let k = 'S';
    while (k.length < len) k += B58[Math.floor(rnd() * 58)];
    if (sha256(new TextEncoder().encode(k + '?'))[0] === 0) return k;
  }
}

describe('secret refusal: bypass attempts', () => {
  it('refuses extended private keys even when the checksum is wrong, truncated or typo-ed', () => {
    expect(detectSecret(XPRV)).toBe('xprv');
    expect(detectSecret(XPRV.slice(0, -1) + 'A')).toBe('xprv'); // wrong checksum
    expect(detectSecret(XPRV.slice(0, -3))).toBe('xprv'); // truncated
    expect(detectSecret(XPRV.slice(0, 40) + '0' + XPRV.slice(41))).toBe('xprv'); // '0' is not base58
    expect(detectSecret(`wpkh([d34db33f/84h/0h/0h]${XPRV.replace('xprv', 'zprv')}/0/*)`)).toBe('xprv');
    expect(detectSecret(`key: "${XPRV}",`)).toBe('xprv');
  });
  it('refuses WIF keys with a bad checksum, and testnet WIF', () => {
    expect(detectSecret(WIF)).toBe('wif');
    expect(detectSecret(WIF.slice(0, -1) + (WIF.endsWith('y') ? 'z' : 'y'))).toBe('wif');
    expect(detectSecret(WIFC.slice(0, -2) + 'zz')).toBe('wif');
    expect(detectSecret('cNJFgo1driFnPcBdBX8BrJrpxchBWXwXCvNH5SoSkdcF6JXXwHMm')).toBe('wif');
    expect(detectSecret('92Pg46rUhgTT7romnV7iGW6W1gbGdeezqdbJCzShkCsYNzyyNcc')).toBe('wif');
  });
  it('refuses mini private keys (22 and 30 characters)', () => {
    expect(detectSecret(miniKey(22))).toBe('wif');
    expect(detectSecret(miniKey(30))).toBe('wif');
    expect(detectSecret(`my key is ${miniKey(22)} ok`)).toBe('wif');
  });
  it('refuses 64-hex alone, with 0x, and in plain text', () => {
    expect(detectSecret(HEX)).toBe('hexkey');
    expect(detectSecret('0x' + HEX)).toBe('hexkey');
    expect(detectSecret(`key=${HEX}`)).toBe('hexkey');
    expect(detectSecret(`${ADDR}\n${HEX}`)).toBe('hexkey');
  });
  it('refuses a seed with typos', () => {
    expect(detectSecret('abandn ability able abut above absent absorb abstract absurd abuse acess accident')).toBe('mnemonic');
    expect(detectSecret('abandon ability able about above absent abosrb abstract absurd abuse access xx')).toBe('mnemonic');
  });
  it.each([
    ['commas', SEED.replaceAll(' ', ',')],
    ['comma + space', SEED.replaceAll(' ', ', ')],
    ['newlines', SEED.replaceAll(' ', '\n')],
    ['dashes', SEED.replaceAll(' ', '-')],
    ['colons', SEED.replaceAll(' ', ':')],
    ['slashes', SEED.replaceAll(' ', '/')],
    ['dots', SEED.replaceAll(' ', '.')],
    ['pipes', SEED.replaceAll(' ', '|')],
    ['semicolons', SEED.replaceAll(' ', ';')],
    ['ideographic space', SEED.replaceAll(' ', '　')],
    ['"1." numbering', SEED.split(' ').map((w, i) => `${i + 1}. ${w}`).join('\n')],
    ['"1)" numbering', SEED.split(' ').map((w, i) => `${i + 1}) ${w}`).join(' ')],
    ['"1:" numbering', SEED.split(' ').map((w, i) => `${i + 1}: ${w}`).join('\n')],
    ['"1-" numbering', SEED.split(' ').map((w, i) => `${i + 1}- ${w}`).join('\n')],
    ['"01." numbering', SEED.split(' ').map((w, i) => `${String(i + 1).padStart(2, '0')}.${w}`).join('\n')],
    ['upper case', SEED.toUpperCase()],
    ['JSON array in a string', JSON.stringify(SEED.split(' '))],
  ])('refuses a seed separated by %s', (_n, text) => {
    expect(detectSecret(text)).toBe('mnemonic');
  });
  it.each([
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
  ])('refuses a %s seed', (_n, list) => {
    for (let i = 0; i < 5; i++) expect(detectSecret(generateMnemonic(list))).toBe('mnemonic');
  });
  it('refuses a Spanish/French seed typed without accents', () => {
    const strip = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '');
    for (const list of [spanish, french]) expect(detectSecret(strip(generateMnemonic(list)))).toBe('mnemonic');
  });
  it('refuses Chinese seeds written without spaces', () => {
    expect(detectSecret(generateMnemonic(zhCN).replaceAll(' ', ''))).toBe('mnemonic');
  });
  it('looks inside JSON, with the full detector', () => {
    expect(detectSecret(JSON.stringify({ note: SEED }))).toBe('mnemonic');
    expect(detectSecret(JSON.stringify({ label: HEX }))).toBe('hexkey');
    expect(detectSecret(JSON.stringify({ a: [{ b: { c: WIF } }] }))).toBe('wif');
    expect(detectSecret(JSON.stringify({ desc: `wpkh(${XPRV}/0/*)` }))).toBe('xprv');
    expect(detectSecret(JSON.stringify({ descriptors: [{ desc: `wpkh(${XPRV}/0/*)#abcd1234` }] }))).toBe('xprv');
    // a seed spread over several values, one word each
    expect(detectSecret(JSON.stringify(Object.fromEntries(SEED.split(' ').map((w, i) => [`w${i}`, w]))))).toBe('mnemonic');
    expect(detectSecret(JSON.stringify(SEED.split(' ')))).toBe('mnemonic');
    expect(detectSecret(`{"label": "${HEX}"`)).toBe('hexkey'); // broken JSON falls back to text
  });
  it('parseInput reports each kind and never echoes tokens', () => {
    expect(parseInput(XPRV.slice(0, -1) + 'A')).toEqual({ type: 'secret', secret: 'xprv' });
    expect(parseInput(HEX)).toEqual({ type: 'secret', secret: 'hexkey' });
    const e = parseInput('hunter2 correcthorse');
    expect(e).toEqual({ type: 'error', code: 'unrecognized' });
    const p = parseInput(`${ADDR} hunter2 correcthorse`);
    expect(p.type === 'items' && p.ignored.length).toBe(2); // UIs show this count only
  });
});

describe('secret refusal: no false positives', () => {
  it('accepts a CSV with English labels', () => {
    const csv = `label,address,note\nsavings account,${ADDR},my cold storage wallet\nold exchange deposit,1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa,first address ever\nbusiness,3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy,please check this one`;
    expect(detectSecret(csv)).toBeUndefined();
    expect(parseInput(csv).type).toBe('items');
  });
  it('accepts txid:vout lists', () => {
    const list = Array.from({ length: 30 }, (_, i) => `${TXID.slice(0, 60)}${String(i).padStart(4, '0')}:${i}`).join('\n');
    expect(detectSecret(list)).toBeUndefined();
    expect(parseInput(list).type).toBe('items');
  });
  it('accepts descriptors with x-only tr() keys and xpubs', () => {
    expect(detectSecret(`tr(${HEX})`)).toBeUndefined();
    expect(detectSecret(`tr(${HEX})#abcdefgh\nwpkh([d34db33f/84h/0h/0h]zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs/0/*)`)).toBeUndefined();
    expect(
      detectSecret(
        'tr([d34db33f/86h/0h/0h]xpub6BgBgsespWvERF3LHQu6CnqdvfEvtMcQjYrcRzx53QJjSxarj2afYWcLteoGVky7D3UKDP9QyrLprQ3VCECoY49yfdDEHGCtMMj92pReUsQ/<0;1>/*)',
      ),
    ).toBeUndefined();
  });
  it('accepts listunspent and listdescriptors JSON', () => {
    const lu = JSON.stringify(
      Array.from({ length: 12 }, (_, i) => ({
        txid: TXID.replace('4a', String(10 + i)),
        vout: i,
        address: ADDR,
        label: 'savings',
        scriptPubKey: '0014c0cebcd6c3d3ca8c75dc5ec62ebe55330ef910e2',
        amount: 0.1,
        confirmations: 120,
        spendable: true,
        solvable: true,
        desc: `wpkh([d34db33f/84h/0h/0h]03${HEX}/0/${i})#abcd1234`,
        safe: true,
      })),
    );
    expect(detectSecret(lu)).toBeUndefined();
    expect(parseInput(lu).type).toBe('listunspent');
    const ld = JSON.stringify({ wallet_name: 'w', descriptors: [{ desc: `tr(${HEX})#abcd1234`, timestamp: 0, active: true, internal: false, range: [0, 999], next: 0 }] });
    expect(detectSecret(ld)).toBeUndefined();
  });
  it('accepts ordinary English text', () => {
    const para =
      'I would like to check whether my bitcoin is safe from a future quantum computer. ' +
      'My brother told me that some wallets are more exposed than others, and I want to see which of my addresses ' +
      'have already shown their public key. Please tell me what to do next, and whether I should move my coins ' +
      'to a new wallet this year or wait until there is a better option. I only have a few addresses and a small balance.';
    expect(detectSecret(para)).toBeUndefined();
    expect(detectSecret('I want to check if my bitcoin is safe from a future quantum computer, please help')).toBeUndefined();
    expect(detectSecret('Please help me with my wallet and tell me the best way to check it before the end of the year')).toBeUndefined();
    expect(detectSecret('The quick brown fox jumps over the lazy dog and then goes home to rest for the night')).toBeUndefined();
  });
  it('accepts addresses, outpoints, and a long list of them', () => {
    expect(detectSecret(ADDR)).toBeUndefined();
    expect(detectSecret(`bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr\n${ADDR}\n1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa`)).toBeUndefined();
  });
});

const SEED12 = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
const ADDR2 = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
const SEED24 = generateMnemonic(english, 256);

describe('secret refusal: seed mixed with other content', () => {
  it('refuses a seed next to an address, on another line or the same line', () => {
    expect(detectSecret(`my seed: ${SEED12}\nmy address ${ADDR2}`)).toBe('mnemonic');
    expect(detectSecret(`${SEED12} ${ADDR2}`)).toBe('mnemonic');
    expect(parseInput(`my seed: ${SEED12}\nmy address ${ADDR2}`)).toEqual({ type: 'secret', secret: 'mnemonic' });
  });
  it('refuses 12 words plus 3 addresses and 24 words plus 5 addresses', () => {
    const addrs = [ADDR, ADDR2, '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa', '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy', 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4'];
    expect(detectSecret([...addrs.slice(0, 3), SEED12].join('\n'))).toBe('mnemonic');
    expect(detectSecret([SEED12, ...addrs.slice(0, 3)].join('\n'))).toBe('mnemonic');
    expect(detectSecret([...addrs, SEED24, ...addrs].join('\n'))).toBe('mnemonic');
    expect(detectSecret(`${addrs.join('\n')}\n${SEED24}`)).toBe('mnemonic');
  });
  it('refuses a seed with a typo that is surrounded by addresses', () => {
    const typo = SEED12.replace('sausage', 'sausagee');
    expect(detectSecret(`${ADDR}\n${ADDR2}\n${typo}\n${ADDR}\n${ADDR2}`)).toBe('mnemonic');
  });
  it('refuses a seed written one word per line between addresses', () => {
    const lines = SEED12.split(' ').join('\n');
    expect(detectSecret(`${ADDR}\n${lines}\n${ADDR2}\n${ADDR}`)).toBe('mnemonic');
  });
  it('refuses a Chinese seed without spaces on its own line', () => {
    const zh = generateMnemonic(zhTW).replaceAll(' ', '');
    expect(detectSecret(`${ADDR}\n${zh}\n${ADDR2}`)).toBe('mnemonic');
  });
  it('refuses SLIP-39 shares (20 and 33 words)', () => {
    const words = (n: number) => SLIP39_WORDS.split(' ').slice(100, 100 + n).join(' ');
    expect(detectSecret(words(20))).toBe('mnemonic');
    expect(detectSecret(`share 1: ${words(33)}\n${ADDR}`)).toBe('mnemonic');
  });
  it('still accepts address lists with labels, descriptors, listunspent and txid:vout lists', () => {
    const csv = ['label,address', `savings account,${ADDR}`, `old exchange deposit,${ADDR2}`, `cold storage wallet,1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa`, `business,3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy`].join('\n');
    expect(detectSecret(csv)).toBeUndefined();
    const prose = 'The bank said that the exchange will keep my cold wallet address on file, and that the first deposit should arrive before the end of the month. ' + ADDR;
    expect(detectSecret(prose)).toBeUndefined();
    const descs = `wpkh([d34db33f/84h/0h/0h]zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs/0/*)#abcd1234\ntr(${HEX})#abcd1234\nraw(${HEX})`;
    expect(detectSecret(descs)).toBeUndefined();
  });
});

describe('secret refusal: more shapes', () => {
  it('refuses a hex key inside a descriptor unless it is the tr() key or raw()', () => {
    expect(detectSecret(`wpkh(${HEX})`)).toBe('hexkey');
    expect(detectSecret(`pkh(${HEX})`)).toBe('hexkey');
    expect(detectSecret(`wsh(pk(${HEX}))`)).toBe('hexkey');
    expect(detectSecret(`tr(${HEX},${HEX})`)).toBe('hexkey');
    expect(detectSecret(`tr(${HEX})`)).toBeUndefined();
    expect(detectSecret(`tr([d34db33f/86h/0h/0h]${HEX})`)).toBeUndefined();
    expect(detectSecret(`raw(${HEX})`)).toBeUndefined();
  });
  it('refuses a 128-digit hex BIP-32 seed', () => {
    expect(detectSecret(HEX + HEX)).toBe('hexkey');
  });
  it('refuses an xprv split over lines or in groups, and a WIF split by spaces', () => {
    const groups = (s: string, n: number) => s.match(new RegExp(`.{1,${n}}`, 'g'))!;
    expect(detectSecret(groups(XPRV, 6).join(' '))).toBe('xprv');
    expect(detectSecret(groups(XPRV, 4).join('\n'))).toBe('xprv');
    expect(detectSecret(XPRV.slice(0, 50) + '\n' + XPRV.slice(50))).toBe('xprv');
    expect(detectSecret(groups(WIF, 5).join(' '))).toBe('wif');
    expect(detectSecret(groups(WIFC, 8).join('\n'))).toBe('wif');
  });
  it('a WIF split in groups of 4 is still a wif', () => {
    const groups = (s: string, n: number) => s.match(new RegExp(`.{1,${n}}`, 'g'))!;
    expect(detectSecret(groups(WIF, 4).join(' '))).toBe('wif');
  });
  it('a seed phrase next to an address is a mnemonic, not a rejoined wif', () => {
    const words = Array(23).fill('abandon').concat('art').join(' ');
    const input = `address,note\nbc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq,cold\n3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy,${words}`;
    expect(detectSecret(input)).toBe('mnemonic');
  });
});

describe('secret refusal: unspaced Japanese, numbered seeds, grouped hex', () => {
  const words = SEED.split(' ');
  it('refuses a Japanese seed with no separators at all, in hiragana or katakana', () => {
    for (const bits of [128, 256] as const) {
      const m = generateMnemonic(japanese, bits);
      const flat = m.replace(/[\s\u3000]/g, '');
      expect(detectSecret(flat)).toBe('mnemonic');
      const kata = flat.replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
      expect(detectSecret(kata)).toBe('mnemonic');
      expect(detectSecret(`seed: ${flat}\n${ADDR}`)).toBe('mnemonic');
      expect(parseInput(flat)).toEqual({ type: 'secret', secret: 'mnemonic' });
    }
  });
  it('does not flag ordinary Japanese text or short kana', () => {
    expect(detectSecret('これはひらがなのぶんしょうです。ビットコインのざんだかをかくにんします')).toBeUndefined();
    expect(detectSecret('ありがとうございます')).toBeUndefined();
  });
  it('refuses numbered seeds in the usual styles', () => {
    const styles: ((w: string, i: number) => string)[] = [
      (w, i) => `${i + 1}: ${w}`,
      (w, i) => `${i + 1}. ${w}`,
      (w, i) => `${i + 1}) ${w}`,
      (w, i) => `${i + 1} ${w}`,
      (w, i) => `${String(i + 1).padStart(2, '0')}-${w}`,
      (w, i) => `#${i + 1} ${w}`,
      (w, i) => `${i + 1}${w}`,
    ];
    for (const f of styles) {
      expect(detectSecret(words.map(f).join(' '))).toBe('mnemonic');
      expect(detectSecret(words.map(f).join('\n'))).toBe('mnemonic');
    }
  });
  it('refuses a 64-hex key split into groups by spaces, colons or dashes', () => {
    for (const n of [2, 4, 8, 16, 32]) {
      const groups = HEX.match(new RegExp(`.{${n}}`, 'g'))!;
      for (const sep of [' ', ':', '-', ' - ', '  ']) expect(detectSecret(groups.join(sep))).toBe('hexkey');
    }
    expect(detectSecret(`key: ${HEX.match(/.{8}/g)!.join(' ')} (backup)`)).toBe('hexkey');
    expect(detectSecret((HEX + HEX).match(/.{16}/g)!.join(' '))).toBe('hexkey'); // 128 digits
  });
  it('does not flag txids, outpoints, dates, addresses or descriptors', () => {
    expect(detectSecret(`${TXID}:0`)).toBeUndefined();
    expect(detectSecret(`${TXID}:0 ${TXID}:12`)).toBeUndefined();
    expect(detectSecret(`${TXID}:1 2024-01-15 ${ADDR}`)).toBeUndefined();
    expect(detectSecret(`${ADDR}\n${ADDR}`)).toBeUndefined();
    expect(detectSecret('wpkh([d34db33f/84h/0h/0h]xpub6BgBgsespWvERF3LHQu6CnqdvfEvtMcQjYrcRzx53QJjSxarj2afYWcLteoGVky7D3UKDP9QyrLprQ3VCECoY49yfdDEHGCtMMj92pReUsQ/0/*)')).toBeUndefined();
    expect(detectSecret('d34db33f 84 0 0')).toBeUndefined();
  });
});

describe('never echoes input fragments', () => {
  it('descriptor errors carry no part of the input', () => {
    const Z = 'zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs';
    const bad = [
      'wpkh(03abcdefSECRETFRAGMENT)',
      'wpkh(xpub6SECRETFRAGMENT' + 'x'.repeat(90) + '/0/*)',
      `wpkh(${Z}/FRAGMENT/*)`,
      `wpkh(${Z}/99999999999/*)`,
      `wpkh(${Z}/1h/*)`,
      'FRAGMENTfn(abc)',
      'unknownfn(FRAGMENT)',
      'wpkh(abcdef1)',
      'wpkh(0',
    ];
    for (const b of bad) {
      const r = parseInput(b);
      expect(r.type).toBe('error');
      expect(JSON.stringify(r)).not.toMatch(/FRAGMENT|SECRET|zpub6rFR|99999999999|abcdef/i);
      try {
        parseDescriptor(b);
      } catch (e) {
        expect((e as Error).message).not.toMatch(/FRAGMENT|SECRET|zpub6rFR|99999999999|abcdef/i);
      }
    }
  });
  it('a bad extended key reports no detail', () => {
    expect(parseInput('xpub' + 'A'.repeat(107))).toEqual({ type: 'error', code: 'bad-xpub' });
  });
});

describe('parseInput never throws', () => {
  it('handles listunspent entries with malformed hex or txid', () => {
    for (const e of [
      { txid: 'aa', vout: 0, scriptPubKey: 'zz', amount: 1 },
      { txid: 'aa'.repeat(32), vout: 0, scriptPubKey: 'abc', amount: 1 },
      { txid: 'aa'.repeat(32), vout: -1, scriptPubKey: '00', amount: 1 },
      { txid: 'aa'.repeat(32), vout: 0, scriptPubKey: '00', amount: 'x' },
    ]) {
      expect(parseInput(JSON.stringify([e]))).toEqual({ type: 'error', code: 'bad-json' });
    }
    expect(parseInput('[null]').type).toBe('error');
    expect(parseInput('{"descriptors":[null]}').type).toBe('error');
    expect(parseInput('wpkh(0').type).toBe('error');
  });
});
