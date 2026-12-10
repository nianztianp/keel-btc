import { computeLoan, PRESETS, validateLoan, type LoanInput, type LoanResult, type LoanStatus } from '@keel-btc/loan';
import { useMemo, useState } from 'preact/hooks';
import { btcTopUp, money, parseNum, pct } from './format.ts';
import { useI18n } from './i18n.ts';

interface LoanForm {
  id: number;
  name: string;
  preset: string;
  currency: string;
  collateral: string;
  loan: string;
  price: string;
  target: string;
  call: string;
  liq: string;
  cure: string;
  apr: string;
}

const CURRENCIES = ['USD', 'JPY', 'TWD', 'EUR', 'GBP', 'HKD', 'CNY', 'AUD', 'CAD', 'CHF', 'SGD', 'KRW', 'USDT', 'USDC'];
const num = (x: number | null | undefined, scale = 1) => (x === null || x === undefined ? '' : String(+(x * scale).toFixed(6)));

function fromPreset(id: number, presetId: string, name: string): LoanForm {
  const p = PRESETS.find((x) => x.id === presetId) ?? PRESETS[0]!;
  return {
    id,
    name,
    preset: p.id,
    currency: p.currency,
    collateral: num(p.collateralBtc),
    loan: num(p.loan),
    price: num(p.price),
    target: num(p.targetLtv, 100),
    call: num(p.callLtv, 100),
    liq: num(p.liquidationLtv, 100),
    cure: num(p.cureHours),
    apr: num(p.apr, 100),
  };
}

function toInput(f: LoanForm): LoanInput {
  const opt = (s: string, scale = 1) => (s.trim() === '' ? null : parseNum(s) / scale);
  return {
    collateralBtc: parseNum(f.collateral),
    loan: parseNum(f.loan),
    price: parseNum(f.price),
    targetLtv: parseNum(f.target) / 100,
    callLtv: opt(f.call, 100),
    liquidationLtv: parseNum(f.liq) / 100,
    cureHours: opt(f.cure),
    apr: opt(f.apr, 100),
  };
}

export function LoanTab() {
  const { t } = useI18n();
  const [loans, setLoans] = useState<LoanForm[]>(() => [fromPreset(1, PRESETS[0]!.id, '')]);
  const update = (id: number, patch: Partial<LoanForm>) => setLoans((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));

  return (
    <section class="stack">
      <div class="card stack">
        <h2 class="h2">{t('loan.title')}</h2>
        <p class="muted">{t('loan.intro')}</p>
      </div>
      {loans.map((l, i) => (
        <LoanCard
          key={l.id}
          form={l}
          index={i}
          onChange={(p) => update(l.id, p)}
          onRemove={loans.length > 1 ? () => setLoans((ls) => ls.filter((x) => x.id !== l.id)) : undefined}
        />
      ))}
      <button
        class="ghost"
        onClick={() => setLoans((ls) => [...ls, { ...fromPreset(Math.max(...ls.map((x) => x.id)) + 1, 'custom', ''), preset: 'custom' }])}
      >
        + {t('loan.add')}
      </button>
      <p class="small muted">{t('loan.disclaimer')}</p>
    </section>
  );
}

