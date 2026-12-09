// Runs every Reader Buddy test and prints one summary.
//   npm test                 extension, PDF and server tests
//   npm run test:browser     also the real-Chromium tests (needs Playwright)
//   npm run test:fast        only the extension and PDF tests (no Python, no ports;
//                            the pre-commit hook runs this)
//   npm run test:voice       only the real-voice quality check (real model on WebGPU;
//                            downloads it once into tests/.voice-profile/)
//   npm run test:release     everything, including the voice check; fails if any group is skipped
// Each test prints lines starting with OK or FAIL; a test fails if any line
// says FAIL or it exits with an error.
import { spawnSync } from 'child_process';
import { existsSync, readdirSync } from 'fs';
import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const strict = process.argv.includes('--release');
const fast = process.argv.includes('--fast');
const voiceOnly = process.argv.includes('--voice');
const withBrowser = !fast && !voiceOnly && (strict || process.argv.includes('--browser'));
const withVoice = !fast && (strict || voiceOnly);
const browserPython = process.env.READER_BUDDY_BROWSER_PYTHON || 'python3';

// The backend's own Python has the server's packages (websockets, numpy, flask)
const venvPython = path.join(ROOT, 'backend', 'venv', 'bin', 'python');
const python = existsSync(venvPython) ? venvPython : 'python3';

const tests = [];
const add = (group, name, cmd, args, env = {}, timeout = 300000) => tests.push({ group, name, cmd, args, env, timeout });

const server = f => path.join(HERE, 'server', f);
if (!voiceOnly) {
  for (const f of readdirSync(path.join(HERE, 'extension')).filter(f => /\.test\.m?js$/.test(f)).sort())
    add('extension', f, process.execPath, [path.join(HERE, 'extension', f)]);
  add('pdf', 'layout.test.mjs', process.execPath, [path.join(HERE, 'pdf', 'layout.test.mjs')]);
  for (const pdf of ['arxiv.pdf', 'arxiv_line.pdf', 'arxiv_word.pdf'])
    add('pdf', `two-column.test.mjs (${pdf})`, process.execPath, [path.join(HERE, 'pdf', 'two-column.test.mjs')], { PDF: pdf });
  add('pdf', 'single-column.test.mjs', process.execPath, [path.join(HERE, 'pdf', 'single-column.test.mjs')]);
}
if (!fast && !voiceOnly) {
  add('server', 'engines.test.py', python, [server('engines.test.py')]);
  add('server', 'model-switching.test.py', python, [server('model-switching.test.py')]);
  add('server', 'origin-and-idle.test.py', python, [server('origin-and-idle.test.py')]);
  add('server', 'missing-or-crashing.test.py (not installed)', python, [server('missing-or-crashing.test.py'), 'missing']);
  add('server', 'missing-or-crashing.test.py (crash)', python, [server('missing-or-crashing.test.py'), 'crash'], { FAKE_ST_FAIL: '1' });
}
if (withBrowser) add('browser', 'extension.test.py', browserPython, [path.join(HERE, 'browser', 'extension.test.py'), python]);
// Every feature end to end. Not real_server/server_drop: they need a real
// server, and server_drop stops it (run them by hand, see the file's header).
if (withBrowser) add('browser', 'features.test.py', browserPython, [path.join(HERE, 'browser', 'features.test.py'),
  'player_controls', 'selection_state', 'settings_sync', 'background_tab', 'read_paths', 'replay_cache',
  'engine_recovery', 'server_choice', 'reader_page', 'popup'], {}, 900000);
// The first run downloads the model, so allow it time on a slow connection
if (withVoice) add('voice', 'voice-quality.test.py', browserPython, [path.join(HERE, 'browser', 'voice-quality.test.py')], {}, 1200000);

const checkPort = port => new Promise(resolve => {
  const server = net.createServer();
  server.once('error', ({ code }) => {
    const reason = code === 'EADDRINUSE' ? 'already in use'
      : ['EACCES', 'EPERM'].includes(code) ? 'socket access denied' : code;
    resolve(`localhost port ${port}: ${reason}`);
  });
  server.once('listening', () => server.close(() => resolve(null)));
  server.listen(port, '127.0.0.1');
});
const pythonHas = (executable, modules) => spawnSync(executable, ['-c', `import ${modules}`]).status === 0;

const skip = {};
// --fast runs no server or browser tests, so it needs no ports or Python
const serverPortIssues = fast || voiceOnly ? [] : (await Promise.all([8001, 8000].map(checkPort))).filter(Boolean);
if (serverPortIssues.length)
  skip.server = skip.browser = serverPortIssues.join(', ');
else if (!fast && !voiceOnly && !pythonHas(python, 'websockets, numpy, flask'))
  skip.server = skip.browser = `${python} lacks the server's packages (set up backend/venv first)`;
if (withVoice && !pythonHas(browserPython, 'playwright'))
  skip.voice = `${browserPython} lacks Playwright (install Playwright and its Chromium browser)`;
if (withBrowser && !skip.browser) {
  skip.browser = await checkPort(8123);
  if (!skip.browser && !pythonHas(browserPython, 'playwright'))
    skip.browser = `${browserPython} lacks Playwright (install Playwright and its Chromium browser)`;
}

let passed = 0, failed = 0, checks = 0, skipped = 0;
const failures = [];
let lastGroup = '';
for (const t of tests) {
  if (t.group !== lastGroup) {
    lastGroup = t.group;
    console.log(`\n${t.group}${skip[t.group] ? `  (skipped: ${skip[t.group]})` : ''}`);
  }
  if (skip[t.group]) { skipped++; continue; }
  const r = spawnSync(t.cmd, t.args, { cwd: path.dirname(t.args[0]), env: { ...process.env, ...t.env }, encoding: 'utf8', timeout: t.timeout });
  const out = (r.stdout || '') + (r.stderr || '');
  const oks = out.split('\n').filter(l => /\bOK\b/.test(l)).length;
  const fails = out.split('\n').filter(l => /\bFAIL\b/.test(l));
  const bad = fails.length > 0 || r.status !== 0 || oks === 0;
  checks += oks;
  console.log(`  ${bad ? 'FAIL' : 'ok  '} ${t.name}  (${oks} checks)`);
  if (bad) {
    failed++;
    failures.push(`${t.name}:\n${fails.length ? fails.join('\n') : out.split('\n').slice(-15).join('\n')}`);
  } else passed++;
}
console.log(`\n${passed} test files passed, ${failed} failed, ${skipped} skipped (${checks} checks)`);
if (failures.length) console.log('\n' + failures.join('\n\n'));
process.exit(failed || (strict && skipped) ? 1 : 0);
