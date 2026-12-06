import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { detectPlan, detectOutput, stripJsonc } from '../.github/actions/build/detect.mjs';

function fixture(files) {
  const dir = mkdtempSync(join(tmpdir(), 'detect-'));
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), typeof content === 'string' ? content : JSON.stringify(content));
  }
  test.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const pkg = (scripts = {}) => ({ name: 'x', scripts });

test('A1: lockfile picks the package manager and install command', () => {
  const cases = [
    [{ 'package.json': pkg(), 'pnpm-lock.yaml': '' }, 'pnpm', 'pnpm install --frozen-lockfile'],
    [{ 'package.json': pkg(), 'yarn.lock': '' }, 'yarn', 'yarn install --frozen-lockfile'],
    [{ 'package.json': pkg(), 'package-lock.json': '{}' }, 'npm', 'npm ci'],
    [{ 'package.json': pkg() }, 'npm', 'npm install --no-audit --no-fund'],
    [{ 'index.html': '<h1>hi</h1>' }, 'none', ''],
  ];
  for (const [files, pm, install] of cases) {
    const plan = detectPlan(fixture(files));
    assert.equal(plan['package-manager'], pm);
    assert.equal(plan['install-command'], install);
  }
});

test('A2: build and test scripts are detected, npm default test is skipped', () => {
  const plan = detectPlan(fixture({ 'package.json': pkg({ build: 'vite build', test: 'vitest run' }), 'pnpm-lock.yaml': '' }));
  assert.equal(plan['build-command'], 'pnpm run build');
  assert.equal(plan['test-command'], 'pnpm run test');

  const npmDefault = detectPlan(fixture({ 'package.json': pkg({ test: 'echo "Error: no test specified" && exit 1' }) }));
  assert.equal(npmDefault['test-command'], '');
  assert.equal(npmDefault['build-command'], '');
});

test('A4: inputs override detection, "none" skips', () => {
  const dir = fixture({ 'package.json': pkg({ build: 'vite build', test: 'vitest' }), 'package-lock.json': '{}' });
  const plan = detectPlan(dir, { INPUT_BUILD_COMMAND: 'npm run build:pages', INPUT_TEST_COMMAND: 'none' });
  assert.equal(plan['build-command'], 'npm run build:pages');
  assert.equal(plan['test-command'], '');
  assert.equal(detectPlan(dir, { INPUT_BUILD_COMMAND: 'none' })['build-command'], '');
});

test('A3: output folder from wrangler assets, common folders, root, or error', () => {
  const wrangler = fixture({
    'wrangler.jsonc': '{\n // comment with "quote"\n "name": "s", "main": "w.mjs", /* block */ "vars": {"URL": "https://a.b//c"},\n "assets": { "directory": "./site", },\n}',
    'site/index.html': 'x',
    'dist/index.html': 'x',
  });
  assert.equal(detectPlan(wrangler)['wrangler-config'], 'wrangler.jsonc');
  assert.equal(detectOutput(wrangler)['output-dir'], 'site');

  const toml = fixture({ 'wrangler.toml': 'name = "s"\n\n[assets]\ndirectory = "./public"\n', 'public/index.html': 'x' });
  assert.equal(detectOutput(toml)['output-dir'], 'public');

  assert.equal(detectOutput(fixture({ 'build/index.html': 'x', 'docs/readme.md': 'x' }))['output-dir'], 'build');
  assert.equal(detectOutput(fixture({ 'docs/index.html': 'x' }))['output-dir'], 'docs');
  assert.equal(detectOutput(fixture({ 'index.html': 'x', 'public/logo.png': 'x' }))['output-dir'], '.');
  assert.throws(() => detectOutput(fixture({ 'README.md': 'x' })), /no built index.html/);
});

test('A3: nested build output and no root fallback after a build', () => {
  const vite = fixture({ 'index.html': 'src', 'dist/client/index.html': 'x', 'dist/server/entry.js': 'x' });
  assert.equal(detectOutput(vite, { BUILD_RAN: 'true' })['output-dir'], 'dist/client');
  const ambiguous = fixture({ 'index.html': 'src', 'dist/a/index.html': 'x', 'dist/b/index.html': 'x' });
  assert.throws(() => detectOutput(ambiguous, { BUILD_RAN: 'true' }), /set the output-dir input/);
  assert.equal(detectOutput(ambiguous)['output-dir'], '.');
  assert.throws(() => detectOutput(fixture({ 'wrangler.json': '{"assets":{"directory":"./dist"}}' })), /does not exist/);
});

test('A4: output-dir input wins and must exist', () => {
  const dir = fixture({ 'dist/client/index.html': 'x', 'dist/index.html': 'x' });
  assert.equal(detectOutput(dir, { INPUT_OUTPUT_DIR: 'dist/client' })['output-dir'], 'dist/client');
  assert.throws(() => detectOutput(dir, { INPUT_OUTPUT_DIR: 'nope' }), /does not exist/);
});

test('stripJsonc keeps // inside strings', () => {
  assert.deepEqual(JSON.parse(stripJsonc('{"a":"x//y", // c\n"b":[1,2,],}')), { a: 'x//y', b: [1, 2] });
});
