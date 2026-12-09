import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
  BackendError,
  createEsploraBackend,
  formatBtc,
  parseInput,
  PUBLIC_ESPLORA,
  reportToCsv,
  RULES,
  scan,
  ScanError,
  type Network,
  type Report,
  type XpubKind,
} from '@keel-btc/exposure';
import { computeLoan, PRESETS, validateLoan, type LoanInput } from '@keel-btc/loan';
import { makeT, pickLang } from './i18n.ts';

declare const __KEEL_VERSION__: string;
const VERSION = typeof __KEEL_VERSION__ === 'string' ? __KEEL_VERSION__ : 'dev';

export interface Io {
  out: (s: string) => void;
  err: (s: string) => void;
  stdin: () => string;
  env: Record<string, string | undefined>;
  isTTY: boolean;
}

const nodeIo: Io = {
  out: (s) => process.stdout.write(s + '\n'),
  err: (s) => process.stderr.write(s + '\n'),
  stdin: () => readFileSync(0, 'utf8'),
  env: process.env,
  isTTY: !!process.stdout.isTTY,
};

export async function main(argv: string[], io: Io = nodeIo): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
        lang: { type: 'string' },
        'no-color': { type: 'boolean' },
        json: { type: 'boolean' },
        csv: { type: 'boolean' },
        file: { type: 'string', short: 'f' },
        backend: { type: 'string' },
        onion: { type: 'boolean' },
        public: { type: 'boolean' },
        network: { type: 'string' },
        gap: { type: 'string' },
        type: { type: 'string', multiple: true },
        shared: { type: 'boolean' },
        preset: { type: 'string' },
        collateral: { type: 'string' },
        loan: { type: 'string' },
        price: { type: 'string' },
        target: { type: 'string' },
        call: { type: 'string' },
        liquidation: { type: 'string' },
        cure: { type: 'string' },
        apr: { type: 'string' },
        currency: { type: 'string' },
      },
    });
  } catch (e) {
    io.err((e as Error).message);
    return 2;
  }
  const { values: o, positionals } = parsed;
  const t = makeT(pickLang(o.lang));
  const color = io.isTTY && !o['no-color'] && !io.env.NO_COLOR;
  const c = (code: string, s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);

  if (o.version) return io.out(VERSION), 0;
  const [cmd, ...rest] = positionals;
  if (o.help || !cmd) return io.out(t('cli.help')), cmd || o.help ? 0 : 2;

  if (cmd === 'rules') {
    for (const r of RULES) io.out(`${c('1', r.id.padEnd(16))} ${r.status.padEnd(8)} ${r.when.padEnd(18)} ${r.scriptTypes.join(',')}\n  ${t(`rule.${r.id}.body`)}`);
    return 0;
  }

  if (cmd === 'loan') return runLoan(o, io, t, c);

  if (cmd !== 'scan') {
    io.err(t('cli.help'));
    return 2;
  }

  // ---- scan ----
  let text: string;
  if (o.file) text = readFileSync(o.file, 'utf8');
  else if (rest[0] === '-') text = io.stdin();
  else text = rest.join('\n');
  const input = parseInput(text);
  if (input.type === 'empty') return io.err(t('cli.noInput')), 2;
  if (input.type === 'secret') return io.err(`${t('secret.title')}\n${t(`secret.${input.secret}`)}`), 3;
  if (input.type === 'error')
    return io.err(t(`error.${input.detail === 'one-xpub-at-a-time' ? 'one-xpub-at-a-time' : input.code}`, { detail: input.detail ?? '' })), 2;

  const network = (o.network as Network | undefined) ?? input.network;
  const url =
    o.backend ??
    io.env.KEEL_ESPLORA ??
    (o.onion && network === 'mainnet' ? PUBLIC_ESPLORA.mainnet.onion : undefined) ??
    (o.public
      ? network === 'mainnet'
        ? PUBLIC_ESPLORA.mainnet.clearnet
        : network === 'signet'
          ? PUBLIC_ESPLORA.signet.clearnet
          : PUBLIC_ESPLORA.testnet.clearnet
      : undefined);
  if (!url && input.type !== 'listunspent') return io.err(t('cli.needBackend')), 2;
  if (o.public && !o.backend && (input.type === 'xpub' || input.type === 'descriptors')) io.err(c('33', t('cli.publicWarnXpub')));

  const gap = o.gap ? Number(o.gap) : 20;
  let report: Report;
  try {
    report = await scan(input, {
      backend: url ? createEsploraBackend({ baseUrl: url, concurrency: o.backend || io.env.KEEL_ESPLORA ? 8 : 3 }) : undefined,
      network,
      gapLimit: Number.isFinite(gap) ? gap : 20,
      xpubShared: !!o.shared,
      xpubKinds: o.type as XpubKind[] | undefined,
      onProgress: io.isTTY && !o.json && !o.csv ? (p) => process.stderr.write(`\r${t('scan.progress', { checked: p.checked, used: p.used })}   `) : undefined,
    });
  } catch (e) {
    if (io.isTTY) process.stderr.write('\n');
    const cause = e instanceof ScanError ? e.cause : e;
    if (e instanceof ScanError && e.code === 'limit') io.err(t('scan.limit'));
    else if (cause instanceof BackendError && cause.code === 'rate-limited') io.err(t('scan.rateLimited'));
    else if (cause instanceof BackendError && cause.code === 'network') io.err(t('scan.network'));
    else io.err(t('scan.failed', { detail: (cause as Error)?.message ?? String(cause) }));
    return 1;
  }
  if (io.isTTY && !o.json && !o.csv) process.stderr.write('\r\x1b[K');
  if (o.json) return io.out(JSON.stringify(report, null, 2)), 0;
  if (o.csv) return io.out(reportToCsv(report).trimEnd()), 0;
  printReport(report, io, t, c);
  return 0;
}

