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

/**
 * Parse user-typed numbers: full-width digits, spaces and underscores are ignored.
 * Commas are thousands separators only when every group after a comma has exactly 3 digits
 * (1,234,567.8). A single comma with no dot is a decimal point ("1,5" is 1.5). Anything else
 * that is ambiguous returns NaN, which the UI treats as invalid input.
 */
export function parseNum(s: string): number {
  const t = s.normalize('NFKC').replace(/[\s_']/g, '').replace(/。/g, '.');
  if (t === '') return NaN;
  if (!t.includes(',')) return Number(t);
  const commas = t.split(',').length - 1;
  if (!t.includes('.') && commas === 1 && !/^\d{1,3},\d{3}$/.test(t)) return Number(t.replace(',', '.'));
  const parts = t.split(',');
  const [first, ...rest] = parts;
  const lastInt = rest[rest.length - 1]!.split('.')[0]!;
  const groups = [...rest.slice(0, -1), lastInt];
  if (/^\d{1,3}$/.test(first!) && groups.every((g) => /^\d{3}$/.test(g))) return Number(t.replace(/,/g, ''));
  return NaN;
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

/** BTC amount for a suggested top-up: rounded UP to whole satoshis, shown like the CLI (8 decimals). */
export function btcTopUp(btc: number): string {
  return formatBtc(btc > 0 ? btcUp(btc) : 0);
}

/**
 * True when an https page would be blocked from fetching `url` (mixed content):
 * plain http:// to anything except localhost / 127.0.0.1 / [::1].
 */
export function isBlockedMixedContent(pageProtocol: string, url: string): boolean {
  if (pageProtocol !== 'https:') return false;
  const m = /^\s*http:\/\/([^/?#]*)/i.exec(url);
  if (!m) return false;
  const host = (m[1]!.split('@').pop() ?? '').replace(/:\d*$/, '').toLowerCase();
  return !(host === 'localhost' || host === '127.0.0.1' || host === '[::1]');
}
