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
  ScanError,
  BackendError,
  formatBtc,
  addressToScript,
  siblingScripts,
  kindOfScript,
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
  it('KEY_SPENT_ELSEWHERE sits right after SCRIPT_REVEALED and needs a revealed sibling', () => {
    const ids = RULES.map((r) => r.id);
    expect(ids.indexOf('KEY_SPENT_ELSEWHERE')).toBe(ids.indexOf('SCRIPT_REVEALED') + 1);
    expect(classify('p2wpkh', h(1), false, true)).toMatchObject({ ruleId: 'KEY_SPENT_ELSEWHERE', status: 'exposed', confidence: 'onchain' });
    expect(classify('p2wpkh', h(1), false, false).ruleId).toBe('HIDDEN');
    expect(classify('p2wpkh', h(2, 1), false, true).ruleId).toBe('REUSE_SPENT'); // own spend wins
    expect(classify('p2wsh', h(1), false, true).ruleId).toBe('HIDDEN'); // not a single-key script
    expect(classify('p2wpkh', h(1), true, true).notes).toContain('ALSO_DECLARED');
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

  it('refuses to guess the type of an xpub with no history: asks the user to choose', async () => {
    const backend = createFixtureBackend({ scripts: {} });
    const err = await scan(parseInput(XPUB86), { backend, gapLimit: 3 }).catch((e) => e);
    expect(err).toBeInstanceOf(ScanError);
    expect(err.code).toBe('xpub-type-unknown');
    // 4 types x (5 receive + 2 change) probes
    expect(backend.calls).toBe(28);
    // choosing the type explicitly still works and reports an empty wallet
    const r = await scan(parseInput(XPUB86), { backend, gapLimit: 3, xpubKinds: ['p2tr'] });
    expect(r.utxos).toEqual([]);
  });

  it('detects the type from a change address or a later receive address', async () => {
    const [d] = descriptorsForXpub(parseExtendedKey(XPUB86), ['p2tr']);
    for (const [chain, i] of [[1, 1], [0, 4]] as const) {
      const sc = hex.encode(deriveScript(d!, chain, i, 'mainnet').script);
      const backend = createFixtureBackend({ scripts: { [sc]: { history: h(1), utxos: [{ txid: T, vout: 0, value: 1000, confirmed: true }] } } });
      const r = await scan(parseInput(XPUB86), { backend });
      expect(r.derivedKinds).toEqual(['p2tr']);
    }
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

describe('maxScripts also bounds sibling lookups', () => {
  it('stops sibling checks at the cap, warns and marks the result partial', async () => {
    const addr = 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu';
    const scriptHex = hex.encode(addressToScript(addr, 'mainnet'));
    const backend = createFixtureBackend({
      scripts: { [scriptHex]: { history: h(1), utxos: [{ txid: T, vout: 0, value: 9, confirmed: true }] } },
    });
    const r = await scan(parseInput(addr), { backend, maxScripts: 1 });
    expect(r.scriptsChecked).toBe(1);
    expect(r.partial).toBe(true);
    expect(r.warnings).toContain('script-limit:1');
    expect(r.utxos[0]!.notes).toContain('SIBLING_CHECK_LIMITED');
    // with room to spare the sibling lookups happen and nothing is partial
    const ok = await scan(parseInput(addr), { backend, maxScripts: 10 });
    expect(ok.partial).toBe(false);
    expect(ok.scriptsChecked).toBe(3);
  });
});

describe('formatting', () => {
  it('formats sats without float error', () => {
    expect(formatBtc(1)).toBe('0.00000001');
    expect(formatBtc(2_100_000_000_000_000)).toBe('21000000.00000000');
    expect(formatBtc(12_345_678_901)).toBe('123.45678901');
  });
});

describe('same key, other address types (sibling scripts)', () => {
  const derived = (i: number) => {
    const [d] = descriptorsForXpub(parseExtendedKey(ZPUB84), ['p2wpkh']);
    const x = deriveScript(d!, 0, i, 'mainnet');
    return { scriptHex: hex.encode(x.script), kind: x.kind, pubkeyHex: hex.encode(x.pubkey!) };
  };
  const coin = { txid: T, vout: 0, value: 1_000_000, confirmed: true };

  it('flags a coin whose key was already spent from as P2PKH (evidence included)', async () => {
    const t = derived(0);
    const sib = siblingScripts(t)!;
    expect(sib.hashed.map((x) => x.kind).sort()).toEqual(['p2pkh', 'p2sh-p2wpkh']);
    const p2pkh = sib.hashed.find((x) => x.kind === 'p2pkh')!.scriptHex;
    const backend = createFixtureBackend({
      scripts: {
        [t.scriptHex]: { history: h(1), utxos: [coin] },
        [p2pkh]: { history: h(2, 1), evidence: { txid: 'ee'.repeat(32), confirmed: true } },
      },
    });
    const r = await scan(parseInput(ZPUB84), { backend, gapLimit: 3 });
    expect(r.utxos).toHaveLength(1);
    expect(r.utxos[0]).toMatchObject({ ruleId: 'KEY_SPENT_ELSEWHERE', status: 'exposed', confidence: 'onchain', evidence: { txid: 'ee'.repeat(32) } });
    expect(r.utxos[0]!.notes).not.toContain('EVIDENCE_NOT_FOUND');
  });

  it('flags a coin whose key was paid to as a bare P2PK output', async () => {
    const t = derived(0);
    const p2pk = siblingScripts(t)!.p2pk!;
    expect(p2pk.scriptHex).toBe(`21${t.pubkeyHex}ac`);
    const backend = createFixtureBackend({
      scripts: { [t.scriptHex]: { history: h(1), utxos: [coin] }, [p2pk.scriptHex]: { history: h(1) } },
    });
    const r = await scan(parseInput(ZPUB84), { backend, gapLimit: 3 });
    expect(r.utxos[0]).toMatchObject({ ruleId: 'KEY_SPENT_ELSEWHERE', status: 'exposed' });
    expect(r.utxos[0]!.notes).toContain('EVIDENCE_NOT_FOUND');
  });

  it('keeps a clean coin hidden, with no limited-check note when the key is known, and counts the lookups', async () => {
    const t = derived(0);
    const backend = createFixtureBackend({ scripts: { [t.scriptHex]: { history: h(1), utxos: [coin] } } });
    const r = await scan(parseInput(ZPUB84), { backend, gapLimit: 3 });
    expect(r.utxos[0]).toMatchObject({ ruleId: 'HIDDEN', status: 'hidden', notes: [] });
    expect(r.scriptsChecked).toBe(4 + 3 + 3); // 4 receive (gap 3), 3 change, 3 sibling forms
  });

  it('does not look up siblings for scripts that are already exposed or hold nothing', async () => {
    const t = derived(0);
    const t1 = derived(1);
    const backend = createFixtureBackend({
      scripts: { [t.scriptHex]: { history: h(2, 1), utxos: [coin] }, [t1.scriptHex]: { history: h(2, 1) } },
    });
    const r = await scan(parseInput(ZPUB84), { backend, gapLimit: 3 });
    expect(r.utxos[0]!.ruleId).toBe('REUSE_SPENT');
    expect(r.scriptsChecked).toBe(5 + 3); // receive 0..4, change 0..2, no sibling lookups
  });

  it('for a plain address checks the hashed forms and says the P2PK form could not be checked', async () => {
    const addr = 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu';
    const script = hex.encode(addressToScript(addr, 'mainnet'));
    const sib = siblingScripts({ scriptHex: script, kind: kindOfScript(hex.decode(script)) })!;
    expect(sib.p2pk).toBeUndefined();
    expect(sib.hashed.map((x) => x.kind).sort()).toEqual(['p2pkh', 'p2sh-p2wpkh']);
    const clean = createFixtureBackend({ scripts: { [script]: { history: h(1), utxos: [coin] } } });
    const r1 = await scan(parseInput(addr), { backend: clean });
    expect(r1.utxos[0]).toMatchObject({ ruleId: 'HIDDEN', notes: ['SIBLING_CHECK_LIMITED'] });
    const p2sh = sib.hashed.find((x) => x.kind === 'p2sh-p2wpkh')!.scriptHex;
    const spent = createFixtureBackend({
      scripts: { [script]: { history: h(1), utxos: [coin] }, [p2sh]: { history: h(2, 0, 1) } },
    });
    const r2 = await scan(parseInput(addr), { backend: spent });
    expect(r2.utxos[0]).toMatchObject({ ruleId: 'KEY_SPENT_ELSEWHERE', status: 'exposed' });
  });

  it('a P2PKH address gets its P2WPKH sibling checked', async () => {
    const addr = '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa';
    const script = hex.encode(addressToScript(addr, 'mainnet'));
    const sib = siblingScripts({ scriptHex: script, kind: 'p2pkh' })!;
    const wpkh = sib.hashed.find((x) => x.kind === 'p2wpkh')!.scriptHex;
    expect(wpkh).toBe('0014' + script.slice(6, 46));
    const b = createFixtureBackend({ scripts: { [script]: { history: h(1), utxos: [coin] }, [wpkh]: { history: h(2, 1) } } });
    const r = await scan(parseInput(addr), { backend: b });
    expect(r.utxos[0]!.ruleId).toBe('KEY_SPENT_ELSEWHERE');
  });
});

describe('addresses with too many UTXOs', () => {
  const addr = '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa';
  const script = hex.encode(addressToScript(addr, 'mainnet'));
  const big = { txCount: 90_000, spentCount: 0, mempoolSpentCount: 0, fundedCount: 90_000, fundedSum: 7_200_000_000_000, spentSum: 1_500_000_000_000 };

  it('reports one aggregated row (funded minus spent), keeps the warning and marks the report partial', async () => {
    const backend = createFixtureBackend({ scripts: { [script]: { history: big, tooManyUtxos: true } } });
    const r = await scan(parseInput(addr), { backend });
    expect(r.utxos).toHaveLength(1);
    expect(r.utxos[0]).toMatchObject({ txid: '', vout: -1, aggregated: true, value: 5_700_000_000_000, ruleId: 'HIDDEN' });
    expect(r.utxos[0]!.notes).toContain('AGGREGATED');
    expect(r.totals.sats).toBe(5_700_000_000_000);
    expect(r.warnings).toContain(`too-many-utxos:${addr}`);
    expect(r.partial).toBe(true);
    const csv = reportToCsv(r).split('\n')[1]!.split(',');
    expect(csv[5]).toBe(''); // txid
    expect(csv[6]).toBe(''); // vout
    expect(csv[csv.length - 1]).toContain('AGGREGATED');
  });
  it('classifies the aggregate normally (spent from → exposed)', async () => {
    const backend = createFixtureBackend({
      scripts: { [script]: { history: { ...big, spentCount: 4 }, tooManyUtxos: true, evidence: { txid: 'ab'.repeat(32), confirmed: true } } },
    });
    const r = await scan(parseInput(addr), { backend });
    expect(r.utxos[0]).toMatchObject({ aggregated: true, ruleId: 'REUSE_SPENT', evidence: { txid: 'ab'.repeat(32) } });
  });
  it('without script totals it still warns and marks the report partial', async () => {
    const backend = createFixtureBackend({
      scripts: { [script]: { history: { txCount: 9, spentCount: 0, mempoolSpentCount: 0 }, tooManyUtxos: true } },
    });
    const r = await scan(parseInput(addr), { backend });
    expect(r.utxos).toEqual([]);
    expect(r.partial).toBe(true);
    expect(r.warnings).toContain(`too-many-utxos:${addr}`);
  });
  it('a normal scan is not partial', async () => {
    const r = await scan(parseInput(addr), { backend: createFixtureBackend({ scripts: {} }) });
    expect(r.partial).toBe(false);
  });
});

describe('addresses and outpoints on the same script', () => {
  it('does not let an outpoint hide the other UTXOs of an address', async () => {
    const addr = 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu';
    const script = hex.encode(addressToScript(addr, 'mainnet'));
    const other = 'cc'.repeat(32);
    const backend = createFixtureBackend({
      scripts: {
        [script]: {
          history: h(2),
          utxos: [
            { txid: T, vout: 0, value: 100, confirmed: true },
            { txid: other, vout: 1, value: 200, confirmed: true },
          ],
        },
      },
      outputs: { [`${T}:0`]: { scriptHex: script, value: 100, spent: false, confirmed: true } },
    });
    const r = await scan(parseInput(`${addr}\n${T}:0`), { backend });
    expect(r.utxos.map((u) => u.value).sort()).toEqual([100, 200]);
  });
});

describe('evidence lookup failures', () => {
  const reused = () =>
    createFixtureBackend({
      scripts: { [s84(0, 0)]: { history: h(2, 1), utxos: [{ txid: T, vout: 0, value: 1000, confirmed: true }] } },
    });
  const failing = (code: 'rate-limited' | 'network' | 'aborted') => {
    const b = reused();
    b.findRevealingSpend = async () => {
      throw new BackendError(code);
    };
    return b;
  };
  it('marks the report partial, warns, and does not claim "evidence not found"', async () => {
    const r = await scan(parseInput(ZPUB84), { backend: failing('rate-limited'), gapLimit: 3 });
    expect(r.utxos[0]).toMatchObject({ ruleId: 'REUSE_SPENT', status: 'exposed' });
    expect(r.utxos[0]!.notes).not.toContain('EVIDENCE_NOT_FOUND');
    expect(r.partial).toBe(true);
    expect(r.warnings).toContain('evidence-lookup-failed:1');
  });
  it('still says "not found" when the lookup worked and found nothing', async () => {
    const r = await scan(parseInput(ZPUB84), { backend: reused(), gapLimit: 3 });
    expect(r.utxos[0]!.notes).toContain('EVIDENCE_NOT_FOUND');
    expect(r.partial).toBe(false);
  });
  it('propagates an abort instead of swallowing it', async () => {
    const err = await scan(parseInput(ZPUB84), { backend: failing('aborted'), gapLimit: 3 }).catch((e) => e);
    expect(err).toBeInstanceOf(ScanError);
    expect((err as ScanError).cause).toMatchObject({ code: 'aborted' });
  });
});