function printReport(r: Report, io: Io, t: ReturnType<typeof makeT>, c: (code: string, s: string) => string) {
  const tone = (s: string) => (s === 'exposed' ? '33' : s === 'hidden' ? '32' : '90');
  io.out(c('1', t('cli.summary')));
  if (!r.utxos.length) io.out(t('result.noCoins'));
  else {
    io.out(
      r.totals.exposedSats > 0
        ? t('result.exposedOf', { exposed: formatBtc(r.totals.exposedSats), total: formatBtc(r.totals.sats) })
        : t('result.allHidden'),
    );
    for (const [id, v] of Object.entries(r.totals.byRule)) {
      const st = RULES.find((x) => x.id === id)!.status;
      io.out(`  ${c(tone(st), t(`status.${st}`).padEnd(12))} ${formatBtc(v.sats).padStart(18)} BTC  ${String(v.count).padStart(4)}  ${t(`rule.${id}.title`)}`);
    }
    io.out('');
    for (const u of r.utxos) {
      const where = u.address ?? `${u.kind} ${u.txid}:${u.vout}`;
      io.out(
        `${c(tone(u.status), t(`status.${u.status}`).padEnd(12))} ${formatBtc(u.value).padStart(18)}  ${where}${u.path ? ` (${u.path})` : ''}  ${t(`rule.${u.ruleId}.title`)}${u.evidence ? `  ← ${u.evidence.txid}` : ''}`,
      );
    }
  }
  if (r.revealedEmpty.length) io.out(`\n${t('result.revealedEmpty', { count: r.revealedEmpty.length })}`);
  for (const w of r.warnings) {
    const [code, ...detail] = w.split(':');
    io.out(c('33', t(`warning.${code}`, { detail: detail.join(':') })));
  }
  io.out(
    c('90', `\n${t('result.meta', { checked: r.scriptsChecked, backend: r.backend.replace(/^Esplora /, ''), rules: r.rulesVersion, time: r.scannedAt })}`),
  );
  io.out(c('90', t('next.calm')));
}

