import { formatBtc } from '@keel-btc/exposure';

export { formatBtc };

/** Trim trailing zeros but keep at least 2 decimals: 1.50000000 → 1.50 */
export function btcShort(sats: number): string {
  const s = formatBtc(sats);
  return s.replace(/(\.\d\d\d*?)0+$/, '$1');
}

export function btcLocale(sats: number, locale: string): string {
  const [int, frac] = btcShort(sats).split('.');
  return `${Number(int).toLocaleString(locale)}.${frac}`;
}

/** Parse user-typed numbers: accepts full-width digits, commas and spaces. */
export function parseNum(s: string): number {
  const t = s.normalize('NFKC').replace(/[,\s_']/g, '').replace(/。/g, '.');
  if (t === '') return NaN;
  return Number(t);
}

export function money(v: number, currency: string, locale: string, roundUp = false): string {
  const big = Math.abs(v) >= 1000;
  let fd: number;
  try {
    fd = new Intl.NumberFormat(locale, { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    fd = 2;
  }
  const digits = big ? 0 : fd;
  const f = 10 ** digits;
  const x = roundUp ? Math.ceil(v * f - 1e-9) / f : v;
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: digits, minimumFractionDigits: digits }).format(x);
  } catch {
    return `${x.toLocaleString(locale, { maximumFractionDigits: digits })} ${currency}`;
  }
}

export const pct = (v: number, locale: string, digits = 1) =>
  new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: digits, minimumFractionDigits: digits }).format(v);

/** Round BTC amounts up to whole satoshis so a suggested top-up is never short. */
export const btcUp = (btc: number) => Math.ceil(btc * 1e8 - 1e-6);

export function shorten(s: string, head = 10, tail = 6): string {
  return s.length > head + tail + 1 ? `${s.slice(0, head)}…${s.slice(-tail)}` : s;
}

export function download(name: string, mime: string, body: string) {
  const url = URL.createObjectURL(new Blob([body], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** BTC amount for a suggested top-up, always rounded UP: 4 decimals from 1 BTC, ~6 significant digits (max 8 decimals) below. */
export function btcTopUp(btc: number): string {
  if (!(btc > 0)) return '0.00';
  const decimals = btc >= 1 ? 4 : Math.min(8, Math.max(4, 5 - Math.floor(Math.log10(btc))));
  const f = 10 ** decimals;
  const x = Math.ceil(btc * f - 1e-7) / f;
  return x.toFixed(decimals).replace(/(\.\d\d\d*?)0+$/, '$1');
}
