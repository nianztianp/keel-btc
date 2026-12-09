import { describe, expect, it } from 'vitest';
import { computeLoan, ltvAt, PRESETS, topUpAt, validateLoan, type LoanInput } from '../src/index.ts';

const base: LoanInput = { collateralBtc: 1, loan: 21000, price: 42000, targetLtv: 0.5, callLtv: 0.7, liquidationLtv: 0.8 };

describe('loan math', () => {
  it('computes trigger prices', () => {
    const r = computeLoan(base);
    expect(r.ltv).toBeCloseTo(0.5);
    expect(r.callPrice).toBeCloseTo(30000);
    expect(r.liquidationPrice).toBeCloseTo(26250);
    expect(r.dropToCall).toBeCloseTo(1 - 30000 / 42000);
    expect(r.status).toBe('ok');
    expect(r.topUpNow).toEqual({ repay: 0, addBtc: 0 });
  });

  it('reproduces the Trump Media worked example from the plan', () => {
    const p = PRESETS.find((x) => x.id === 'trump-media-blockchain-com')!;
    const r = computeLoan(p);
    expect(r.ltv).toBeCloseTo(0.74, 3);
    expect(r.ltv).toBeLessThanOrEqual(0.74); // collateral is rounded up, never down
    expect(p).toMatchObject({ price: 59960, collateralBtc: 4507.51, cureHours: 12, apr: 0.0815, callLtv: null, liquidationLtv: 0.87, targetLtv: 0.74, loan: 200_000_000 });
    expect(p.estimates).toEqual(['collateralBtc', 'price']);
    expect(p.notes).not.toMatch(/Crypto Briefing/);
    expect(r.dropToLiquidation).toBeCloseTo(1 - 74 / 87, 3); // ≈ 15%
    const after8 = topUpAt(p.loan, p.collateralBtc, p.price * 0.92, 0.74);
    expect(after8.repay / 1e6).toBeCloseTo(16.0, 0); // ≈ $16M cash
    expect((after8.addBtc * p.price * 0.92) / 1e6).toBeCloseTo(21.6, 0); // ≈ $21.6M of BTC
    expect(r.callPrice).toBeNull();
    expect(r.status).toBe('ok');
    expect(r.topUpNow).toEqual({ repay: 0, addBtc: 0 }); // no phantom top-up from float noise
    expect(r.drops[0]!.status).toBe('above'); // call level undisclosed: not "healthy"
  });

  it('a suggested top-up always restores the target LTV (property test)', () => {
    let seed = 42;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let n = 0; n < 2000; n++) {
      const C = 0.01 + rnd() * 1000;
      const P = 1000 + rnd() * 200000;
      const target = 0.1 + rnd() * 0.6;
      const L = C * P * (target + rnd() * 0.8);
      const t = topUpAt(L, C, P, target);
      if (ltvAt(L, C, P) <= target * (1 + 1e-9)) {
        expect(t).toEqual({ repay: 0, addBtc: 0 });
        continue;
      }
      expect(ltvAt(L - t.repay, C, P)).toBeCloseTo(target, 9);
      expect(ltvAt(L, C + t.addBtc, P)).toBeCloseTo(target, 9);
      expect(t.repay).toBeGreaterThan(0);
      expect(t.addBtc).toBeGreaterThan(0);
    }
  });

  it('builds the price-drop table with statuses', () => {
    const r = computeLoan(base);
    expect(r.drops.map((d) => d.status)).toEqual(['above', 'above', 'call', 'liquidation', 'liquidation']);
  });

  it('projects interest forward, which raises the liquidation price', () => {
    const r = computeLoan({ ...base, apr: 0.12 });
    expect(r.projection).toHaveLength(4);
    expect(r.projection[3]!.loan).toBeCloseTo(21000 * 1.12);
    expect(r.projection[3]!.liquidationPrice).toBeGreaterThan(r.liquidationPrice);
  });

  it('gives a cure deadline', () => {
    const now = new Date('2026-12-09T00:00:00Z');
    expect(computeLoan({ ...base, cureHours: 72 }, now).cureDeadline!.toISOString()).toBe('2026-12-12T00:00:00.000Z');
  });

  it('validates inputs', () => {
    expect(validateLoan({ ...base, callLtv: 0.9 })).toEqual(['ltv-order']);
    expect(validateLoan({ ...base, price: 0 })).toContain('price');
    expect(validateLoan({ ...base, callLtv: null })).toEqual([]);
    expect(() => computeLoan({ ...base, collateralBtc: -1 })).toThrow(RangeError);
  });

  it('presets are valid and cite sources', () => {
    for (const p of PRESETS) {
      expect(validateLoan(p)).toEqual([]);
      expect(p.sources.length).toBeGreaterThan(0);
    }
  });
});
