import {
  BackendError,
  createEsploraBackend,
  parseInput,
  PUBLIC_ESPLORA,
  scan,
  ScanError,
  type Network,
  type ParsedInput,
  type Report,
  type ScanProgress,
  type SecretKind,
  type XpubKind,
} from '@keel-btc/exposure';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { isBlockedMixedContent } from './format.ts';
import { useI18n } from './i18n.ts';
import { Results } from './Results.tsx';

type Mode = 'own' | 'tor' | 'clearnet' | 'offline';
interface BackendPrefs {
  mode: Mode;
  url: string;
}

const EXAMPLES = [
  // Block 1 coinbase output: pay-to-pubkey and still unspent.
  { id: 'p2pk', value: '0e3e2357e806b6cdb1f70b54c3a3a17b6714ee1f0e68bebb44a74b1efd512098:0' },
  {
    id: 'zpub',
    value: 'zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs',
  },
];

function loadPrefs(): BackendPrefs {
  const onion = location.hostname.endsWith('.onion');
  try {
    const p = JSON.parse(localStorage.getItem('keel.backend') ?? 'null') as BackendPrefs | null;
    // A public server is never remembered: an old 'clearnet' value falls back to own node.
    if (p && p.mode === 'clearnet') return { mode: onion ? 'tor' : 'own', url: typeof p.url === 'string' ? p.url : '' };
    if (p && ['own', 'tor', 'offline'].includes(p.mode)) return p;
  } catch {
    /* ignore */
  }
  return { mode: onion ? 'tor' : 'own', url: '' };
}

const isWallet = (p: ParsedInput) => p.type === 'xpub' || p.type === 'descriptors';