function LoanCard(props: { form: LoanForm; index: number; onChange: (p: Partial<LoanForm>) => void; onRemove?: () => void }) {
  const { t, locale, lang } = useI18n();
  const f = props.form;
  const input = useMemo(() => toInput(f), [f]);
  const errors = validateLoan(input);
  const result = useMemo<LoanResult | null>(() => (errors.length ? null : computeLoan(input)), [input, errors.length]);
  const preset = PRESETS.find((p) => p.id === f.preset);
  const errId = (code: string) => `loan-${f.id}-err-${code}`;
  const FIELD_ERRORS: Partial<Record<keyof LoanForm, string[]>> = {
    collateral: ['collateral'],
    loan: ['loan'],
    price: ['price'],
    target: ['target-ltv', 'ltv-order'],
    call: ['call-ltv', 'ltv-order'],
    liq: ['liquidation-ltv', 'ltv-order'],
    cure: ['cure-hours'],
    apr: ['apr'],
  };
  const field = (k: keyof LoanForm, label: string, opts: { optional?: boolean; help?: string; est?: keyof LoanInput } = {}) => {
    const mine = (FIELD_ERRORS[k] ?? []).filter((c) => (errors as string[]).includes(c));
    const helpId = `loan-${f.id}-${k}-help`;
    const describedBy = [...mine.map(errId), opts.help ? helpId : ''].filter(Boolean).join(' ');
    return (
      <label class="field">
        <span>
          {label}
          {opts.optional && <span class="muted small"> ({t('loan.optional')})</span>}
          {preset && opts.est && preset.estimates.includes(opts.est) && <span class="tag">{t('loan.estimate')}</span>}
        </span>
        <input
          type="text"
          inputMode="decimal"
          value={f[k] as string}
          aria-invalid={mine.length > 0 ? 'true' : undefined}
          aria-describedby={describedBy || undefined}
          onInput={(e) => props.onChange({ [k]: (e.target as HTMLInputElement).value })}
        />
        {opts.help && (
          <span class="small muted" id={helpId}>
            {opts.help}
          </span>
        )}
      </label>
    );
  };

  return (
    <div class="card stack">
      <div class="row wrap-row spread">
        <label class="title-edit">
          <input
            class="title-input"
            type="text"
            aria-label={t('loan.name')}
            placeholder={t('loan.defaultName', { n: props.index + 1 })}
            value={f.name}
            onInput={(e) => props.onChange({ name: (e.target as HTMLInputElement).value })}
          />
          <span class="pencil" aria-hidden="true">✎</span>
        </label>
        <div class="row">
          <label class="field inline">
            <span>{t('loan.preset')}</span>
            <select
              value={f.preset}
              onChange={(e) => {
                const id = (e.target as HTMLSelectElement).value;
                props.onChange(id === 'custom' ? { preset: 'custom' } : { ...fromPreset(f.id, id, f.name) });
              }}
            >
              <option value="custom">{t('loan.preset.custom')}</option>
              {PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.i18n?.[lang]?.name ?? p.name}
                </option>
              ))}
            </select>
          </label>
          {props.onRemove && (
            <button class="link" onClick={props.onRemove}>
              {t('loan.remove')}
            </button>
          )}
        </div>
      </div>
      {preset?.kind === 'worked-example' && <p class="small muted">{t('loan.presetExample')}</p>}
      {preset && (
        <details class="preset-notes">
          <summary>{t('loan.presetNotes')}</summary>
          <p class="small">{preset.i18n?.[lang]?.notes ?? preset.notes}</p>
          <p class="small">
            {t('loan.sources')}:{' '}
            {preset.sources.map((s, i) => (
              <span key={s.url}>
                {i > 0 && ', '}
                <a href={s.url} target="_blank" rel="noreferrer noopener">
                  {s.label}
                </a>
              </span>
            ))}{' '}
            · {t('loan.reviewed', { date: preset.reviewed })}
          </p>
        </details>
      )}
      <div class="grid">
        {field('collateral', t('loan.collateral'), { est: 'collateralBtc' })}
        {field('loan', t('loan.balance'))}
        {field('price', t('loan.price'), { est: 'price', help: t('loan.priceHint') })}
        <label class="field">
          <span>{t('loan.currency')}</span>
          <select value={f.currency} onChange={(e) => props.onChange({ currency: (e.target as HTMLSelectElement).value })}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        {field('target', t('loan.targetLtv'))}
        {field('call', t('loan.callLtv'), { optional: true, help: t('loan.callLtvHelp') })}
        {field('liq', t('loan.liqLtv'))}
        {field('cure', t('loan.cure'), { optional: true })}
        {field('apr', t('loan.apr'), { optional: true, est: 'apr' })}
      </div>
      {errors.length > 0 && (
        <ul class="alert warn small" role="alert">
          {errors.map((e) => (
            <li key={e} id={errId(e)}>
              {t(`loan.err.${e}`)}
            </li>
          ))}
        </ul>
      )}
      {result && <LoanResultView input={input} r={result} currency={toCurrencyCode(f.currency)} locale={locale} />}
    </div>
  );
}

/** Intl needs ISO 4217; stablecoins display as USD. */
const toCurrencyCode = (c: string) => (c === 'USDT' || c === 'USDC' ? 'USD' : c);

