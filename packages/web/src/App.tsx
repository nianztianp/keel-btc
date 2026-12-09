import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ExposureTab } from './ExposureTab.tsx';
import { I18nContext, LANGS, detectLang, translate, type Lang } from './i18n.ts';
import { LoanTab } from './LoanTab.tsx';

type Tab = 'exposure' | 'loan';
const TABS: Tab[] = ['exposure', 'loan'];
const tabFromHash = (): Tab => (location.hash === '#loan' ? 'loan' : 'exposure');

declare const __KEEL_VERSION__: string;
const REPO = 'https://github.com/nianztianp/keel-btc';

export function App() {
  const [lang, setLang] = useState<Lang>(detectLang);
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const i18n = useMemo(
    () => ({ lang, locale: lang, t: (k: string, v?: Record<string, string | number>) => translate(lang, k, v) }),
    [lang],
  );
  const { t } = i18n;

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = `Keel — ${t('tab.exposure')} · ${t('tab.loan')}`;
    try {
      localStorage.setItem('keel.lang', lang);
    } catch {
      /* ignore */
    }
  }, [lang]);
  useEffect(() => {
    const on = () => setTab(tabFromHash());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  const go = (x: Tab) => {
    history.replaceState(null, '', x === 'loan' ? '#loan' : '#');
    setTab(x);
  };
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const onTabKey = (e: KeyboardEvent, x: Tab) => {
    const i = TABS.indexOf(x);
    let n = -1;
    if (e.key === 'ArrowRight') n = (i + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') n = (i - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = TABS.length - 1;
    if (n < 0) return;
    e.preventDefault();
    const target = TABS[n]!;
    go(target);
    tabRefs.current[target]?.focus();
  };

  return (
    <I18nContext.Provider value={i18n}>
      <header class="top">
        <div class="wrap top-row">
          <div class="brand">
            <svg viewBox="0 0 32 32" aria-hidden="true" class="logo">
              <path d="M4 12h24l-4 9H8z" fill="currentColor" opacity=".9" />
              <path d="M16 21v7M13 28h6" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" />
              <path d="M16 3v9M16 4l7 7h-7" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" />
            </svg>
            <div>
              <div class="brand-name">
                Keel <span class="brand-cjk">{lang === 'ja' ? '竜骨' : '龍骨'}</span>
              </div>
              <div class="brand-tag">{t('app.tagline')}</div>
            </div>
          </div>
          <label class="lang">
            <span class="sr-only">{t('lang.label')}</span>
            <select value={lang} onChange={(e) => setLang((e.target as HTMLSelectElement).value as Lang)}>
              {LANGS.map((l) => (
                <option value={l} key={l}>
                  {translate(l, 'meta.langName')}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div class="wrap tabs" role="tablist" aria-label={t('tab.listLabel')}>
          {TABS.map((x) => (
            <button
              key={x}
              ref={(el) => {
                tabRefs.current[x] = el;
              }}
              type="button"
              role="tab"
              id={`tab-${x}`}
              aria-controls={`panel-${x}`}
              aria-selected={tab === x}
              tabIndex={tab === x ? 0 : -1}
              class={tab === x ? 'tab active' : 'tab'}
              onClick={() => go(x)}
              onKeyDown={(e) => onTabKey(e, x)}
            >
              {t(`tab.${x}`)}
            </button>
          ))}
        </div>
      </header>
      <main class="wrap">
        <div role="tabpanel" id="panel-exposure" aria-labelledby="tab-exposure" hidden={tab !== 'exposure'}>
          <ExposureTab />
        </div>
        <div role="tabpanel" id="panel-loan" aria-labelledby="tab-loan" hidden={tab !== 'loan'}>
          <LoanTab />
        </div>
      </main>
      <footer class="wrap foot">
        <p>{t('footer.privacy')}</p>
        <p class="foot-items">
          <span class="nb">{t('footer.offline')}</span>
          <span class="nb">
            <a href={REPO} rel="noreferrer noopener" target="_blank">{t('footer.source')}</a>
          </span>
          <span class="nb">{t('footer.version', { version: __KEEL_VERSION__ })}</span>
        </p>
        <p class="muted small">{t('app.nameNote')}</p>
      </footer>
    </I18nContext.Provider>
  );
}