export function ExposureTab() {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const [secret, setSecret] = useState<SecretKind | null>(null);
  const [prefs, setPrefs] = useState<BackendPrefs>(loadPrefs);
  const [ack, setAck] = useState(false);
  const [gap, setGap] = useState(20);
  const [xpubKind, setXpubKind] = useState<XpubKind | 'auto'>('auto');
  const [shared, setShared] = useState(false);
  const [testNet, setTestNet] = useState<Network>('testnet');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const abort = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [refusals, setRefusals] = useState(0);

  const parsed = useMemo(() => parseInput(text), [text]);
  const network: Network = 'network' in parsed && parsed.network !== 'mainnet' ? (parsed.network === 'regtest' ? 'regtest' : testNet) : 'mainnet';

  useEffect(() => {
    // Choosing clearnet is per visit: keep the last remembered own-node/Tor choice (and URL) instead.
    const saved: BackendPrefs = prefs.mode === 'clearnet' ? { mode: 'own', url: prefs.url } : prefs;
    try {
      localStorage.setItem('keel.backend', JSON.stringify(saved));
    } catch {
      /* ignore */
    }
  }, [prefs]);

  const accept = (value: string) => {
    const p = parseInput(value);
    if (p.type === 'secret') {
      // Preact skips the DOM write when state is unchanged, so clear the DOM directly.
      if (inputRef.current) inputRef.current.value = '';
      setText('');
      setRefusals((n) => n + 1);
      setSecret(p.secret);
      setReport(null);
      return;
    }
    // An empty event right after a refusal (multi-event paste, IME) must not hide the alert.
    if (value.trim() !== '') setSecret(null);
    setText(value);
  };

  const onFile = async (e: Event) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    (e.target as HTMLInputElement).value = '';
    if (!f || f.size > 5_000_000) return;
    accept(await f.text());
  };

  const baseUrl = (): string | null => {
    if (prefs.mode === 'own') return prefs.url.trim() || null;
    if (prefs.mode === 'tor') return network === 'mainnet' ? PUBLIC_ESPLORA.mainnet.onion : null;
    if (prefs.mode === 'clearnet') {
      if (network === 'mainnet') return PUBLIC_ESPLORA.mainnet.clearnet;
      if (network === 'signet') return PUBLIC_ESPLORA.signet.clearnet;
      if (network === 'testnet') return PUBLIC_ESPLORA.testnet.clearnet;
    }
    return null;
  };

  const scannable = !['empty', 'error', 'secret'].includes(parsed.type);
  const offlineOk = prefs.mode !== 'offline' || parsed.type === 'listunspent';
  const needAck = prefs.mode === 'clearnet' && isWallet(parsed);
  const canRun = scannable && offlineOk && (prefs.mode === 'offline' || !!baseUrl()) && (!needAck || ack) && !running;

  const disabledReason: string | null = running || canRun
    ? null
    : !scannable
      ? 'needInput'
      : !offlineOk
        ? 'offlineOnly'
        : prefs.mode !== 'offline' && !baseUrl()
          ? 'needUrl'
          : needAck && !ack
            ? 'needAck'
            : null;

  const run = async () => {
    if (!canRun) return;
    const ctl = new AbortController();
    abort.current = ctl;
    setRunning(true);
    setError(null);
    setReport(null);
    setProgress(null);
    try {
      const url = baseUrl();
      const backend =
        prefs.mode === 'offline' || !url
          ? undefined
          : createEsploraBackend({ baseUrl: url, signal: ctl.signal, concurrency: prefs.mode === 'own' ? 8 : 3 });
      const r = await scan(parsed, {
        backend,
        network,
        gapLimit: gap,
        xpubShared: shared,
        xpubKinds: xpubKind === 'auto' ? undefined : [xpubKind],
        onProgress: setProgress,
      });
      setReport(r);
    } catch (e) {
      setError(describeError(e, t, ctl.signal.aborted));
    } finally {
      setRunning(false);
      setProgress(null);
      abort.current = null;
    }
  };

  return (
    <section class="stack">
      <div class="calm">
        <strong>{t('calm.title')}</strong> {t('calm.body')}
      </div>

      <div class="card stack">
        <label for="input" class="h2">
          {t('input.label')}
        </label>
        <p class="muted">{t('input.help')}</p>
        <textarea
          id="input"
          ref={inputRef}
          rows={4}
          spellcheck={false}
          autocomplete="off"
          autocapitalize="off"
          placeholder={t('input.placeholder')}
          value={text}
          aria-describedby="input-shortcut input-detected"
          onInput={(e) => accept((e.target as HTMLTextAreaElement).value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void run();
            }
          }}
        />
        <div class="row wrap-row spread">
          <button type="button" class="ghost" onClick={() => fileRef.current?.click()}>
            {t('input.loadFile')}
          </button>
          <input ref={fileRef} type="file" accept=".txt,.csv,.json,text/*,application/json" hidden onChange={onFile} />
          {(text || secret) && (
            <button type="button" class="ghost small-btn" onClick={() => (setText(''), setSecret(null), setReport(null))}>
              {t('input.clear')}
            </button>
          )}
        </div>
        <div class="row wrap-row" role="group" aria-label={t('input.example')}>
          <span class="muted small">{t('input.example')}:</span>
          {EXAMPLES.map((x) => (
            <button key={x.id} type="button" class="chip" onClick={() => accept(x.value)}>
              {t(`example.${x.id}`)}
            </button>
          ))}
        </div>
        <p class="small muted">🔒 {t('input.never')}</p>
        <p class="small muted" id="input-shortcut">{t('input.shortcut')}</p>

        {secret && (
          <div class="alert danger" role="alert" key={refusals}>
            <strong>{t('secret.title')}</strong>
            <p>{t(`secret.${secret}`)}</p>
            <p class="small">{t('secret.advice')}</p>
          </div>
        )}
        <div id="input-detected" class="detected-live" aria-live="polite">
          <Detected parsed={parsed} />
        </div>
      </div>

      <fieldset class="card stack">
        <legend class="h2">{t('backend.title')}</legend>
        <Choice mode="own" prefs={prefs} setPrefs={setPrefs} label={t('backend.own')} help={t('backend.ownHelp')}>
          {prefs.mode === 'own' && (
            <>
              <input
                type="url"
                class="url"
                aria-label={t('backend.ownUrl')}
                placeholder="http://umbrel.local:3006/api"
                value={prefs.url}
                onInput={(e) => setPrefs({ ...prefs, url: (e.target as HTMLInputElement).value })}
              />
              {isBlockedMixedContent(location.protocol, prefs.url) && (
                <p class="small muted">
                  {t('backend.mixedContent', { download: '\u0001' })
                    .split('\u0001')
                    .flatMap((part, i) =>
                      i === 0
                        ? [part]
                        : [
                            <a href="https://github.com/nianztianp/keel-btc/releases/latest" rel="noreferrer noopener" target="_blank">
                              {t('backend.mixedContentDownload')}
                            </a>,
                            part,
                          ],
                    )}
                </p>
              )}
            </>
          )}
        </Choice>
        <Choice mode="tor" prefs={prefs} setPrefs={setPrefs} label={t('backend.tor')} help={t('backend.torHelp')} />
        <Choice mode="clearnet" prefs={prefs} setPrefs={setPrefs} label={t('backend.clearnet')}>
          {prefs.mode === 'clearnet' && (
            <div class={needAck ? 'alert warn' : 'small muted'}>
              {needAck ? t('backend.clearnetWarnXpub') : t('backend.clearnetWarnItems')}
              {needAck && (
                <label class="check">
                  <input type="checkbox" checked={ack} onChange={(e) => setAck((e.target as HTMLInputElement).checked)} />
                  {t('backend.clearnetAck')}
                </label>
              )}
            </div>
          )}
        </Choice>
        <Choice mode="offline" prefs={prefs} setPrefs={setPrefs} label={t('backend.offline')} help={t('backend.offlineHelp')}>
          {prefs.mode === 'offline' && scannable && !offlineOk && <div class="alert warn">{t('backend.offlineOnlyListunspent')}</div>}
        </Choice>

        <details>
          <summary>{t('advanced.title')}</summary>
          <div class="stack pad">
            <label class="field">
              <span>{t('advanced.gap')}</span>
              <input
                type="number"
                min={1}
                max={1000}
                value={gap}
                onInput={(e) => setGap(Math.max(1, Math.min(1000, Number((e.target as HTMLInputElement).value) || 20)))}
              />
            </label>
            <label class="field">
              <span>{t('advanced.xpubType')}</span>
              <select value={xpubKind} onChange={(e) => setXpubKind((e.target as HTMLSelectElement).value as XpubKind | 'auto')}>
                <option value="auto">{t('advanced.xpubAuto')}</option>
                <option value="p2pkh">Legacy (1…) — BIP44</option>
                <option value="p2sh-p2wpkh">Nested SegWit (3…) — BIP49</option>
                <option value="p2wpkh">Native SegWit (bc1q…) — BIP84</option>
                <option value="p2tr">Taproot (bc1p…) — BIP86</option>
              </select>
            </label>
            {network !== 'mainnet' && network !== 'regtest' && (
              <label class="field">
                <span>{t('advanced.network')}</span>
                <select value={testNet} onChange={(e) => setTestNet((e.target as HTMLSelectElement).value as Network)}>
                  <option value="testnet">testnet4</option>
                  <option value="signet">signet</option>
                </select>
              </label>
            )}
            <label class="check">
              <input type="checkbox" checked={shared} onChange={(e) => setShared((e.target as HTMLInputElement).checked)} />
              <span>
                {t('advanced.shared')}
                <span class="small muted block">{t('advanced.sharedHelp')}</span>
              </span>
            </label>
          </div>
        </details>

        <div class="row">
          <button class="primary" disabled={!canRun} onClick={run} aria-describedby={disabledReason ? 'why-disabled' : undefined}>
            {t('scan.button')}
          </button>
          {running && (
            <button class="ghost" onClick={() => abort.current?.abort()}>
              {t('scan.cancel')}
            </button>
          )}
          <span class="muted progress" role="status">
            {running && (
              <>
                <span class="spinner" />{' '}
                {progress?.phase === 'detect'
                  ? t('scan.detect')
                  : progress?.phase === 'details'
                    ? t('scan.details', { used: progress.used })
                    : t('scan.progress', {
                        count: progress?.checked ?? 0,
                        checked: progress?.checked ?? 0,
                        used: progress?.used ?? 0,
                      })}
              </>
            )}
          </span>
        </div>
        {disabledReason && (
          <p class="small muted" id="why-disabled">
            {t(`scan.disabledReason.${disabledReason}`)}
          </p>
        )}
        {error && (
          <div class="alert danger" role="alert">
            {error}
          </div>
        )}
      </fieldset>

      {report && <Results report={report} input={parsed} />}
    </section>
  );
}