function runLoan(o: Record<string, unknown>, io: Io, t: ReturnType<typeof makeT>, c: (code: string, s: string) => string): number {
  const num = (v: unknown) => (v === undefined ? undefined : Number(String(v).replace(/[,_]/g, '')));
  const pctv = (v: unknown) => (v === undefined ? undefined : Number(String(v).replace('%', '')) / 100);
  let base: Partial<LoanInput> & { currency?: string } = {};
  if (o.preset) {
    const p = PRESETS.find((x) => x.id === o.preset);
    if (!p) return io.err(t('cli.unknownPreset', { list: PRESETS.map((x) => x.id).join(', ') })), 2;
    base = { ...p };
  }
  const input: Partial<LoanInput> = {
    collateralBtc: num(o.collateral) ?? base.collateralBtc,
    loan: num(o.loan) ?? base.loan,
    price: num(o.price) ?? base.price,
    targetLtv: pctv(o.target) ?? base.targetLtv,
    callLtv: o.call === undefined ? (base.callLtv ?? null) : o.call === '' ? null : pctv(o.call)!,
    liquidationLtv: pctv(o.liquidation) ?? base.liquidationLtv,
    cureHours: num(o.cure) ?? base.cureHours ?? null,
    apr: pctv(o.apr) ?? base.apr ?? null,
  };
  const missing = (['collateralBtc', 'loan', 'price', 'targetLtv', 'liquidationLtv'] as const).filter((k) => input[k] === undefined);
  if (missing.length) return io.err(t('cli.missingLoan', { list: missing.join(', ') })), 2;
  const errs = validateLoan(input as LoanInput);
  if (errs.length) return io.err(errs.map((e) => t(`loan.err.${e}`)).join('\n')), 2;
  const r = computeLoan(input as LoanInput);
  if (o.json) return io.out(JSON.stringify({ input, result: r }, null, 2)), 0;
  const cur = String(o.currency ?? base.currency ?? 'USD');
  const fmt = (v: number, up = false) => {
    try {
      const big = Math.abs(v) >= 1000;
      const x = up ? Math.ceil(v * (big ? 1 : 100) - 1e-9) / (big ? 1 : 100) : v;
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: cur, maximumFractionDigits: big ? 0 : 2 }).format(x);
    } catch {
      return `${v.toFixed(2)} ${cur}`;
    }
  };
  const p = (v: number) => `${(v * 100).toFixed(1)}%`;
  const btc = (x: number) => formatBtc(Math.ceil(x * 1e8 - 1e-6));
  const away = (d: number) => (d >= 0 ? t('loan.fallOf', { pct: p(d) }) : t('loan.riseOf', { pct: p(-d) }));
  io.out(`${t('loan.ltvNow')}: ${c('1', p(r.ltv))}  ${t(`loan.status.${r.status}`)}`);
  io.out(`${t('loan.callAt')}: ${r.callPrice !== null ? `${c('33', fmt(r.callPrice))}  (${away(r.dropToCall!)})` : t('loan.notDisclosed')}`);
  io.out(`${t('loan.liqAt')}: ${c('31', fmt(r.liquidationPrice))}  (${away(r.dropToLiquidation)})`);
  const target = p(input.targetLtv!);
  io.out(
    `${t('loan.topUpNow', { target })}: ${r.topUpNow.repay > 0 ? t('loan.repayOr', { cash: fmt(r.topUpNow.repay, true), btc: btc(r.topUpNow.addBtc) }) : t('loan.noTopUp')}`,
  );
  if (r.topUpAtCall && r.status === 'ok')
    io.out(`${t('loan.topUpAtCall', { target })}: ${t('loan.repayOr', { cash: fmt(r.topUpAtCall.repay, true), btc: btc(r.topUpAtCall.addBtc) })}`);
  if (r.cureDeadline) io.out(t('loan.cureBy', { time: r.cureDeadline.toLocaleString() }));
  io.out(`\n${c('1', t('loan.table.title'))}`);
  for (const d of r.drops)
    io.out(
      `  -${String(Math.round(d.drop * 100)).padStart(2)}%  ${fmt(d.price).padStart(14)}  ${p(d.ltv).padStart(7)}  ${t(`loan.status.${d.status}`).padEnd(22)} ${d.topUp.repay > 0 ? t('loan.repayOr', { cash: fmt(d.topUp.repay, true), btc: btc(d.topUp.addBtc) }) : ''}`,
    );
  if (r.projection.length) {
    io.out(`\n${c('1', t('loan.proj.title'))}`);
    for (const x of r.projection)
      io.out(`  ${t('loan.proj.daysN', { n: x.days }).padEnd(10)} ${fmt(x.loan).padStart(14)}  ${p(x.ltv).padStart(7)}  ${t('loan.liqAt')} ${fmt(x.liquidationPrice)}`);
  }
  io.out(c('90', `\n${t('loan.disclaimer')}`));
  return 0;
}
