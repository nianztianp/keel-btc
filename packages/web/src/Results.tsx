import { reportToCsv, type ParsedInput, type Report, type RuleId, type UtxoResult } from '@keel-btc/exposure';
import { useState } from 'preact/hooks';
import { btcLocale, download, shorten } from './format.ts';
import { useI18n } from './i18n.ts';

const PAGE = 50;

function explorerTx(backend: string, txid: string): string | null {
  const m = /^Esplora (https?:\/\/.+)$/.exec(backend);
  if (!m) return null;
  return `${m[1]!.replace(/\/api$/, '')}/tx/${txid}`;
}

export function Results({ report, input }: { report: Report; input: ParsedInput }) {
  const { t, locale } = useI18n();
  const [all, setAll] = useState(false);
  const { totals } = report;
  const rules = Object.entries(totals.byRule) as [RuleId, { sats: number; count: number }][];
  const pctOf = (x: number) => (totals.sats ? (x / totals.sats) * 100 : 0);
  // Core may add rule ids the installed types do not know yet.
  const has = (r: string) => !!(totals.byRule as Record<string, unknown>)[r];
  const partial = !!(report as { partial?: boolean }).partial;
  const wallet = input.type === 'xpub' || input.type === 'descriptors';
  const shown = all ? report.utxos : report.utxos.slice(0, PAGE);
  const stamp = report.scannedAt.replace(/[:]/g, '').slice(0, 15);

  const reused = has('REUSE_SPENT') || has('SCRIPT_REVEALED') || has('KEY_SPENT_ELSEWHERE');
  const next: string[] = [reused ? 'next.calmReuse' : 'next.calm'];
  if (report.utxos.length === 0) {
    // Nothing to move: do not talk about coins that are not there.
    if (report.revealedEmpty.length) next.push('next.reuse');
  } else {
    if (reused || report.revealedEmpty.length) next.push('next.reuse');
    if (reused) next.push('next.move');
    if (has('P2TR_KEYPATH')) next.push('next.taproot');
    if (has('P2PK')) next.push('next.p2pk');
    if (has('XPUB_SHARED')) next.push('next.shared');
    if (report.utxos.filter((u) => u.status === 'exposed').length > 1) next.push('next.privacy');
    next.push('next.planner');
  }

  return (
    <section class="card stack results" aria-live="polite">
      <h2 class="h2">{t('result.title')}</h2>
      {report.utxos.length === 0 ? (
        <p class="big">{wallet ? t('result.noCoinsXpub') : t('result.noCoins')}</p>
      ) : (
        <>
          <p class="big">
            {totals.exposedSats > 0
              ? t('result.exposedOf', { exposed: btcLocale(totals.exposedSats, locale), total: btcLocale(totals.sats, locale) })
              : t(report.utxos.some((u) => u.notes.includes('SIBLING_CHECK_LIMITED')) ? 'result.allHiddenLimited' : 'result.allHidden')}
          </p>
          <div
            class="bar"
            role="img"
            aria-label={t('result.bar', {
              exposed: pctOf(totals.exposedSats).toFixed(1),
              unknown: pctOf(totals.unknownSats).toFixed(1),
              hidden: pctOf(totals.hiddenSats).toFixed(1),
            })}
          >
            <span class="seg exposed" style={{ width: `${pctOf(totals.exposedSats)}%` }} />
            <span class="seg unknown" style={{ width: `${pctOf(totals.unknownSats)}%` }} />
            <span class="seg hidden" style={{ width: `${pctOf(totals.hiddenSats)}%` }} />
          </div>
          <div class="legend small">
            <span><i class="dot exposed" /> {t('result.legend.exposed')} {btcLocale(totals.exposedSats, locale)} BTC</span>
            {totals.unknownSats > 0 && (
              <span><i class="dot unknown" /> {t('result.legend.unknown')} {btcLocale(totals.unknownSats, locale)} BTC</span>
            )}
            <span><i class="dot hidden" /> {t('result.legend.hidden')} {btcLocale(totals.hiddenSats, locale)} BTC</span>
          </div>

          <h3 class="h3">{t('result.byReason')}</h3>
          <ul class="reasons">
            {rules.map(([id, v]) => (
              <li key={id} class={`reason ${statusOfRule(report.utxos, id)}`}>
                <div class="reason-head">
                  <strong>{t(`rule.${id}.title`)}</strong>
                  <span class="num">
                    {btcLocale(v.sats, locale)} BTC · {v.count}
                  </span>
                </div>
                <p class="small">{t(`rule.${id}.body`)}</p>
              </li>
            ))}
          </ul>
        </>
      )}

      {partial && (
        <div class="alert warn" role="status">
          {t('result.partial')}
        </div>
      )}
      {report.revealedEmpty.length > 0 && (
        <div class="alert info">{t('result.revealedEmpty', { count: report.revealedEmpty.length })}</div>
      )}
      {report.warnings.map((w) => {
        const [code, ...rest] = w.split(':');
        return (
          <div class="alert warn small" key={w}>
            {t(`warning.${code}`, { detail: rest.join(':') })}
          </div>
        );
      })}

      <div class="next">
        <h3 class="h3">{t('next.title')}</h3>
        <ul>
          {next.map((k) => (
            <li key={k}>{t(k)}</li>
          ))}
        </ul>
      </div>

      {report.utxos.length > 0 && (
        <>
          <h3 class="h3">{t('result.coins', { count: report.utxos.length })}</h3>
          <div class="table-wrap">
            <table class="coins cards">
              <thead>
                <tr>
                  <th>{t('result.col.status')}</th>
                  <th class="num">{t('result.col.amount')}</th>
                  <th>{t('result.col.where')}</th>
                  <th>{t('result.col.reason')}</th>
                  <th>{t('result.col.evidence')}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((u, i) => (
                  <Row key={`${u.txid}:${u.vout}:${u.address ?? i}`} u={u} backend={report.backend} />
                ))}
              </tbody>
            </table>
          </div>
          {!all && report.utxos.length > PAGE && (
            <button class="ghost" onClick={() => setAll(true)}>
              {t('result.showAll', { count: report.utxos.length })}
            </button>
          )}
        </>
      )}

      <div class="row wrap-row">
        <span class="muted">{t('result.export')}:</span>
        <button class="ghost" onClick={() => download(`keel-report-${stamp}.json`, 'application/json', JSON.stringify(report, null, 2))}>
          {t('result.exportJson')}
        </button>
        <button class="ghost" onClick={() => download(`keel-report-${stamp}.csv`, 'text/csv', reportToCsv(report))}>
          {t('result.exportCsv')}
        </button>
      </div>
      <p class="small muted">
        {t('result.meta', {
          count: report.scriptsChecked,
          checked: report.scriptsChecked,
          backend: report.backend.replace(/^Esplora /, ''),
          rules: report.rulesVersion,
          time: new Date(report.scannedAt).toLocaleString(locale),
        })}
        {report.derivedKinds && ` ${t('result.derived', { kinds: report.derivedKinds.join(', ') })}`}
      </p>
    </section>
  );
}

