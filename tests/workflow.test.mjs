// A7: static checks that keep the workflow, actions and templates consistent.
// Not a replacement for actionlint or a real GitHub run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { render, TARGETS } from '../scripts/install.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SELF = 'seonyoungyoo16/deploy-pipeline/';
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const refs = (text, re) => [...text.matchAll(re)].map((m) => m[1]);

const workflowText = read('.github/workflows/static-site.yml');
const workflow = parse(workflowText);
const call = workflow.on.workflow_call;

test('every inputs.* and secrets.* reference is declared', () => {
  for (const name of refs(workflowText, /inputs\.([\w-]+)/g)) assert.ok(name in call.inputs, `undeclared input ${name}`);
  for (const name of refs(workflowText, /secrets\.([\w-]+)/g)) {
    assert.ok(name === 'GITHUB_TOKEN' || name in call.secrets, `undeclared secret ${name}`);
  }
});

test('needs, job outputs and step ids resolve inside each job', () => {
  const jobs = workflow.jobs;
  for (const [jobName, job] of Object.entries(jobs)) {
    const needs = [job.needs ?? []].flat();
    for (const n of needs) assert.ok(n in jobs, `${jobName} needs unknown job ${n}`);
    const jobText = JSON.stringify(job);
    for (const m of jobText.matchAll(/needs\.([\w-]+)\.outputs\.([\w-]+)/g)) {
      assert.ok(needs.includes(m[1]), `${jobName} reads needs.${m[1]} without needing it`);
      assert.ok(m[2] in (jobs[m[1]].outputs ?? {}), `${m[1]} has no output ${m[2]}`);
    }
    const ids = (job.steps ?? []).map((s) => s.id).filter(Boolean);
    for (const id of refs(jobText, /steps\.([\w-]+)\.outputs/g)) assert.ok(ids.includes(id), `${jobName} reads unknown step ${id}`);
  }
  for (const m of JSON.stringify(call.outputs).matchAll(/jobs\.([\w-]+)\.outputs\.([\w-]+)/g)) {
    assert.ok(m[2] in (jobs[m[1]]?.outputs ?? {}), `workflow output reads missing jobs.${m[1]}.outputs.${m[2]}`);
  }
});

test('own action references exist with the inputs they are given', () => {
  for (const job of Object.values(workflow.jobs)) {
    for (const step of job.steps ?? []) {
      if (!step.uses?.startsWith(SELF)) continue;
      const path = step.uses.slice(SELF.length).replace(/@.*/, '');
      assert.ok(existsSync(join(ROOT, path, 'action.yml')), `missing action ${path}`);
      const action = parse(read(join(path, 'action.yml')));
      for (const key of Object.keys(step.with ?? {})) assert.ok(key in action.inputs, `${path} has no input ${key}`);
    }
  }
});

test('composite actions reference only their own inputs and steps', () => {
  for (const path of ['.github/actions/build', '.github/actions/smoke']) {
    const text = read(join(path, 'action.yml'));
    const action = parse(text);
    for (const name of refs(text, /inputs\.([\w-]+)/g)) assert.ok(name in action.inputs, `${path}: undeclared input ${name}`);
    const ids = action.runs.steps.map((s) => s.id).filter(Boolean);
    for (const id of refs(text, /steps\.([\w-]+)\.outputs/g)) assert.ok(ids.includes(id), `${path}: unknown step ${id}`);
  }
});

test('templates call the reusable workflow with valid inputs and needed permissions', () => {
  const needed = {
    'github-pages': { pages: 'write', 'id-token': 'write' },
    'cloudflare-workers': { deployments: 'write', 'pull-requests': 'write' },
    'cloudflare-pages': { deployments: 'write', 'pull-requests': 'write' },
  };
  for (const target of TARGETS) {
    const wf = parse(render(target, 'main', { 'smoke-path': '/', preview: 'false' }));
    const job = wf.jobs.site;
    assert.equal(job.uses, `${SELF}.github/workflows/static-site.yml@v1`);
    assert.equal(job.with.target, target);
    for (const key of Object.keys(job.with)) assert.ok(key in call.inputs, `${target}: unknown input ${key}`);
    for (const [perm, level] of Object.entries(needed[target])) assert.equal(wf.permissions[perm], level, `${target}: ${perm}`);
    assert.equal(job.secrets === 'inherit', target !== 'github-pages');
  }
});
