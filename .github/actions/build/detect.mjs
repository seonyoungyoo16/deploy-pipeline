#!/usr/bin/env node
// Detects how to install, test, build and publish a static site.
// Usage:
//   node detect.mjs plan   <dir>   -> package manager, install/test/build commands
//   node detect.mjs output <dir>   -> output directory (run after the build)
// Overrides come from env: INPUT_BUILD_COMMAND, INPUT_TEST_COMMAND, INPUT_OUTPUT_DIR.
// Results are printed as key=value lines and appended to $GITHUB_OUTPUT when set.

import { existsSync, readFileSync, appendFileSync, statSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUTPUT_CANDIDATES = ['dist', 'build', 'out', '_site', 'docs', 'public'];
const WRANGLER_FILES = ['wrangler.jsonc', 'wrangler.json', 'wrangler.toml'];
const NPM_DEFAULT_TEST = 'no test specified';

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

// Removes // and /* */ comments and trailing commas, leaving string contents intact.
export function stripJsonc(text) {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1];
    if (inString) {
      out += c;
      if (c === '\\') { out += next ?? ''; i++; }
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') { inString = true; out += c; continue; }
    if (c === '/' && next === '/') { while (i < text.length && text[i] !== '\n') i++; out += '\n'; continue; }
    if (c === '/' && next === '*') { i += 2; while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++; i++; continue; }
    out += c;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

export function readWranglerAssetsDir(dir) {
  for (const name of WRANGLER_FILES) {
    const file = join(dir, name);
    if (!existsSync(file)) continue;
    const text = readFileSync(file, 'utf8');
    if (name.endsWith('.toml')) {
      // Only the [assets] table's directory key is needed; a full TOML parser is not.
      const section = text.split(/^\s*\[/m).find((part) => /^assets\]/.test(part));
      const match = section?.match(/^\s*directory\s*=\s*["']([^"']+)["']/m);
      return { file: name, assetsDir: match?.[1] ?? null };
    }
    const config = JSON.parse(stripJsonc(text));
    return { file: name, assetsDir: config.assets?.directory ?? config.site?.bucket ?? null };
  }
  return null;
}

export function detectPlan(dir, env = {}) {
  const pkgFile = join(dir, 'package.json');
  const hasPkg = existsSync(pkgFile);
  let pm = 'none';
  let install = '';
  if (existsSync(join(dir, 'pnpm-lock.yaml'))) { pm = 'pnpm'; install = 'pnpm install --frozen-lockfile'; }
  else if (existsSync(join(dir, 'yarn.lock'))) { pm = 'yarn'; install = 'yarn install --frozen-lockfile'; }
  else if (existsSync(join(dir, 'package-lock.json'))) { pm = 'npm'; install = 'npm ci'; }
  else if (hasPkg) { pm = 'npm'; install = 'npm install --no-audit --no-fund'; }

  const scripts = hasPkg ? (readJson(pkgFile).scripts ?? {}) : {};
  const run = (name) => (pm === 'npm' ? `npm run ${name}` : `${pm} run ${name}`);

  const override = (value) => (value ?? '').trim();
  const skip = (value) => value === 'none';

  let build = override(env.INPUT_BUILD_COMMAND);
  if (skip(build)) build = '';
  else if (!build && scripts.build) build = run('build');

  let test = override(env.INPUT_TEST_COMMAND);
  if (skip(test)) test = '';
  else if (!test && scripts.test && !scripts.test.includes(NPM_DEFAULT_TEST)) test = run('test');

  const wrangler = readWranglerAssetsDir(dir);
  return {
    'package-manager': pm,
    'install-command': install,
    'test-command': test,
    'build-command': build,
    'wrangler-config': wrangler?.file ?? '',
  };
}

const hasIndex = (dir) => existsSync(join(dir, 'index.html'));
const isDir = (path) => existsSync(path) && statSync(path).isDirectory();

export function detectOutput(dir, env = {}) {
  const explicit = (env.INPUT_OUTPUT_DIR ?? '').trim();
  if (explicit) {
    if (!isDir(join(dir, explicit))) throw new Error(`output-dir "${explicit}" does not exist after the build`);
    return { 'output-dir': explicit };
  }
  const wrangler = readWranglerAssetsDir(dir);
  if (wrangler?.assetsDir) {
    const assets = wrangler.assetsDir.replace(/^\.\//, '');
    if (!isDir(join(dir, assets))) throw new Error(`${wrangler.file} assets.directory "${assets}" does not exist after the build`);
    return { 'output-dir': assets };
  }
  for (const name of OUTPUT_CANDIDATES) {
    const path = join(dir, name);
    if (!isDir(path)) continue;
    if (hasIndex(path)) return { 'output-dir': name };
    // Frameworks with a server part emit e.g. dist/client; accept exactly one such folder.
    const nested = readdirSync(path).filter((sub) => isDir(join(path, sub)) && hasIndex(join(path, sub)));
    if (nested.length === 1) return { 'output-dir': `${name}/${nested[0]}` };
  }
  // After a build, a root index.html is usually the source template, not the site.
  if (hasIndex(dir) && env.BUILD_RAN !== 'true') return { 'output-dir': '.' };
  throw new Error(`no built index.html found in ${OUTPUT_CANDIDATES.join(', ')} (or one folder below)${env.BUILD_RAN === 'true' ? '' : ' or the project root'}; set the output-dir input`);
}

function emit(result) {
  const lines = Object.entries(result).map(([k, v]) => `${k}=${v}`);
  console.log(lines.join('\n'));
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines.join('\n') + '\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode, dir = '.'] = process.argv.slice(2);
  try {
    if (mode === 'plan') emit(detectPlan(resolve(dir), process.env));
    else if (mode === 'output') emit(detectOutput(resolve(dir), process.env));
    else throw new Error('usage: detect.mjs plan|output <dir>');
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
