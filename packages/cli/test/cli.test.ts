import { describe, expect, it } from 'vitest';
import { main, type Io } from '../src/main.ts';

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
  });
  it('reads stdin with "-" and classifies listunspent offline', async () => {
    const json = JSON.stringify([
      { txid: 'aa'.repeat(32), vout: 0, scriptPubKey: '5120a60869f0dbcf1dc659c9cecbaf8050135ea9e8cdc487053f1dc6880949dc684c', amount: 0.5 },
      { txid: 'aa'.repeat(32), vout: 1, scriptPubKey: '0014' + '22'.repeat(20), amount: 0.25 },
    ]);
    const { x, out } = io(json);
    expect(await main(['scan', '-', '--json'], x)).toBe(0);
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
});
