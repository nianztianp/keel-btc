/**
 * Bitcoin-backed loan math. Pure functions, no network, no rounding until display.
 * Amounts are in one fiat currency (whatever the loan is denominated in); collateral in BTC.
 */

export interface LoanInput {
  /** Collateral, in BTC. */
  collateralBtc: number;
  /** Outstanding balance including accrued interest, in fiat. */
  loan: number;
  /** BTC price in the same fiat. */
  price: number;
  /** LTV a top-up must restore (often the opening LTV). 0–1. */
  targetLtv: number;
  /** LTV at which the lender issues a margin call. 0–1, or null if not disclosed. */
  callLtv: number | null;
  /** LTV at which the lender may liquidate. 0–1. */
  liquidationLtv: number;
  /** Hours you have to cure a margin call, if known. */
  cureHours?: number | null;
  /** Annual interest rate (0.12 = 12%), simple interest, if you want a projection. */
  apr?: number | null;
}

/** ok: at or under target · above: over target, under the call level · call · liquidation */
export type LoanStatus = 'ok' | 'above' | 'call' | 'liquidation';

export interface TopUp {
  /** Cash to repay to get back to target LTV (0 if already at or below). */
  repay: number;
  /** BTC to add instead. */
  addBtc: number;
}

export interface DropRow {
  drop: number;
  price: number;
  ltv: number;
  status: LoanStatus;
  topUp: TopUp;
}

export interface ProjectionRow {
  days: number;
  loan: number;
  ltv: number;
  callPrice: number | null;
  liquidationPrice: number;
}

export interface LoanResult {
  ltv: number;
  status: LoanStatus;
  callPrice: number | null;
  liquidationPrice: number;
  /** Fractional fall from today's price to each trigger (0.15 = 15%). Negative if already past. */
  dropToCall: number | null;
  dropToLiquidation: number;
  /** Top-up needed now (zero when at or under target). */
  topUpNow: TopUp;
  /** Top-up needed if the price reaches the margin-call price. */
  topUpAtCall: TopUp | null;
  /** If a call were issued now: the deadline to cure it. */
  cureDeadline: Date | null;
  drops: DropRow[];
  projection: ProjectionRow[];
}

export type LoanInputError =
  | 'collateral'
  | 'loan'
  | 'price'
  | 'target-ltv'
  | 'call-ltv'
  | 'liquidation-ltv'
  | 'ltv-order'
  | 'cure-hours'
  | 'apr';

const pos = (x: number) => Number.isFinite(x) && x > 0;
const ratio = (x: number) => Number.isFinite(x) && x > 0 && x <= 1.5;

export function validateLoan(i: LoanInput): LoanInputError[] {
  const e: LoanInputError[] = [];
  if (!pos(i.collateralBtc) || i.collateralBtc > 21_000_000) e.push('collateral');
  if (!(Number.isFinite(i.loan) && i.loan >= 0)) e.push('loan');
  if (!pos(i.price)) e.push('price');
  if (!ratio(i.targetLtv)) e.push('target-ltv');
  if (i.callLtv !== null && !ratio(i.callLtv)) e.push('call-ltv');
  if (!ratio(i.liquidationLtv)) e.push('liquidation-ltv');
  if (!e.length) {
    const call = i.callLtv ?? i.liquidationLtv;
    if (!(i.targetLtv < call && call <= i.liquidationLtv)) e.push('ltv-order');
  }
  if (i.cureHours != null && !(Number.isFinite(i.cureHours) && i.cureHours >= 0)) e.push('cure-hours');
  if (i.apr != null && !(Number.isFinite(i.apr) && i.apr >= 0 && i.apr <= 5)) e.push('apr');
  return e;
}

export const ltvAt = (loan: number, collateralBtc: number, price: number) => loan / (collateralBtc * price);

/** The BTC price at which the loan reaches `ltv`. */
export const priceForLtv = (loan: number, collateralBtc: number, ltv: number) => loan / (collateralBtc * ltv);

