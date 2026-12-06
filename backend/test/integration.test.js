// Runs every demo against a live stack and fails on any failed check, like the UI's
// "Run all demos". Skipped unless LAB_BASE_URL points at the backend (or nginx), e.g.
//   docker run --rm --network n8n-lab-test_default -e LAB_BASE_URL=http://backend:8000 <test image> node --test test/integration.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_ROUTES } from '../src/app.js';

const BASE = process.env.LAB_BASE_URL;

test('every demo passes its own checks', { skip: !BASE && 'LAB_BASE_URL not set', timeout: 600_000 }, async () => {
  const failures = [];
  for (const [method, path] of DEMO_ROUTES) {
    const res = await fetch(`${BASE}${path}`, { method });
    const body = await res.json();
    if (!res.ok) failures.push(`${path}: HTTP ${res.status} ${body.error}`);
    else if (!body.checks?.length) failures.push(`${path}: no checks`);
    else for (const c of body.checks.filter((x) => !x.passed)) failures.push(`${path}: ${c.name} (${c.detail})`);
  }
  assert.deepEqual(failures, []);
});

test('mistake modes reproduce the real errors', { skip: !BASE && 'LAB_BASE_URL not set', timeout: 300_000 }, async () => {
  const failures = [];
  for (const path of ['webhook-respond', 'expressions', 'merge', 'loop-batches', 'sub-workflows', 'code-js', 'code-python', 'http-request', 'credentials', 'error-workflow', 'ai-agent']) {
    const body = await (await fetch(`${BASE}/api/demos/${path}?mistake=true`, { method: 'POST' })).json();
    if (body.error) failures.push(`${path}: ${body.error}`);
    for (const c of (body.checks ?? []).filter((x) => !x.passed)) failures.push(`${path}: ${c.name} (${c.detail})`);
  }
  assert.deepEqual(failures, []);
});
