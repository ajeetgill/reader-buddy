// Rebuilds extension/lib/tts/: kokoro-js (with Transformers.js and the espeak
// phonemizer) bundled into one file, plus the ONNX Runtime WebAssembly files it
// loads at run time. The output is committed, so the extension still loads
// unpacked with no build step; run this only to update the libraries.
//
//   cd tools && npm install && npm run build:engine
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, statSync } from 'fs';
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'extension', 'lib', 'tts');
const require = createRequire(import.meta.url);
const pkgDir = (name) => { let d = path.dirname(require.resolve(name)); while (!(() => { try { return JSON.parse(readFileSync(path.join(d, 'package.json'))).name === name; } catch { return false; } })()) d = path.dirname(d); return d; };
const version = (name) => JSON.parse(readFileSync(path.join(pkgDir(name), 'package.json'))).version;

mkdirSync(OUT, { recursive: true });
await build({
  entryPoints: [path.join(HERE, 'engine-entry.js')],
  outfile: path.join(OUT, 'kokoro-engine.mjs'),
  bundle: true, format: 'esm', platform: 'browser', target: 'chrome120', minify: true, legalComments: 'none',
  logLevel: 'warning'
});

const transformers = pkgDir('@huggingface/transformers');
for (const f of ['ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm'])
  copyFileSync(path.join(transformers, 'dist', f), path.join(OUT, f));
copyFileSync(path.join(pkgDir('kokoro-js'), 'LICENSE'), path.join(OUT, 'LICENSE'));
const licenses = path.join(OUT, 'licenses');
mkdirSync(licenses, { recursive: true });
for (const [pkg, filename] of [
  ['@huggingface/transformers', 'Transformers-js.txt'],
  ['phonemizer', 'Phonemizer.txt']
]) {
  copyFileSync(path.join(pkgDir(pkg), 'LICENSE'), path.join(licenses, filename));
}

writeFileSync(path.join(OUT, 'VERSION'), [
  `kokoro-js ${version('kokoro-js')} (Apache-2.0)`,
  `@huggingface/transformers ${version('@huggingface/transformers')} (Apache-2.0), with onnxruntime-web ${version('onnxruntime-web')} (MIT)`,
  `phonemizer ${version('phonemizer')} (Apache-2.0; bundles espeak-ng, GPL-3.0-or-later)`,
  '',
  'Built by tools/build-engine.mjs. Do not edit these files by hand.',
  ''
].join('\n'));

for (const f of ['kokoro-engine.mjs', 'ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm'])
  console.log(`${(statSync(path.join(OUT, f)).size / 1e6).toFixed(1).padStart(6)} MB  ${f}`);
