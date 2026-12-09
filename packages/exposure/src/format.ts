import type { Report } from './types.ts';

/** Satoshis to a BTC string with 8 decimals, no float error. */
export function formatBtc(sats: number): string {
  const neg = sats < 0;
  const s = Math.abs(Math.trunc(sats)).toString().padStart(9, '0');
  return `${neg ? '-' : ''}${s.slice(0, -8)}.${s.slice(-8)}`;
}

/** CSV of every UTXO in a report, for spreadsheets. */
export function reportToCsv(r: Report): string {
  const head = ['status', 'rule', 'confidence', 'btc', 'sats', 'txid', 'vout', 'address', 'path', 'type', 'evidence_txid', 'notes'];
  const esc = (v: unknown) => {
    const s = v === undefined || v === null ? '' : String(v);
    // also neutralise spreadsheet formula injection
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  // An aggregated row has no real outpoint: leave txid and vout empty instead of '' and -1.
  const rows = r.utxos.map((u) =>
    [u.status, u.ruleId, u.confidence, formatBtc(u.value), u.value, u.aggregated ? '' : u.txid, u.aggregated ? '' : u.vout, u.address, u.path, u.kind, u.evidence?.txid, u.notes.join(' ')]
      .map(esc)
      .join(','),
  );
  return [head.join(','), ...rows].join('\n') + '\n';
}
