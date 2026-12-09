import { build } from 'esbuild';
import { readFileSync, chmodSync } from 'node:fs';
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
await build({
  entryPoints: ['src/keel.ts'],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  outfile: 'dist/keel.js',
  banner: { js: '#!/usr/bin/env node' },
  define: { __KEEL_VERSION__: JSON.stringify(pkg.version) },
  legalComments: 'none',
});
chmodSync('dist/keel.js', 0o755);
console.log('built dist/keel.js');
