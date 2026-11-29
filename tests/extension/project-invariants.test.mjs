// Rules that must not be broken (AGENTS.md → "Rules that must not be broken").
// Each failure names the decision in docs/agents/DECISIONS.md that explains it.
// Read that decision before you change the rule or this test.
import { createHash } from 'crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = f => readFileSync(path.join(ROOT, f), 'utf8');
const check = (pass, what, why) => console.log(pass ? `OK   ${what}` : `FAIL ${what}\n     → ${why}`);

// The catalog as the extension sees it
const ctx = {};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(read('extension/js/engine/model-catalog.js'), ctx);
const { dtype, dir, files, model, revision, voiceBytes } = ctx.ReaderBuddyModels;

function jsFiles(folder) {
  return readdirSync(folder).flatMap(name => {
    const p = path.join(folder, name);
    return statSync(p).isDirectory() ? jsFiles(p) : /\.m?js$/.test(name) ? [p] : [];
  });
}
// The extension's own code (lib/ is vendored third-party code)
const ownCode = jsFiles(path.join(ROOT, 'extension', 'js')).map(f => [path.relative(ROOT, f), readFileSync(f, 'utf8')]);

// --- I1 / D-001: the built-in voice computes in fp32
const ALLOWED_DTYPES = ['fp32'];   // add one only with a new decision that supersedes D-001
check(ALLOWED_DTYPES.includes(dtype), `the built-in voice model is fp32 (it is "${dtype}")`,
  'Half-precision makes the voice noisy. See D-001; a new dtype needs `npm run test:voice` and the user\'s sign-off.');
check(!/fp?16/i.test(model.path), `the model file is not a half-precision export (${model.path})`,
  'fp16, q4f16 and q8f16 exports compute in half precision (D-001).');
const literalDtypes = ownCode.filter(([f, src]) => !f.endsWith('model-catalog.js') && /dtype\s*:\s*['"`]/.test(src)).map(([f]) => f);
check(!literalDtypes.length, 'only model-catalog.js chooses the dtype',
  `Hard-coded dtype in ${literalDtypes.join(', ')}. Use ReaderBuddyModels.dtype (D-001, D-002).`);

// --- I5 / D-009: the voice ships inside the extension; nothing is downloaded at runtime
const fetchesVoice = ownCode.filter(([, src]) => /huggingface\.co|hf\.co\b/.test(src)).map(([f]) => f);
check(!fetchesVoice.length, 'no extension code downloads voice files (no Hugging Face addresses)',
  `Found in ${fetchesVoice.join(', ')}. The voice ships in the package and loads from it (D-009).`);
check(read('.gitignore').split('\n').includes('extension/models/'), 'the voice files are kept out of git',
  'They are over 100 MB; tools/fetch-model.mjs puts them in place (D-009).');

// --- I3 / D-002: every packaged file is pinned, and the docs quote the real size
check(/^[0-9a-f]{40}$/.test(revision), 'the voice files come from a fixed repository revision',
  'tools/fetch-model.mjs must download from a fixed revision, never from `main` (D-002).');
check(files.length > 4 && files.every(f => /^[0-9a-f]{64}$/.test(f.sha256) && Number.isInteger(f.bytes) && f.bytes > 0),
  `every voice file (${files.length}) has a SHA-256 and a size`, 'A file is only packaged when its size and hash match (D-002).');
const voiceIds = [...read('extension/js/engine/kokoro.js').matchAll(/\['([a-z]{2}_[a-z]+)', '/g)].map(m => m[1]);
const missingVoices = voiceIds.filter(id => !files.some(f => f.path === `voices/${id}.bin`));
check(voiceIds.length === 11 && !missingVoices.length, 'every voice in VOICES (kokoro.js) is packaged',
  `Not in model-catalog.js: ${missingVoices.join(', ')} (D-009).`);

const modelsDir = path.join(ROOT, 'extension', dir);
if (existsSync(modelsDir)) {
  const wrong = files.filter(f => {
    const p = path.join(modelsDir, f.path);
    if (!existsSync(p) || statSync(p).size !== f.bytes) return true;
    return f.bytes < 10e6 && createHash('sha256').update(readFileSync(p)).digest('hex') !== f.sha256;   // the big one: by size here, fully by the fetch tool
  });
  check(!wrong.length, `the voice files in extension/${dir} match the catalog`,
    `Wrong or missing: ${wrong.map(f => f.path).join(', ')}. Run: node tools/fetch-model.mjs`);
} else {
  console.log(`OK   (extension/${dir} not fetched here; tools/package-extension.sh checks it before packaging)`);
}

// The voice's size is written "about N MB" in these docs (other sizes use
// other phrasing, such as "~400 MB" or "up to 500 MB")
const MB = Math.round(voiceBytes / 1e6);
for (const doc of ['README.md', 'QUICKSTART.md', 'docs/privacy.md', 'docs/store-listing.md']) {
  const sizes = [...read(doc).matchAll(/\babout (\d+) MB\b/gi)].map(m => Number(m[1]));
  check(sizes.length > 0 && sizes.every(n => n === MB), `${doc} gives the built-in voice as about ${MB} MB`,
    `Found ${sizes.length ? sizes.map(n => `"about ${n} MB"`).join(', ') : 'no "about N MB"'}; the catalog says ${MB} MB (D-002).`);
}
check(!/\b\d{2,4} MB\b/.test(read('extension/js/options.js')), 'Settings computes the voice size from the catalog',
  'Don\'t hard-code a size in options.js; use ReaderBuddyModels.voiceBytes (D-002).');

// --- I2 / D-005: replay cache keys carry a version
const cache = read('extension/js/audio-cache-manager.js');
const version = Number((cache.match(/const AUDIO_CACHE_VERSION = (\d+);/) || [])[1]);
const keyLine = (cache.match(/generateCacheKey\([^)]*\)\s*\{[^}]*?const input = ([^;]+);/) || [])[1] || '';
check(version >= 2 && keyLine.includes('AUDIO_CACHE_VERSION'), `replay cache keys include AUDIO_CACHE_VERSION (${version})`,
  'Without it, audio from an older or broken voice keeps replaying from websites\' caches (D-005).');
