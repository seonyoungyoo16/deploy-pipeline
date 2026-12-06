#!/usr/bin/env node
// Installs the caller workflow for the shared static-site pipeline into a repository.
// Usage: node scripts/install.mjs <repo-path> [--target github-pages|cloudflare-workers|cloudflare-pages]
//        [--branch main] [--file site.yml] [--with key=value ...] [--force] [--dry-run]

import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const TARGETS = ['github-pages', 'cloudflare-workers', 'cloudflare-pages'];
const INPUT_NAMES = [
  'working-directory', 'node-version', 'build-command', 'test-command', 'output-dir', 'preview',
  'cloudflare-project-name', 'wrangler-environment', 'wrangler-version', 'wrangler-args',
  'smoke-path', 'smoke-status', 'smoke-text',
];

export function parseArgs(argv) {
  const opts = { with: {}, force: false, dryRun: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => { const v = argv[++i]; if (v === undefined) throw new Error(`${a} needs a value`); return v; };
    if (a === '--target') opts.target = value();
    else if (a === '--branch') opts.branch = value();
    else if (a === '--file') opts.file = value();
    else if (a === '--force') opts.force = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--with') {
      const pair = value();
      const eq = pair.indexOf('=');
      if (eq < 1) throw new Error(`--with expects key=value, got "${pair}"`);
      const key = pair.slice(0, eq);
      if (!INPUT_NAMES.includes(key)) throw new Error(`unknown input "${key}". Known: ${INPUT_NAMES.join(', ')}`);
      opts.with[key] = pair.slice(eq + 1);
    } else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
    else rest.push(a);
  }
  if (rest.length !== 1) throw new Error('give exactly one repository path');
  opts.repo = rest[0];
  return opts;
}

export function suggestTarget(repo) {
  const hasWrangler = ['wrangler.jsonc', 'wrangler.json', 'wrangler.toml'].some((f) => existsSync(join(repo, f)));
  return hasWrangler ? 'cloudflare-workers' : 'github-pages';
}

export function defaultBranch(repo) {
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try { return git('symbolic-ref', '--short', 'refs/remotes/origin/HEAD').replace(/^origin\//, ''); } catch {}
  try { return git('symbolic-ref', '--short', 'HEAD'); } catch {}
  return 'main';
}

const yamlValue = (v) => (/^(true|false|\d+)$/.test(v) && v !== '' ? v : JSON.stringify(v));

export function render(target, branch, inputs) {
  const template = readFileSync(join(ROOT, 'templates', `${target}.yml`), 'utf8');
  const withLines = Object.entries(inputs).map(([k, v]) => `      ${k}: ${yamlValue(v)}`).join('\n');
  return template
    .replace('__BRANCH__', branch)
    .replace(/^__WITH__\n/m, withLines ? withLines + '\n' : '');
}

// Workflows that already deploy would race the new one.
export function findExistingDeployWorkflows(repo, skipFile) {
  const dir = join(repo, '.github', 'workflows');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /\.ya?ml$/.test(f) && f !== skipFile)
    .filter((f) => /deploy-pages|upload-pages-artifact|wrangler-action|wrangler (deploy|pages deploy)/.test(readFileSync(join(dir, f), 'utf8')));
}

export function install(opts) {
  const repo = resolve(opts.repo);
  if (!existsSync(repo)) throw new Error(`${repo} does not exist`);
  const target = opts.target ?? suggestTarget(repo);
  if (!TARGETS.includes(target)) throw new Error(`target must be one of ${TARGETS.join(', ')}`);
  if (target === 'cloudflare-pages' && !opts.with['cloudflare-project-name']) {
    throw new Error('cloudflare-pages needs --with cloudflare-project-name=<project>');
  }
  const branch = opts.branch ?? defaultBranch(repo);
  const file = opts.file ?? 'site.yml';
  const dest = join(repo, '.github', 'workflows', file);
  const content = render(target, branch, opts.with);
  const conflicts = findExistingDeployWorkflows(repo, file);
  const exists = existsSync(dest);
  if (exists && !opts.force) throw new Error(`${dest} already exists; pass --force to replace it`);
  if (!opts.dryRun) {
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, content);
  }
  return { dest, target, branch, content, conflicts, replaced: exists };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    const result = install(opts);
    console.log(`${opts.dryRun ? '[dry-run] ' : ''}${result.replaced ? 'replace' : 'write'} ${result.dest}`);
    console.log(`target=${result.target} branch=${result.branch}`);
    if (opts.dryRun) console.log('\n' + result.content);
    if (result.conflicts.length) {
      console.log(`\n주의: 이미 배포하는 워크플로가 있어요: ${result.conflicts.join(', ')}`);
      console.log('새 파이프라인으로 옮긴다면 이 파일들을 지워야 중복 배포가 생기지 않아요.');
    }
    if (result.target !== 'github-pages') {
      console.log('\n다음 단계: 저장소 시크릿 CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID를 등록하세요.');
    } else {
      console.log('\n다음 단계: 저장소 Settings > Pages > Source를 "GitHub Actions"로 설정하세요.');
    }
  } catch (error) {
    console.error(`오류: ${error.message}`);
    process.exit(1);
  }
}
