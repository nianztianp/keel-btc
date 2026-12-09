import { describe, expect, it } from 'vitest';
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
