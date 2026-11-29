// Puts the natural voice's files into extension/models/kokoro/, where the
// extension loads them from. The voice ships inside the extension
// (docs/agents/DECISIONS.md D-009), but its files are too large for git, so
// run this once after cloning, and again whenever model-catalog.js changes.
//
//   node tools/fetch-model.mjs            download whatever is missing or wrong
//   node tools/fetch-model.mjs --verify   only check (exit 1 if anything is off)
//
// Every file is pinned by size and SHA-256 in extension/js/engine/model-catalog.js
// and downloaded from that exact repository revision. Node built-ins only.
import { createHash } from 'crypto';
import { createReadStream, createWriteStream, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'fs';
import path from 'path';
import { Readable, Transform } from 'stream';
import { pipeline } from 'stream/promises';
import { fileURLToPath } from 'url';
import vm from 'vm';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = {};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(readFileSync(path.join(ROOT, 'extension', 'js', 'engine', 'model-catalog.js'), 'utf8'), ctx);
const { id, revision, dir, files, voiceBytes } = ctx.ReaderBuddyModels;
const DEST = path.join(ROOT, 'extension', dir);
const verifyOnly = process.argv.includes('--verify');
const mb = bytes => `${(bytes / 1e6).toFixed(1)} MB`;

function sha256(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(file).on('data', d => hash.update(d)).on('end', () => resolve(hash.digest('hex'))).on('error', reject);
  });
}

// null if the file is there and correct, otherwise what's wrong with it
async function problem(file) {
  const target = path.join(DEST, file.path);
  let size;
  try { size = statSync(target).size; } catch { return 'missing'; }
  if (size !== file.bytes) return `wrong size (${size} bytes, expected ${file.bytes})`;
  return (await sha256(target)) === file.sha256 ? null : 'wrong checksum';
}

async function download(file) {
  const url = `https://huggingface.co/${id}/resolve/${revision}/${file.path}`;
  const target = path.join(DEST, file.path);
  const part = `${target}.part`;
  mkdirSync(path.dirname(target), { recursive: true });
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`${file.path}: HTTP ${response.status} from ${url}`);
  let received = 0, shown = -1;
  const started = Date.now();
  const progress = new Transform({
    transform(chunk, _, done) {
      received += chunk.length;
      const percent = Math.floor(100 * received / file.bytes);
      if (file.bytes > 10e6 && percent !== shown && process.stdout.isTTY) {
        shown = percent;
        const rate = received / 1e6 / Math.max(0.001, (Date.now() - started) / 1000);
        process.stdout.write(`\r  ${file.path}: ${percent}% of ${mb(file.bytes)} (${rate.toFixed(1)} MB/s)   `);
      }
      done(null, chunk);
    }
  });
  try {
    await pipeline(Readable.fromWeb(response.body), progress, createWriteStream(part));
    if (process.stdout.isTTY && file.bytes > 10e6) process.stdout.write('\n');
    if (received !== file.bytes) throw new Error(`${file.path}: got ${received} bytes, expected ${file.bytes}`);
    if ((await sha256(part)) !== file.sha256) throw new Error(`${file.path}: checksum doesn't match the catalog`);
    renameSync(part, target);
  } catch (error) {
    rmSync(part, { force: true });
    throw error;
  }
}

const wrong = [];
for (const file of files) {
  const issue = await problem(file);
  if (issue) wrong.push({ file, issue });
}

if (verifyOnly) {
  if (wrong.length) {
    for (const { file, issue } of wrong) console.error(`  ${file.path}: ${issue}`);
    console.error(`The voice files in extension/${dir} are incomplete. Run: node tools/fetch-model.mjs`);
    process.exit(1);
  }
  console.log(`Voice files OK: ${files.length} files, ${mb(voiceBytes)}, in extension/${dir}`);
} else {
  if (!wrong.length) {
    console.log(`Voice files already in place: ${files.length} files, ${mb(voiceBytes)}, in extension/${dir}`);
  } else {
    console.log(`Downloading ${wrong.length} voice file(s), ${mb(wrong.reduce((s, w) => s + w.file.bytes, 0))}, into extension/${dir}`);
    for (const { file } of wrong) await download(file);
    console.log(`Done: ${files.length} files, ${mb(voiceBytes)}, checked against model-catalog.js`);
  }
}
