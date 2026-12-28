// Baut die fertige App in den Ordner „docs“: node build.mjs
import { build } from 'esbuild';
import { cpSync, rmSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
rmSync('docs', { recursive: true, force: true });
cpSync('public', 'docs', { recursive: true });
await build({ entryPoints: ['src/app.js'], bundle: true, minify: true, format: 'iife', target: 'safari17', outfile: 'docs/app.js', external: ['node:fs', 'node:crypto', 'fs', 'path', 'crypto'], define: { 'process.versions.node': 'undefined' }, logOverride: { 'empty-import-meta': 'silent' } });
cpSync('src/app.css', 'docs/app.css');
cpSync('node_modules/sql.js/dist/sql-wasm.wasm', 'docs/sql-wasm.wasm');
const f = 'node_modules/@fontsource-variable/familjen-grotesk/files/familjen-grotesk-latin';
cpSync(f + '-wght-normal.woff2', 'docs/familjen.woff2'); cpSync(f + '-ext-wght-normal.woff2', 'docs/familjen-ext.woff2');
const files = readdirSync('docs').filter(x => x[0] !== '.' && x !== 'sw.js' && x !== 'index.html').sort(), hash = createHash('sha1');
for (const x of [...files, 'index.html', 'sw.js']) hash.update(readFileSync('docs/' + x));
const v = 'kastl-' + hash.digest('hex').slice(0, 10);
writeFileSync('docs/sw.js', readFileSync('docs/sw.js', 'utf8').replace('__VERSION__', v).replace('__FILES__', JSON.stringify(['./', ...files])));
console.log('Fertig:', v);
