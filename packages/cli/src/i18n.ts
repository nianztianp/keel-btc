import en from '../../../locales/en.json' with { type: 'json' };
import ja from '../../../locales/ja.json' with { type: 'json' };
import zhTW from '../../../locales/zh-TW.json' with { type: 'json' };

export type Lang = 'en' | 'zh-TW' | 'ja';
const TABLES: Record<Lang, Record<string, string>> = { en, 'zh-TW': zhTW, ja };

export function pickLang(flag?: string): Lang {
  const v = (flag ?? process.env.KEEL_LANG ?? process.env.LC_ALL ?? process.env.LANG ?? '').toLowerCase();
  if (v.startsWith('ja')) return 'ja';
  if (v.startsWith('zh')) return 'zh-TW';
  return 'en';
}

export const makeT =
  (lang: Lang) =>
  (key: string, vars?: Record<string, string | number>): string => {
    const table = TABLES[lang];
    const one = vars?.count === 1 ? table[`${key}#one`] : undefined;
    const s = one ?? table[key] ?? (en as Record<string, string>)[key] ?? key;
    return vars ? s.replace(/\{(\w+)\}/g, (_, k: string) => (k in vars ? String(vars[k]) : `{${k}}`)) : s;
  };
