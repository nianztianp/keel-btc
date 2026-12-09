import { useEffect, useMemo, useState } from 'preact/hooks';
import { ExposureTab } from './ExposureTab.tsx';
import { I18nContext, LANGS, detectLang, translate, type Lang } from './i18n.ts';
import { LoanTab } from './LoanTab.tsx';

type Tab = 'exposure' | 'loan';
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
        <nav class="wrap tabs" role="tablist">
          {(['exposure', 'loan'] as Tab[]).map((x) => (
            <button
              key={x}
              role="tab"
              aria-selected={tab === x}
              class={tab === x ? 'tab active' : 'tab'}
              onClick={() => go(x)}
            >
              {t(`tab.${x}`)}
            </button>
          ))}
        </nav>
      </header>
      <main class="wrap">
        <div hidden={tab !== 'exposure'}>
          <ExposureTab />
        </div>
        <div hidden={tab !== 'loan'}>
          <LoanTab />
        </div>
      </main>
      <footer class="wrap foot">
        <p>{t('footer.privacy')}</p>
        <p>
          {t('footer.offline')} · <a href={REPO} rel="noreferrer noopener" target="_blank">{t('footer.source')}</a> ·{' '}
          {t('footer.version', { version: __KEEL_VERSION__ })}
        </p>
        <p class="muted small">{t('app.nameNote')}</p>
      </footer>
    </I18nContext.Provider>
  );
}
