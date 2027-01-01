import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
const { name } = JSON.parse(readFileSync('app.config.json', 'utf8'));
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/renderer', { recursive: true });
// Pointing updates or voices at a server on this computer is for tests. A build for the public has no such switch.
const define = { TESTS_ALLOWED: JSON.stringify(!process.env.RELEASE || !!process.env.TEST_BUILD) };
const common = { bundle: true, logLevel: 'warning', target: 'es2022', sourcemap: 'linked' };
// The voice engine is ONNX Runtime, by Microsoft (MIT). Its compiled part sits beside the bundle, one folder for each kind of computer.
const ORT = 'node_modules/onnxruntime-node/bin/napi-v3', COMPUTERS = { 'darwin-arm64': ['onnxruntime_binding.node', 'libonnxruntime.1.21.0.dylib'], 'darwin-x64': ['onnxruntime_binding.node', 'libonnxruntime.1.21.0.dylib'], 'win32-x64': ['onnxruntime_binding.node', 'onnxruntime.dll'] };
const engine = { name: 'engine', setup(b) { b.onLoad({ filter: /onnxruntime-node[\\/]dist[\\/]binding\.js$/ }, async a => { const s = readFileSync(a.path, 'utf8'), t = s.replace('require(`../bin/napi-v3/${process.platform}/${process.arch}/onnxruntime_binding.node`)', "module.require(require('path').join(__dirname, 'ort', `${process.platform}-${process.arch}`, 'onnxruntime_binding.node'))"); if (s === t) throw new Error('The voice engine has changed. Look at scripts/build.mjs.'); return { contents: t, loader: 'js' }; }); } };
await Promise.all([
  build({ ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.cjs', define, platform: 'node', format: 'cjs', external: ['electron'] }),
  build({ ...common, entryPoints: ['src/main/preload.ts'], outfile: 'dist/preload.cjs', platform: 'node', format: 'cjs', external: ['electron'] }),
  build({ ...common, entryPoints: ['src/main/checker.ts'], outfile: 'dist/checker.cjs', platform: 'node', format: 'cjs', logOverride: { 'empty-import-meta': 'silent' } }),
  build({ ...common, entryPoints: ['src/main/voicework.ts'], outfile: 'dist/voicework.cjs', platform: 'node', format: 'cjs', plugins: [engine] }),
  build({ ...common, entryPoints: ['src/renderer/app.ts'], outfile: 'dist/renderer/app.js', platform: 'browser', format: 'iife' }),
]);
// The grammar checker is Harper, by Automattic, used under the Apache License 2.0
cpSync('node_modules/harper.js/dist/harper_wasm_bg.wasm', 'dist/harper.wasm'); cpSync('node_modules/harper.js/LICENSE', 'dist/harper-LICENSE.txt');
for (const [c, files] of Object.entries(COMPUTERS)) { mkdirSync(`dist/ort/${c}`, { recursive: true }); for (const f of files) cpSync(`${ORT}/${c.replace('-', '/')}/${f}`, `dist/ort/${c}/${f}`); }
cpSync('assets/voices', 'dist/voices', { recursive: true }); // how words sound: the misaki dictionaries, by hexgrad (Apache License 2.0)
cpSync('assets/shelf', 'dist/shelf', { recursive: true }); // where each script comes from and its license: src/shared/shelf.ts
cpSync('assets/fonts', 'dist/renderer/fonts', { recursive: true });
cpSync('src/renderer/style.css', 'dist/renderer/style.css');
writeFileSync('dist/renderer/index.html', readFileSync('src/renderer/index.html', 'utf8').replaceAll('%NAME%', name));