function describeError(e: unknown, t: (k: string, v?: Record<string, string | number>) => string, aborted: boolean) {
  if (aborted) return t('scan.cancelled');
  if (e instanceof ScanError) {
    if (e.code === 'limit') return t('scan.limit');
    if (e.code === 'xpub-type-unknown') return t('error.xpub-type-unknown');
    const c = e.cause;
    if (c instanceof BackendError) {
      if (c.code === 'aborted') return t('scan.cancelled');
      if (c.code === 'rate-limited') return t('scan.rateLimited');
      if (c.code === 'network') return t('scan.network');
      return t('scan.failed', { detail: c.message });
    }
  }
  return t('scan.failed', { detail: (e as Error)?.message ?? String(e) });
}

function Choice(props: {
  mode: Mode;
  prefs: BackendPrefs;
  setPrefs: (p: BackendPrefs) => void;
  label: string;
  help?: string;
  children?: preact.ComponentChildren;
}) {
  const checked = props.prefs.mode === props.mode;
  return (
    <div class={checked ? 'choice on' : 'choice'}>
      <label class="check">
        <input type="radio" name="backend" checked={checked} onChange={() => props.setPrefs({ ...props.prefs, mode: props.mode })} />
        <span>
          {props.label}
          {props.help && <span class="small muted block">{props.help}</span>}
        </span>
      </label>
      {props.children}
    </div>
  );
}

