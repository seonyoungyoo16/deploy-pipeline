import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { install, parseArgs } from '../scripts/install.mjs';

function repo(files = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'install-'));
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  test.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('A6: writes a pages caller with branch and inputs', () => {
  const dir = repo({ 'index.html': 'x' });
  const r = install(parseArgs([dir, '--branch', 'trunk', '--with', 'output-dir=docs', '--with', 'smoke-text=Casebook']));
  const wf = parse(readFileSync(r.dest, 'utf8'));
  assert.equal(r.target, 'github-pages');
  assert.deepEqual(wf.on.push.branches, ['trunk']);
  assert.equal(wf.jobs.site.with.target, 'github-pages');
  assert.equal(wf.jobs.site.with['output-dir'], 'docs');
  assert.equal(wf.permissions['id-token'], 'write');
});

test('A6: wrangler config suggests cloudflare-workers with secrets and close events', () => {
  const dir = repo({ 'wrangler.jsonc': '{}' });
  const r = install(parseArgs([dir, '--branch', 'main', '--with', 'preview=false']));
  const wf = parse(readFileSync(r.dest, 'utf8'));
  assert.equal(r.target, 'cloudflare-workers');
  assert.equal(wf.jobs.site.secrets, 'inherit');
  assert.equal(wf.jobs.site.with.preview, false);
  assert.ok(wf.on.pull_request.types.includes('closed'));
  assert.equal(wf.permissions['pull-requests'], 'write');
});

test('A6: keeps an existing file unless --force, and reports deploy workflows', () => {
  const dir = repo({ '.github/workflows/site.yml': 'old', '.github/workflows/pages.yml': 'uses: actions/deploy-pages@v4' });
  assert.throws(() => install(parseArgs([dir, '--branch', 'main'])), /already exists/);
  assert.equal(readFileSync(join(dir, '.github/workflows/site.yml'), 'utf8'), 'old');
  const r = install(parseArgs([dir, '--branch', 'main', '--force']));
  assert.ok(r.replaced);
  assert.deepEqual(r.conflicts, ['pages.yml']);
});

test('A6: dry run writes nothing; bad input is rejected', () => {
  const dir = repo();
  const r = install(parseArgs([dir, '--branch', 'main', '--dry-run']));
  assert.equal(existsSync(r.dest), false);
  assert.throws(() => parseArgs([dir, '--with', 'nope=1']), /unknown input/);
  assert.throws(() => install(parseArgs([dir, '--target', 'cloudflare-pages'])), /cloudflare-project-name/);
});
