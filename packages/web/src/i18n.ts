import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import en from '../../../locales/en.json' with { type: 'json' };
import ja from '../../../locales/ja.json' with { type: 'json' };
import zhTW from '../../../locales/zh-TW.json' with { type: 'json' };

export type Lang = 'en' | 'zh-TW' | 'ja';
export type Key = keyof typeof en;
export const LANGS: Lang[] = ['en', 'zh-TW', 'ja'];
const TABLES: Record<Lang, Record<string, string>> = { en, 'zh-TW': zhTW, ja };

export function detectLang(): Lang {
  try {
    const saved = localStorage.getItem('keel.lang');
    if (saved && (LANGS as string[]).includes(saved)) return saved as Lang;
  } catch {
    /* storage disabled */
  }
  for (const l of navigator.languages ?? [navigator.language]) {
    const x = l.toLowerCase();
    if (x.startsWith('ja')) return 'ja';
    if (x.startsWith('zh')) return 'zh-TW';
    if (x.startsWith('en')) return 'en';
  }
  return 'en';
}

export function translate(lang: Lang, key: Key | string, vars?: Record<string, string | number>): string {
  const table = TABLES[lang];
    const one = vars?.count === 1 ? table[`${key}#one`] : undefined;
    const s = one ?? table[key] ?? (en as Record<string, string>)[key] ?? key;
  return vars ? s.replace(/\{(\w+)\}/g, (_, k: string) => (k in vars ? String(vars[k]) : `{${k}}`)) : s;
}

export interface I18n {
  lang: Lang;
  t: (key: Key | string, vars?: Record<string, string | number>) => string;
  /** BCP-47 tag for Intl */
  locale: string;
}
export const I18nContext = createContext<I18n>({ lang: 'en', t: (k, v) => translate('en', k, v), locale: 'en' });
export const useI18n = () => useContext(I18nContext);