function Detected({ parsed }: { parsed: ParsedInput }) {
  const { t } = useI18n();
  if (parsed.type === 'secret') return null;
  if (parsed.type === 'empty') return <p class="detected muted">{t('detected.empty')}</p>;
  if (parsed.type === 'error')
    return (
      <p class="detected bad">
        {t(`error.${parsed.code === 'unrecognized' && parsed.detail === 'one-xpub-at-a-time' ? 'one-xpub-at-a-time' : parsed.code}`, {
          detail: parsed.detail ?? '',
        })}
      </p>
    );
  const net = parsed.network !== 'mainnet' ? ` · ${t('detected.network', { network: parsed.network })}` : '';
  if (parsed.type === 'items')
    return (
      <div class="detected ok">
        ✓ {t('detected.items', { count: parsed.addresses.length + parsed.outpoints.length })}
        {net}
        {parsed.ignored.length > 0 && (
          <div class="small muted">
            {/* only the count: ignored tokens could be fragments of a secret */}
            {t('detected.itemsIgnored', { count: parsed.ignored.length })}
          </div>
        )}
      </div>
    );
  if (parsed.type === 'xpub')
    return <p class="detected ok">✓ {t('detected.xpub', { prefix: parsed.key.prefix })}{net}</p>;
  if (parsed.type === 'descriptors')
    return <p class="detected ok">✓ {t('detected.descriptors', { count: parsed.descriptors.length })}{net}</p>;
  return <p class="detected ok">✓ {t('detected.listunspent', { count: parsed.utxos.length })}{net}</p>;
}