function statusOfRule(utxos: UtxoResult[], id: RuleId) {
  return utxos.find((u) => u.ruleId === id)?.status ?? 'unknown';
}

function Row({ u, backend }: { u: UtxoResult; backend: string }) {
  const { t, locale } = useI18n();
  const aggregated = u.notes.some((n) => (n as string) === 'AGGREGATED');
  const where = u.address ?? (aggregated ? u.kind : `${u.kind} · ${shorten(u.txid)}:${u.vout}`);
  const link = u.evidence ? explorerTx(backend, u.evidence.txid) : null;
  return (
    <tr>
      <td data-label={t('result.col.status')}>
        <span class={`pill ${u.status}`}>{t(`status.${u.status}`)}</span>
      </td>
      <td class="num mono" data-label={t('result.col.amount')}>{btcLocale(u.value, locale)}</td>
      <td class="mono" data-label={t('result.col.where')}>
        <span title={u.address ?? u.scriptHex}>{shorten(where, 12, 8)}</span>
        {aggregated && <div class="small muted">{t('result.aggregatedWhere')}</div>}
        {u.path && <span class="muted small"> · {u.path}</span>}
      </td>
      <td data-label={t('result.col.reason')}>
        {t(`rule.${u.ruleId}.title`)}
        {u.notes
          .filter((n) => n !== 'TR_SCRIPT_PATH')
          .map((n) => (
            <div class="small muted" key={n}>
              {t(`note.${n}`)}
            </div>
          ))}
      </td>
      <td class="mono small" data-label={t('result.col.evidence')}>
        {u.evidence ? (
          link ? (
            <a href={link} target="_blank" rel="noreferrer noopener">
              {shorten(u.evidence.txid, 8, 6)}
            </a>
          ) : (
            <span title={u.evidence.txid}>{shorten(u.evidence.txid, 8, 6)}</span>
          )
        ) : (
          '—'
        )}
        {u.evidence && !u.evidence.confirmed && <span class="muted"> ({t('result.unconfirmedEvidence')})</span>}
      </td>
    </tr>
  );
}
