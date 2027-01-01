import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
const { name } = JSON.parse(readFileSync('app.config.json', 'utf8'));
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/renderer', { recursive: true });
const common = { bundle: true, logLevel: 'warning', target: 'es2022', sourcemap: 'linked' };
await Promise.all([
  build({ ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.cjs', platform: 'node', format: 'cjs', external: ['electron'] }),
  build({ ...common, entryPoints: ['src/main/preload.ts'], outfile: 'dist/preload.cjs', platform: 'node', format: 'cjs', external: ['electron'] }),
  build({ ...common, entryPoints: ['src/main/checker.ts'], outfile: 'dist/checker.cjs', platform: 'node', format: 'cjs', logOverride: { 'empty-import-meta': 'silent' } }),
  build({ ...common, entryPoints: ['src/renderer/app.ts'], outfile: 'dist/renderer/app.js', platform: 'browser', format: 'iife' }),
]);
// The grammar checker is Harper, by Automattic, used under the Apache License 2.0
cpSync('node_modules/harper.js/dist/harper_wasm_bg.wasm', 'dist/harper.wasm'); cpSync('node_modules/harper.js/LICENSE', 'dist/harper-LICENSE.txt');
cpSync('assets/fonts', 'dist/renderer/fonts', { recursive: true });
cpSync('src/renderer/style.css', 'dist/renderer/style.css');
writeFileSync('dist/renderer/index.html', readFileSync('src/renderer/index.html', 'utf8').replaceAll('%NAME%', name));