function LoanResultView({ input, r, currency, locale }: { input: LoanInput; r: LoanResult; currency: string; locale: string }) {
  const { t } = useI18n();
  const m = (v: number, up = false) => money(v, currency, locale, up);
  const away = (d: number) => (d >= 0 ? t('loan.fallOf', { pct: pct(d, locale) }) : t('loan.riseOf', { pct: pct(-d, locale) }));
  const topUp = (x: { repay: number; addBtc: number }) =>
    t('loan.repayOr', { cash: m(x.repay, true), btc: btcTopUp(x.addBtc) });
  const target = pct(input.targetLtv, locale, 0);
  return (
    <div class="stack">
      <div class="kpis">
        <Kpi label={t('loan.ltvNow')} value={pct(r.ltv, locale)} sub={<StatusPill s={r.status} />} />
        <Kpi
          label={t('loan.callAt')}
          value={r.callPrice !== null ? m(r.callPrice, true) : t('loan.notDisclosed')}
          sub={r.dropToCall !== null ? away(r.dropToCall) : ''}
          tone="call"
        />
        <Kpi label={t('loan.liqAt')} value={m(r.liquidationPrice, true)} sub={away(r.dropToLiquidation)} tone="liquidation" />
      </div>
      <div class="stack tight">
        <p>
          <strong>{t('loan.topUpNow', { target })}:</strong>{' '}
          {r.topUpNow.repay > 0 ? topUp(r.topUpNow) : t('loan.noTopUp')}
        </p>
        {r.topUpAtCall && r.status === 'ok' && (
          <p>
            <strong>{t('loan.topUpAtCall', { target })}:</strong> {topUp(r.topUpAtCall)}
          </p>
        )}
        {r.cureDeadline && (
          <p class="muted">
            {t('loan.cureBy', { time: r.cureDeadline.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }) })}
          </p>
        )}
      </div>
      <h3 class="h3">{t('loan.table.title')}</h3>
      <div class="table-wrap">
        <table class="cards drops">
          <thead>
            <tr>
              <th>{t('loan.table.drop')}</th>
              <th class="num hide-sm">{t('loan.table.price')}</th>
              <th class="num hide-sm">{t('loan.table.ltv')}</th>
              <th>{t('loan.table.status')}</th>
              <th>{t('loan.table.topup')}</th>
            </tr>
          </thead>
          <tbody>
            {r.drops.map((d) => (
              <tr key={d.drop}>
                <td data-label={t('loan.table.drop')}>−{pct(d.drop, locale, 0)}</td>
                <td class="num hide-sm" data-label={t('loan.table.price')}>{m(d.price)}</td>
                <td class="num hide-sm" data-label={t('loan.table.ltv')}>{pct(d.ltv, locale)}</td>
                <td data-label={t('loan.table.status')}>
                  <StatusPill s={d.status} />
                </td>
                <td class="small" data-label={t('loan.table.topup')}>{d.topUp.repay > 0 ? topUp(d.topUp) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {r.projection.length > 0 && (
        <>
          <h3 class="h3">{t('loan.proj.title')}</h3>
          <div class="table-wrap">
            <table class="cards days">
              <thead>
                <tr>
                  <th>{t('loan.proj.days')}</th>
                  <th class="num">{t('loan.proj.balance')}</th>
                  <th class="num">{t('loan.table.ltv')}</th>
                  <th class="num">{t('loan.callAt')}</th>
                  <th class="num">{t('loan.liqAt')}</th>
                </tr>
              </thead>
              <tbody>
                {r.projection.map((p) => (
                  <tr key={p.days}>
                    <td class="nw" data-label={t('loan.proj.days')}>{t('loan.proj.daysN', { n: p.days, count: p.days })}</td>
                    <td class="num" data-label={t('loan.proj.balance')}>{m(p.loan)}</td>
                    <td class="num" data-label={t('loan.table.ltv')}>{pct(p.ltv, locale)}</td>
                    <td class="num" data-label={t('loan.callAt')}>{p.callPrice !== null ? m(p.callPrice, true) : '—'}</td>
                    <td class="num" data-label={t('loan.liqAt')}>{m(p.liquidationPrice, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function Kpi(props: { label: string; value: string; sub?: preact.ComponentChildren; tone?: string }) {
  return (
    <div class={`kpi ${props.tone ?? ''}`}>
      <div class="small muted">{props.label}</div>
      <div class="kpi-value">{props.value}</div>
      <div class="small">{props.sub}</div>
    </div>
  );
}

function StatusPill({ s }: { s: LoanStatus }) {
  const { t } = useI18n();
  return <span class={`pill loan-${s}`}>{t(`loan.status.${s}`)}</span>;
}
