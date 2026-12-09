import { describe, expect, it } from 'vitest';
import { hex } from '@scure/base';
import {
  classify,
  createFixtureBackend,
  deriveScript,
  descriptorsForXpub,
  parseExtendedKey,
  parseInput,
  reportToCsv,
  RULES,
  scan,
  formatBtc,
  addressToScript,
} from '../src/index.ts';

const ZPUB84 = 'zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs';
const XPUB86 = 'xpub6BgBgsespWvERF3LHQu6CnqdvfEvtMcQjYrcRzx53QJjSxarj2afYWcLteoGVky7D3UKDP9QyrLprQ3VCECoY49yfdDEHGCtMMj92pReUsQ';
const T = 'aa'.repeat(32);
const h = (txCount: number, spentCount = 0, mempoolSpentCount = 0) => ({ txCount, spentCount, mempoolSpentCount });
const s84 = (chain: number, i: number) => {
  const [d] = descriptorsForXpub(parseExtendedKey(ZPUB84), ['p2wpkh']);
  return hex.encode(deriveScript(d!, chain, i, 'mainnet').script);
};

describe('rules', () => {
  it('ends with a catch-all and every id is unique', () => {
    expect(RULES[RULES.length - 1]!.when).toBe('otherwise');
    expect(new Set(RULES.map((r) => r.id)).size).toBe(RULES.length);
  });
  it.each([
    ['p2pk', undefined, false, 'P2PK', 'exposed'],
    ['p2ms', h(1), false, 'P2PK', 'exposed'],
    ['p2tr', h(1), false, 'P2TR_KEYPATH', 'exposed'],
    ['p2wpkh', h(3, 1), false, 'REUSE_SPENT', 'exposed'],
    ['p2pkh', h(3, 0, 1), false, 'REUSE_SPENT', 'exposed'],
    ['p2sh-p2wpkh', h(2, 1), false, 'REUSE_SPENT', 'exposed'],
    ['p2wsh', h(2, 1), false, 'SCRIPT_REVEALED', 'exposed'],
    ['p2sh', h(2, 1), false, 'SCRIPT_REVEALED', 'exposed'],
    ['p2wpkh', h(1), true, 'XPUB_SHARED', 'exposed'],
    ['p2wpkh', h(1), false, 'HIDDEN', 'hidden'],
    ['p2wsh', h(1), false, 'HIDDEN', 'hidden'],
    ['p2wpkh', undefined, false, 'UNCHECKED', 'unknown'],
    ['p2a', h(1), false, 'NONSTANDARD', 'unknown'],
  ] as const)('%s history=%j declared=%s → %s', (kind, hist, declared, rule, status) => {
    const c = classify(kind, hist, declared);
    expect(c.ruleId).toBe(rule);
    expect(c.status).toBe(status);
  });
  it('adds notes', () => {
    expect(classify('p2pkh', h(2, 0, 1)).notes).toContain('UNCONFIRMED_REVEAL');
    expect(classify('p2tr', h(1)).notes).toContain('TR_SCRIPT_PATH');
    expect(classify('p2wpkh', h(2, 1), true).notes).toContain('ALSO_DECLARED');
  });
});

