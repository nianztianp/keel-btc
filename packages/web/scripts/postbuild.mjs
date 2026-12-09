// Inject a strict Content-Security-Policy with hashes of the inlined script and style,
// then print the SHA-256 of the final file so releases can publish it.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const file = new URL('../dist/index.html', import.meta.url);
let html = readFileSync(file, 'utf8');
const hash = (s) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;
const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => hash(m[1]));
const styles = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => hash(m[1]));
const csp = [
  "default-src 'none'",
  `script-src ${scripts.join(' ')}`,
  // inline style attributes (bar widths) need 'unsafe-inline' for style-src-attr only
  `style-src-elem ${styles.join(' ')}`,
  "style-src-attr 'unsafe-inline'",
  "img-src data:",
  // lookups go only to the backend the user picks: any http(s) origin, chosen at run time
  'connect-src https: http:',
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');
if (!html.includes('__KEEL_CSP__')) throw new Error('CSP placeholder missing');
html = html.replace('__KEEL_CSP__', csp);
writeFileSync(file, html);
const sha = createHash('sha256').update(html, 'utf8').digest('hex');
writeFileSync(new URL('../dist/SHA256SUMS', import.meta.url), `${sha}  keel.html\n`);
console.log(`keel.html  ${(Buffer.byteLength(html, 'utf8') / 1024).toFixed(0)} KiB  sha256 ${sha}`);
