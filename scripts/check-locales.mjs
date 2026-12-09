// Every locale must have exactly the keys of en.json and the same {placeholders}.
import { readFileSync } from 'node:fs';
const load = (l) => JSON.parse(readFileSync(new URL(`../locales/${l}.json`, import.meta.url), 'utf8'));
const en = load('en');
// '#one' keys are English singular forms; other languages do not need them.
const base = Object.fromEntries(Object.entries(en).filter(([k]) => !k.includes('#')));
const vars = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
let bad = 0;
for (const l of ['zh-TW', 'ja']) {
  const t = load(l);
  for (const k of Object.keys(base)) {
    if (!(k in t)) (bad++, console.error(`${l}: missing ${k}`));
    else if (vars(en[k]) !== vars(t[k])) (bad++, console.error(`${l}: placeholders differ in ${k}`));
  }
  for (const k of Object.keys(t)) if (!(k in base)) (bad++, console.error(`${l}: extra key ${k}`));
}
if (bad) process.exit(1);
console.log('locales ok');