describe('scan with a fixture backend', () => {
  it('walks receive and change with the gap limit and classifies each UTXO', async () => {
    const backend = createFixtureBackend({
      scripts: {
        // receive/0: reused and spent from → exposed, with evidence
        [s84(0, 0)]: {
          history: h(3, 1),
          utxos: [{ txid: T, vout: 0, value: 50_000_000, confirmed: true }],
          evidence: { txid: 'bb'.repeat(32), confirmed: true },
        },
        // receive/1: spent and empty → revealedEmpty
        [s84(0, 1)]: { history: h(2, 1) },
        // receive/7: used after a gap of 5, still inside gap limit 20 → hidden
        [s84(0, 7)]: { history: h(1), utxos: [{ txid: T, vout: 1, value: 20_000_000, confirmed: true }] },
        // receive/40: beyond the gap → must not be found
        [s84(0, 40)]: { history: h(1), utxos: [{ txid: T, vout: 2, value: 1, confirmed: true }] },
        // change/0: unconfirmed utxo
        [s84(1, 0)]: { history: h(1), utxos: [{ txid: T, vout: 3, value: 5_000, confirmed: false }] },
      },
    });
    const progress: number[] = [];
    const r = await scan(parseInput(ZPUB84), { backend, onProgress: (p) => progress.push(p.checked) });
    expect(r.derivedKinds).toEqual(['p2wpkh']);
    expect(r.scriptsChecked).toBe(28 + 21 + 2 * 3); // receive 0..27, change 0..20, plus 3 sibling forms for each unspent used script
    expect(r.totals.sats).toBe(70_005_000);
    expect(r.totals.exposedSats).toBe(50_000_000);
    expect(r.totals.hiddenSats).toBe(20_005_000);
    expect(r.totals.byRule.REUSE_SPENT).toEqual({ sats: 50_000_000, count: 1 });
    expect(r.utxos[0]).toMatchObject({ ruleId: 'REUSE_SPENT', path: '0/0', evidence: { txid: 'bb'.repeat(32) } });
    expect(r.utxos.find((u) => u.vout === 3)!.notes).toContain('UTXO_UNCONFIRMED');
    expect(r.revealedEmpty.map((x) => x.path)).toEqual(['0/1']);
    expect(progress.length).toBeGreaterThan(2);
    expect(reportToCsv(r).split('\n')[1]).toContain('REUSE_SPENT');
  });

  it('auto-detects the script type of an ambiguous xpub', async () => {
    const [d] = descriptorsForXpub(parseExtendedKey(XPUB86), ['p2tr']);
    const tr0 = hex.encode(deriveScript(d!, 0, 0, 'mainnet').script);
    const backend = createFixtureBackend({
      scripts: { [tr0]: { history: h(1), utxos: [{ txid: T, vout: 0, value: 1000, confirmed: true }] } },
    });
    const r = await scan(parseInput(XPUB86), { backend });
    expect(r.derivedKinds).toEqual(['p2tr']);
    expect(r.utxos[0]).toMatchObject({ ruleId: 'P2TR_KEYPATH', status: 'exposed', notes: ['TR_SCRIPT_PATH'] });
  });

  it('warns when an xpub has no history at all', async () => {
    const r = await scan(parseInput(XPUB86), { backend: createFixtureBackend({ scripts: {} }), gapLimit: 3 });
    expect(r.warnings).toContain('xpub-type-unknown');
    expect(r.utxos).toEqual([]);
  });

  it('marks everything exposed when the xpub was shared', async () => {
    const backend = createFixtureBackend({
      scripts: { [s84(0, 0)]: { history: h(1), utxos: [{ txid: T, vout: 0, value: 7, confirmed: true }] } },
    });
    const r = await scan(parseInput(ZPUB84), { backend, xpubShared: true, gapLimit: 5 });
    expect(r.utxos[0]).toMatchObject({ ruleId: 'XPUB_SHARED', confidence: 'declared' });
  });

  it('checks outpoints, including P2PK outputs that have no address', async () => {
    const genesisScript =
      '4104678afdb0fe5548271967f1a67130b7105cd6a828e03909a67962e0ea1f61deb649f6bc3f4cef38c4f35504e51ec112de5c384df7ba0b8d578a4c702b6bf11d5fac';
    const txid = '4a5e1e4baab89f3a32518a88c31bc87f618f76673e2cc77ab2127b7afdeda33b';
    const backend = createFixtureBackend({
      scripts: { [genesisScript]: { history: h(19) } },
      outputs: {
        [`${txid}:0`]: { scriptHex: genesisScript, value: 5_000_000_000, spent: false, confirmed: true },
        [`${'cc'.repeat(32)}:0`]: { scriptHex: genesisScript, value: 1, spent: true, confirmed: true },
      },
    });
    const r = await scan(parseInput(`${txid}:0 ${'cc'.repeat(32)}:0 ${'dd'.repeat(32)}:5`), { backend });
    expect(r.utxos).toHaveLength(1);
    expect(r.utxos[0]).toMatchObject({ ruleId: 'P2PK', value: 5_000_000_000 });
    expect(r.warnings.some((w) => w.startsWith('outpoint-spent'))).toBe(true);
    expect(r.warnings.some((w) => w.startsWith('outpoint-not-found'))).toBe(true);
  });

  it('classifies a listunspent export offline without any backend', async () => {
    const p = parseInput(
      JSON.stringify([
        { txid: T, vout: 0, scriptPubKey: hex.encode(addressToScript('bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr', 'mainnet')), amount: 1 },
        { txid: T, vout: 1, scriptPubKey: s84(0, 0), amount: 0.5 },
      ]),
    );
    const r = await scan(p);
    expect(r.backend).toBe('offline');
    expect(r.totals.byRule.P2TR_KEYPATH?.sats).toBe(100_000_000);
    expect(r.totals.byRule.UNCHECKED?.sats).toBe(50_000_000);
    expect(r.warnings).toContain('offline-no-history');
  });

  it('stops at the script cap and returns what it found, marked partial', async () => {
    const backend = createFixtureBackend({
      scripts: { [s84(0, 0)]: { history: h(1), utxos: [{ txid: T, vout: 0, value: 9, confirmed: true }] } },
    });
    const r = await scan(parseInput(ZPUB84), { backend, maxScripts: 10 });
    expect(r.partial).toBe(true);
    expect(r.warnings).toContain('script-limit:10');
    expect(r.utxos).toHaveLength(1);
    expect(r.scriptsChecked).toBeLessThanOrEqual(10 + 3); // plus the sibling lookups for the one used script
  });
});

describe('formatting', () => {
  it('formats sats without float error', () => {
    expect(formatBtc(1)).toBe('0.00000001');
    expect(formatBtc(2_100_000_000_000_000)).toBe('21000000.00000000');
    expect(formatBtc(12_345_678_901)).toBe('123.45678901');
  });
});