// Relative tolerance so float noise (0.7400000001 vs 0.74) never reads as a breach.
const EPS = 1e-9;
const atLeast = (a: number, b: number) => a >= b * (1 - EPS);
const above = (a: number, b: number) => a > b * (1 + EPS);

export function statusFor(ltv: number, i: Pick<LoanInput, 'targetLtv' | 'callLtv' | 'liquidationLtv'>): LoanStatus {
  if (atLeast(ltv, i.liquidationLtv)) return 'liquidation';
  if (i.callLtv !== null && atLeast(ltv, i.callLtv)) return 'call';
  if (above(ltv, i.targetLtv)) return 'above';
  return 'ok';
}

/** What it takes to bring LTV back to `target` at `price`: repay cash, or add BTC. */
export function topUpAt(loan: number, collateralBtc: number, price: number, target: number): TopUp {
  if (!above(ltvAt(loan, collateralBtc, price), target)) return { repay: 0, addBtc: 0 };
  return {
    repay: loan - target * collateralBtc * price,
    addBtc: loan / (target * price) - collateralBtc,
  };
}

/** Simple-interest balance after `days`. */
export const accrue = (loan: number, apr: number, days: number) => loan * (1 + (apr * days) / 365);

export const DEFAULT_DROPS = [0.1, 0.2, 0.3, 0.4, 0.5];
export const DEFAULT_DAYS = [30, 90, 180, 365];

export function computeLoan(i: LoanInput, now = new Date(), drops = DEFAULT_DROPS, days = DEFAULT_DAYS): LoanResult {
  const errs = validateLoan(i);
  if (errs.length) throw new RangeError(`invalid loan input: ${errs.join(', ')}`);
  const { loan: L, collateralBtc: C, price: P } = i;
  const ltv = ltvAt(L, C, P);
  const callPrice = i.callLtv !== null ? priceForLtv(L, C, i.callLtv) : null;
  const liquidationPrice = priceForLtv(L, C, i.liquidationLtv);
  return {
    ltv,
    status: statusFor(ltv, i),
    callPrice,
    liquidationPrice,
    dropToCall: callPrice !== null ? 1 - callPrice / P : null,
    dropToLiquidation: 1 - liquidationPrice / P,
    topUpNow: topUpAt(L, C, P, i.targetLtv),
    topUpAtCall: callPrice !== null ? topUpAt(L, C, callPrice, i.targetLtv) : null,
    cureDeadline: i.cureHours != null ? new Date(now.getTime() + i.cureHours * 3_600_000) : null,
    drops: drops.map((d) => {
      const price = P * (1 - d);
      const l = ltvAt(L, C, price);
      return { drop: d, price, ltv: l, status: statusFor(l, i), topUp: topUpAt(L, C, price, i.targetLtv) };
    }),
    projection: i.apr
      ? days.map((d) => {
          const loan = accrue(L, i.apr!, d);
          return {
            days: d,
            loan,
            ltv: ltvAt(loan, C, P),
            callPrice: i.callLtv !== null ? priceForLtv(loan, C, i.callLtv) : null,
            liquidationPrice: priceForLtv(loan, C, i.liquidationLtv),
          };
        })
      : [],
  };
}

export interface Preset extends LoanInput {
  id: string;
  name: string;
  kind: 'worked-example' | 'example' | 'lender';
  currency: string;
  estimates: (keyof LoanInput)[];
  notes: string;
  sources: { label: string; url: string }[];
  reviewed: string;
  /** Translated name and notes, keyed by language tag. */
  i18n?: Record<string, { name: string; notes: string }>;
}

import trump from '../presets/trump-media-blockchain-com.json' with { type: 'json' };
import typical from '../presets/typical-50-70-80.json' with { type: 'json' };
export const PRESETS: readonly Preset[] = [typical as Preset, trump as Preset];
