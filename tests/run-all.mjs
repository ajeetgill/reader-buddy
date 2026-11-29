// Runs every Reader Buddy test and prints one summary.
//   npm test                 extension, PDF and server tests
//   npm run test:browser     also the real-Chromium test (needs Playwright)
//   npm run test:fast        only the extension and PDF tests (no Python, no ports;
//                            the pre-commit hook runs this)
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
const withBrowser = !fast && (strict || process.argv.includes('--browser'));
const browserPython = process.env.READER_BUDDY_BROWSER_PYTHON || 'python3';

// The backend's own Python has the server's packages (websockets, numpy, flask)
const venvPython = path.join(ROOT, 'backend', 'venv', 'bin', 'python');
const python = existsSync(venvPython) ? venvPython : 'python3';

const tests = [];
const add = (group, name, cmd, args, env = {}) => tests.push({ group, name, cmd, args, env });

for (const f of readdirSync(path.join(HERE, 'extension')).filter(f => /\.test\.m?js$/.test(f)).sort())
  add('extension', f, process.execPath, [path.join(HERE, 'extension', f)]);
add('pdf', 'layout.test.mjs', process.execPath, [path.join(HERE, 'pdf', 'layout.test.mjs')]);
for (const pdf of ['arxiv.pdf', 'arxiv_line.pdf', 'arxiv_word.pdf'])
  add('pdf', `two-column.test.mjs (${pdf})`, process.execPath, [path.join(HERE, 'pdf', 'two-column.test.mjs')], { PDF: pdf });
add('pdf', 'single-column.test.mjs', process.execPath, [path.join(HERE, 'pdf', 'single-column.test.mjs')]);
const server = f => path.join(HERE, 'server', f);
if (!fast) {
  add('server', 'engines.test.py', python, [server('engines.test.py')]);
  add('server', 'model-switching.test.py', python, [server('model-switching.test.py')]);
  add('server', 'origin-and-idle.test.py', python, [server('origin-and-idle.test.py')]);
  add('server', 'missing-or-crashing.test.py (not installed)', python, [server('missing-or-crashing.test.py'), 'missing']);
  add('server', 'missing-or-crashing.test.py (crash)', python, [server('missing-or-crashing.test.py'), 'crash'], { FAKE_ST_FAIL: '1' });
}
if (withBrowser) add('browser', 'extension.test.py', browserPython, [path.join(HERE, 'browser', 'extension.test.py'), python]);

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
const serverPortIssues = fast ? [] : (await Promise.all([8001, 8000].map(checkPort))).filter(Boolean);
if (serverPortIssues.length)
  skip.server = skip.browser = serverPortIssues.join(', ');
else if (!fast && !pythonHas(python, 'websockets, numpy, flask'))
  skip.server = skip.browser = `${python} lacks the server's packages (set up backend/venv first)`;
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
  const r = spawnSync(t.cmd, t.args, { cwd: path.dirname(t.args[0]), env: { ...process.env, ...t.env }, encoding: 'utf8', timeout: 300000 });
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
