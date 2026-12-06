import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), '..', '.github', 'actions', 'smoke', 'smoke.sh');
// On Windows "bash" can resolve to WSL; prefer Git Bash.
const gitBash = 'C:/Program Files/Git/bin/bash.exe';
const bash = process.platform === 'win32' && existsSync(gitBash) ? gitBash : 'bash';

function run(args) {
  return new Promise((resolve) => {
    const child = spawn(bash, [script, ...args], { env: { ...process.env, SMOKE_ATTEMPTS: '3', SMOKE_DELAY: '0' } });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => resolve({ code, out }));
  });
}

let hits = 0;
const server = createServer((req, res) => {
  if (req.url === '/flaky') { hits++; res.writeHead(hits < 2 ? 503 : 200); return res.end('ready'); }
  if (req.url === '/') { res.writeHead(200); return res.end('<title>Casebook</title>'); }
  res.writeHead(404); res.end('missing');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => server.close());

test('passes on expected status and text', async () => {
  const r = await run([base, '/', '200', 'Casebook']);
  assert.equal(r.code, 0, r.out);
});

test('retries until the site is ready', async () => {
  const r = await run([base, '/flaky']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /attempt 1\/3/);
});

test('fails on wrong status or missing text', async () => {
  assert.equal((await run([base, '/nope'])).code, 1);
  const r = await run([base, '/', '200', 'Other']);
  assert.equal(r.code, 1);
  assert.match(r.out, /text not found/);
});

test('accepts a non-200 expectation, e.g. an auth wall', async () => {
  assert.equal((await run([base, '/nope', '404'])).code, 0);
});
