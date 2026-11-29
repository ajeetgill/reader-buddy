// Rules that must not be broken (AGENTS.md → "Rules that must not be broken").
// Each failure names the decision in docs/agents/DECISIONS.md that explains it.
// Read that decision before you change the rule or this test.
import { readFileSync, readdirSync, statSync } from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => readFileSync(path.join(ROOT, f), 'utf8');
const check = (pass, what, why) => console.log(pass ? `OK   ${what}` : `FAIL ${what}\n     → ${why}`);

// The catalog as the extension sees it
const ctx = { globalThis: {} };
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(read('extension/js/engine/model-catalog.js'), ctx);
const { model, revision, obsoleteURLs } = ctx.ReaderBuddyModels;

// --- I1 / D-001: the built-in voice computes in fp32
const ALLOWED_DTYPES = ['fp32'];   // add one only with a new decision that supersedes D-001
check(ALLOWED_DTYPES.includes(model.dtype), `the built-in voice model is fp32 (it is "${model.dtype}")`,
  'Half-precision makes the voice noisy. See D-001; a new dtype needs `npm run test:voice` and the user\'s sign-off.');
check(!/fp?16/i.test(model.file), `the model file is not a half-precision export (${model.file})`,
  'fp16, q4f16 and q8f16 exports compute in half precision (D-001).');

function jsFiles(dir) {
  return readdirSync(dir).flatMap(name => {
    const p = path.join(dir, name);
    return statSync(p).isDirectory() ? jsFiles(p) : /\.m?js$/.test(name) ? [p] : [];
  });
}
const literalDtypes = jsFiles(path.join(ROOT, 'extension', 'js'))
  .filter(f => !f.endsWith(path.join('engine', 'model-catalog.js')))
  .filter(f => /dtype\s*:\s*['"`]/.test(readFileSync(f, 'utf8')))
  .map(f => path.relative(ROOT, f));
check(!literalDtypes.length, 'only model-catalog.js chooses the dtype',
  `Hard-coded dtype in ${literalDtypes.join(', ')}. Use ReaderBuddyModels.model.dtype (D-001, D-002).`);

// --- I3 / D-002: the model is pinned, and the docs quote its real size
check(/^[0-9a-f]{40}$/.test(revision) && model.url.includes(`/resolve/${revision}/`) && model.url.endsWith(model.file),
  'the model URL is pinned to a full revision', 'Load models from a fixed revision, never from `main` (D-002).');
check(/^[0-9a-f]{64}$/.test(model.sha256) && Number.isInteger(model.bytes) && model.bytes > 0,
  'the model has a SHA-256 and a byte size', 'A download is only trusted when its size and hash match (D-002).');
check(!obsoleteURLs.includes(model.url), 'the current model is not listed as obsolete',
  'Files in obsoleteURLs are deleted from users\' machines at startup (D-002).');

// The built-in model's size is written "about N MB" in these docs (other
// sizes use other phrasing, such as "~400 MB" or "up to 500 MB").
const MB = Math.round(model.bytes / 1e6);
for (const doc of ['README.md', 'QUICKSTART.md', 'docs/privacy.md', 'docs/store-listing.md']) {
  const sizes = [...read(doc).matchAll(/\babout (\d+) MB\b/gi)].map(m => Number(m[1]));
  check(sizes.length > 0 && sizes.every(n => n === MB), `${doc} gives the voice download as about ${MB} MB`,
    `Found ${sizes.length ? sizes.map(n => `"about ${n} MB"`).join(', ') : 'no "about N MB"'}; the catalog says ${MB} MB (D-002).`);
}
check(!/\b\d{2,4} MB\b/.test(read('extension/js/options.js')), 'Settings computes the download size from the catalog',
  'Don\'t hard-code a size in options.js; use ReaderBuddyModels.model.bytes (D-002).');

// --- I2 / D-005: replay cache keys carry a version
const cache = read('extension/js/audio-cache-manager.js');
const version = Number((cache.match(/const AUDIO_CACHE_VERSION = (\d+);/) || [])[1]);
const keyLine = (cache.match(/generateCacheKey\([^)]*\)\s*\{[^}]*?const input = ([^;]+);/) || [])[1] || '';
check(version >= 2 && keyLine.includes('AUDIO_CACHE_VERSION'), `replay cache keys include AUDIO_CACHE_VERSION (${version})`,
  'Without it, audio from an older or broken voice keeps replaying from websites\' caches (D-005).');
