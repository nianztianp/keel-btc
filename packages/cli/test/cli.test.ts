import { describe, expect, it, vi } from 'vitest';
import { main, parsePct, type Io } from '../src/main.ts';

function io(stdin = '') {
  const out: string[] = [];
  const err: string[] = [];
  const x: Io = { out: (s) => out.push(s), err: (s) => err.push(s), stdin: () => stdin, env: {}, isTTY: false };
  return { x, out, err };
}

describe('keel CLI', () => {
  it('never picks a public server on its own', async () => {
    const { x, err } = io();
    expect(await main(['scan', 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu'], x)).toBe(2);
    expect(err.join()).toMatch(/--backend/);
  });
  it('refuses secrets with exit code 3 and does not echo them', async () => {
    const { x, err, out } = io();
    const seed = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
    expect(await main(['scan', ...seed.split(' ')], x)).toBe(3);
    expect(err.join()).toMatch(/seed phrase/);
    expect([...err, ...out].join()).not.toContain('abandon');
    expect(err.join()).toMatch(/shell history/);
  });
  it('exits 2 on malformed listunspent and never throws', async () => {
    const { x, err } = io(JSON.stringify([{ txid: 'aa', vout: 0, scriptPubKey: 'zz', amount: 1 }]));
    expect(await main(['scan', '-'], x)).toBe(2);
    expect(err.join()).not.toMatch(/zz/);
  });
  it('refuses a seed mixed with an address (exit 3)', async () => {
    const { x, err, out } = io('my seed: legal winner thank year wave sausage worth useful legal winner thank yellow\nmy address bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq');
    expect(await main(['scan', '-'], x)).toBe(3);
    expect([...err, ...out].join()).not.toContain('winner');
  });
  it('does not say "none visible" without a caveat when the P2PK form could not be checked', async () => {
    const stats = { chain_stats: { tx_count: 1, spent_txo_count: 0, funded_txo_count: 1 }, mempool_stats: { tx_count: 0, spent_txo_count: 0, funded_txo_count: 0 } };
    const none = { chain_stats: { tx_count: 0, spent_txo_count: 0, funded_txo_count: 0 }, mempool_stats: { tx_count: 0, spent_txo_count: 0, funded_txo_count: 0 } };
    let first = true;
    vi.stubGlobal('fetch', async (url: string) => {
      const body = url.endsWith('/utxo') ? [{ txid: 'aa'.repeat(32), vout: 0, value: 5000, status: { confirmed: true } }] : url.includes('/txs') ? [] : (first ? ((first = false), stats) : none);
      return new Response(JSON.stringify(body), { status: 200 });
    });
    try {
      const { x, out } = io();
      await main(['scan', '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa', '--backend', 'http://localhost:1/api'], x);
      const text = out.join('\n');
      expect(text).toContain('could not check the old pay-to-pubkey form');
      expect(text).not.toContain('None of these coins has a visible public key.');
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('reads stdin with "-" and classifies listunspent offline', async () => {
    const json = JSON.stringify([
      { txid: 'aa'.repeat(32), vout: 0, scriptPubKey: '5120a60869f0dbcf1dc659c9cecbaf8050135ea9e8cdc487053f1dc6880949dc684c', amount: 0.5 },
      { txid: 'aa'.repeat(32), vout: 1, scriptPubKey: '0014' + '22'.repeat(20), amount: 0.25 },
    ]);
    const { x, out } = io(json);
    expect(await main(['scan', '-', '--json'], x)).toBe(4); // 4: exposed coins found
    const r = JSON.parse(out.join('\n'));
    expect(r.totals.exposedSats).toBe(50_000_000);
    expect(r.totals.unknownSats).toBe(25_000_000);
  });
  it('prints localized output', async () => {
    const { x, out } = io();
    expect(await main(['loan', '--preset', 'typical-50-70-80', '--lang', 'ja'], x)).toBe(0);
    expect(out.join('\n')).toContain('強制清算価格');
  });
  it('exits 2 with a --type hint for an xpub with no activity, never "nothing exposed"', async () => {
    const none = { chain_stats: { tx_count: 0, spent_txo_count: 0, funded_txo_count: 0 }, mempool_stats: { tx_count: 0, spent_txo_count: 0, funded_txo_count: 0 } };
    vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(url.includes('/txs') ? [] : none), { status: 200 }));
    try {
      const { x, out, err } = io();
      const xpub = 'xpub6BgBgsespWvERF3LHQu6CnqdvfEvtMcQjYrcRzx53QJjSxarj2afYWcLteoGVky7D3UKDP9QyrLprQ3VCECoY49yfdDEHGCtMMj92pReUsQ';
      expect(await main(['scan', xpub, '--backend', 'http://localhost:1/api'], x)).toBe(2);
      expect(err.join()).toContain('--type');
      expect(out.join()).not.toMatch(/None of these|nothing/i);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('says --onion alone does not use Tor', async () => {
    const { x, err, out } = io();
    await main(['scan', 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu', '--onion', '--backend', 'http://localhost:1/api'], x);
    expect(err.join()).toContain('torsocks');
    const h = io();
    await main(['--help'], h.x);
    expect(h.out.join()).toMatch(/does NOT use Tor by itself/);
    void out;
  });
  it('notes once that a 3... address cannot be matched against other address types', async () => {
    const stats = { chain_stats: { tx_count: 1, spent_txo_count: 0, funded_txo_count: 1 }, mempool_stats: { tx_count: 0, spent_txo_count: 0, funded_txo_count: 0 } };
    vi.stubGlobal('fetch', async (url: string) => {
      const body = url.endsWith('/utxo') ? [{ txid: 'aa'.repeat(32), vout: 0, value: 5000, status: { confirmed: true } }] : url.includes('/txs') ? [] : stats;
      return new Response(JSON.stringify(body), { status: 200 });
    });
    try {
      const { x, out } = io();
      await main(['scan', '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy', '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy', '--backend', 'http://localhost:1/api'], x);
      expect(out.join('\n').split('cannot tell whether the same key was also used').length - 1).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('rounds trigger prices up, never down', async () => {
    const a = io();
    // 50000 / (3 * 0.8) = 20833.33...
    expect(await main(['loan', '--collateral', '3', '--loan', '50000', '--price', '50000', '--target', '50', '--liquidation', '80'], a.x)).toBe(0);
    expect(a.out.join('\n')).toContain('$20,834');
    expect(a.out.join('\n')).not.toContain('$20,833');
  });
  it('computes a loan from flags and validates them', async () => {
    const a = io();
    expect(
      await main(['loan', '--collateral', '2', '--loan', '50000', '--price', '50000', '--target', '50', '--call', '70', '--liquidation', '80', '--json'], a.x),
    ).toBe(0);
    expect(JSON.parse(a.out.join('\n')).result.callPrice).toBeCloseTo(50000 / (2 * 0.7));
    const b = io();
    expect(await main(['loan', '--collateral', '2', '--loan', '1', '--price', '1', '--target', '90', '--liquidation', '80'], b.x)).toBe(2);
    expect(b.err.join()).toMatch(/levels must rise/);
  });
  it('shows help and version', async () => {
    const a = io();
    expect(await main(['--help'], a.x)).toBe(0);
    expect(a.out.join()).toMatch(/keel scan/);
    const b = io();
    expect(await main(['--version'], b.x)).toBe(0);
  });

  it('exits 0 when nothing is exposed and 4 when something is', async () => {
    const json = (scriptPubKey: string) => JSON.stringify([{ txid: 'aa'.repeat(32), vout: 0, scriptPubKey, amount: 0.5 }]);
    const a = io(json('0014' + '22'.repeat(20)));
    expect(await main(['scan', '-'], a.x)).toBe(0); // hashed output, history not checked offline
    const b = io(json('5120a60869f0dbcf1dc659c9cecbaf8050135ea9e8cdc487053f1dc6880949dc684c'));
    expect(await main(['scan', '-'], b.x)).toBe(4);
    expect(b.out.join('\n')).toMatch(/Taproot|P2TR|public key/i);
    const c = io(json('5120a60869f0dbcf1dc659c9cecbaf8050135ea9e8cdc487053f1dc6880949dc684c'));
    expect(await main(['scan', '-', '--csv'], c.x)).toBe(4);
  });
  it('validates --network, --type and --file', async () => {
    const a = io();
    expect(await main(['scan', 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu', '--network', 'mainet'], a.x)).toBe(2);
    expect(a.err.join()).toMatch(/Unknown --network/);
    const b = io();
    expect(await main(['scan', 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu', '--type', 'p2wsh'], b.x)).toBe(2);
    expect(b.err.join()).toMatch(/Unknown --type/);
    const c = io();
    expect(await main(['scan', '--file', '/nonexistent/keel.txt'], c.x)).toBe(2);
    expect(c.err.join()).toMatch(/Could not read the file.*ENOENT/);
    expect(c.err.join()).not.toMatch(/\n\s+at /); // no stack trace
  });
  it('does not fall back to a testnet server for --public on regtest', async () => {
    const a = io();
    expect(await main(['scan', 'bcrt1qw508d6qejxtdg4y5r3zarvary0c5xw7kygt080', '--public'], a.x)).toBe(2);
    expect(a.err.join()).toMatch(/--backend/);
  });
  it('accepts 50 and 50%, refuses ambiguous percentages', async () => {
    expect(parsePct('50', 'target')).toEqual({ ok: true, value: 0.5 });
    expect(parsePct('50%', 'target')).toEqual({ ok: true, value: 0.5 });
    expect(parsePct(' 12.5 % ', 'apr')).toEqual({ ok: true, value: 0.125 });
    expect(parsePct('1%', 'apr')).toEqual({ ok: true, value: 0.01 });
    expect(parsePct('1.5%', 'apr')).toEqual({ ok: true, value: 0.015 });
    for (const bad of ['0.5', '1', '1.5', '0', 'abc', '', '50%%', '5 0']) expect(parsePct(bad, 'x').ok, bad).toBe(false);
    const base = ['loan', '--collateral', '2', '--loan', '50000', '--price', '50000', '--liquidation', '80%', '--json'];
    const a = io();
    expect(await main([...base, '--target', '50%', '--call', '70', '--apr', '12%'], a.x)).toBe(0);
    const r = JSON.parse(a.out.join('\n'));
    expect(r.input.targetLtv).toBeCloseTo(0.5);
    expect(r.input.callLtv).toBeCloseTo(0.7);
    expect(r.input.liquidationLtv).toBeCloseTo(0.8);
    expect(r.input.apr).toBeCloseTo(0.12);
    const b = io();
    expect(await main([...base, '--target', '0.5'], b.x)).toBe(2);
    expect(b.err.join()).toMatch(/Ambiguous percentage --target 0\.5/);
    expect(b.err.join()).toMatch(/50%/);
    const c = io();
    expect(await main([...base, '--target', '50', '--apr', '1'], c.x)).toBe(2);
    expect(c.err.join()).toMatch(/--apr 1/);
  });
  it('prints the cure deadline only when a call is active', async () => {
    const ok = io();
    expect(await main(['loan', '--preset', 'trump-media-blockchain-com'], ok.x)).toBe(0);
    expect(ok.out.join('\n')).not.toMatch(/you would have until/);
    const call = io();
    // LTV 75% is past the 70% call level: a cure deadline applies
    expect(await main(['loan', '--collateral', '1', '--loan', '37500', '--price', '50000', '--target', '50', '--call', '70', '--liquidation', '85', '--cure', '48'], call.x)).toBe(0);
    expect(call.out.join('\n')).toMatch(/you would have until/);
  });
});

describe('keel CLI messages', () => {
  it('names CLI flags for missing loan input', async () => {
    const { x, err } = io();
    expect(await main(['loan', '--collateral', '1'], x)).toBe(2);
    expect(err.join()).toContain('--loan, --price, --target, --liquidation');
    expect(err.join()).not.toMatch(/targetLtv|liquidationLtv/);
  });
  it('explains raw public keys without echoing them', async () => {
    const { x, err } = io();
    const k = '02' + '11'.repeat(32);
    expect(await main(['scan', k, '--backend', 'http://localhost:1'], x)).toBe(2);
    expect(err.join()).toMatch(/wpkh\(/);
    expect(err.join()).not.toContain(k);
  });
});
