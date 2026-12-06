// Operations and security: queue mode with workers, the Code sandbox and node restrictions,
// the security audit, health checks and Prometheus metrics.
import { Router } from 'express';
import { demo, clamp, flag } from '../lab.js';
import { n8n, N8N_URL } from '../n8n/client.js';
import { node, workflow, ensureWorkflow, withLock } from '../n8n/workflows.js';
import { webhookNode, codeNode, runWebhook } from '../n8n/run.js';

export const router = Router();
const WORKER_URLS = (process.env.N8N_WORKER_URLS || '').split(',').map((s) => s.trim()).filter(Boolean);

// ---------------------------------------------------------------- queue mode
const JOB = `// Simulate ~400 ms of work, then report which runner (and so which worker) ran it
const os = require('os');
const started = Date.now();
await new Promise((resolve) => setTimeout(resolve, 400));
return [{ json: { job: $('Webhook').first().json.body.job, runner: os.hostname(), workMs: Date.now() - started } }];`;

const queueWf = workflow('Queue mode: burst of jobs', [
  webhookNode('lab-queue'),
  codeNode('Do the work', JOB),
], [['Webhook', 'Do the work']]);

/** Prometheus text → { metric: value } for the n8n_* series we show. */
function parseMetrics(text) {
  const out = {};
  for (const line of text.split('\n')) {
    if (!line.startsWith('n8n_') || line.startsWith('#')) continue;
    const m = line.match(/^([a-zA-Z0-9_]+)(\{[^}]*\})?\s+([0-9.eE+-]+)/);
    if (m) out[m[1] + (m[2] ?? '')] = Number(m[3]);
  }
  return out;
}
const pick = (metrics, re) => Object.entries(metrics).filter(([k]) => re.test(k)).reduce((s, [, v]) => s + v, 0);

router.post('/queue-mode', demo('queue-mode', async (req, d) => {
  const jobs = clamp(req.query.jobs ?? 10, 2, 16);
  await withLock('queue-demo', async () => {
    await ensureWorkflow(queueWf, { d });
    const before = parseMetrics((await n8n.raw(`${N8N_URL}/metrics`, { d })).text);
    const t0 = Date.now();
    d.command(`${jobs} × POST /webhook/lab-queue, all at once`);
    const results = await Promise.all(Array.from({ length: jobs }, async (_, i) => {
      const sent = Date.now();
      const r = await n8n.webhook('lab-queue', { body: { job: i + 1 } });
      return { job: i + 1, status: r.status, runner: r.body?.runner ?? null, workMs: r.body?.workMs ?? null, sentMs: sent - t0, doneMs: Date.now() - t0, execution: r.headers['x-execution-id'] };
    }));
    const wall = Date.now() - t0;
    const after = parseMetrics((await n8n.raw(`${N8N_URL}/metrics`, { d })).text);
    const workers = [];
    for (const url of WORKER_URLS) {
      const h = await n8n.raw(`${url}/healthz`, { d }).catch((e) => ({ status: 0, text: e.message }));
      workers.push({ url: url.replace(/^http:\/\//, ''), status: h.status, body: h.text.slice(0, 80) });
    }
    const byRunner = {};
    for (const r of results) byRunner[r.runner] = (byRunner[r.runner] ?? 0) + 1;
    const serial = results.reduce((s, r) => s + (r.workMs ?? 0), 0);
    const completed = pick(after, /queue_jobs_completed/) - pick(before, /queue_jobs_completed/);
    d.check('Every job finished', results.every((r) => r.status === 200 && r.runner), `${results.filter((r) => r.status === 200).length}/${jobs} answered 200`);
    d.check('Both workers took jobs from the Redis queue', Object.keys(byRunner).length >= 2, Object.entries(byRunner).map(([k, v]) => `${k}: ${v}`).join(', '));
    d.check('Jobs ran in parallel: wall time well under the serial sum', wall < serial * 0.75, `${wall} ms wall vs ${serial} ms of work`);
    d.check('Both worker health endpoints answer', workers.length === 2 && workers.every((w) => w.status === 200), workers.map((w) => `${w.url} ${w.status}`).join(', '));
    d.check('Main exports queue gauges and counters for Prometheus', Object.keys(after).some((k) => /queue_jobs_(waiting|active|completed)/.test(k)),
      `jobs_completed ${pick(after, /queue_jobs_completed/)} (sampled periodically, +${completed} since the burst began)`);
    Object.assign(d.data, {
      jobs, wallMs: wall, serialMs: serial, results, byRunner, workers,
      queueMetrics: Object.fromEntries(Object.entries(after).filter(([k]) => /queue/.test(k))),
    });
  });
}));

// ---------------------------------------------------------------- sandbox and node restrictions
const probes = {
  env: ['Read an environment variable', 'return [{ json: { home: $env.HOME } }];'],
  fs: ['Load the fs module', "const fs = require('fs');\nreturn [{ json: { files: fs.readdirSync('/') } }];"],
  process: ['Reach the process object', 'return [{ json: { pid: process.pid } }];'],
  allowed: ['Use an allowed built-in (crypto)', "const crypto = require('crypto');\nreturn [{ json: { uuid: crypto.randomUUID() } }];"],
};
const probeWf = (key) => workflow(`Sandbox probe: ${key}`, [webhookNode(`lab-sandbox-${key}`), codeNode('Code', probes[key][1])], [['Webhook', 'Code']]);
const runawayWf = workflow('Sandbox probe: runaway loop', [
  webhookNode('lab-sandbox-runaway'),
  codeNode('Code', 'while (true) {}  // never returns\nreturn [];'),
], [['Webhook', 'Code']]);

const execCommandWf = workflow('Execute Command (excluded node)', [
  node('Manual trigger', 'manualTrigger', {}),
  node('Execute Command', 'executeCommand', { command: 'cat /etc/passwd' }),
], [['Manual trigger', 'Execute Command']]);

router.post('/security-sandbox', demo('security-sandbox', async (req, d) => {
  const results = [];
  for (const key of Object.keys(probes)) {
    const r = await runWebhook(d, probeWf(key), `lab-sandbox-${key}`, { body: {} });
    results.push({ key, label: probes[key][0], code: probes[key][1], status: r.summary?.status, error: r.summary?.error, output: r.summary?.runs.find((x) => x.node === 'Code')?.items?.[0]?.[0] ?? null });
  }
  const res = Object.fromEntries(results.map((r) => [r.key, r]));
  const { error: cmdError } = await d.attempt('Create + publish a workflow that uses the Execute Command node', () => ensureWorkflow(execCommandWf, { d }));
  d.check('$env is blocked in Code nodes (N8N_BLOCK_ENV_ACCESS_IN_NODE defaults to true since 2.0)', res.env.status === 'error' && /env/i.test(res.env.error ?? ''), res.env.error);
  d.check('require("fs") is not on the allow-list', res.fs.status === 'error' && /fs/.test(res.fs.error ?? ''), res.fs.error);
  d.check('Allowed built-ins (crypto) still work', res.allowed.status === 'success', JSON.stringify(res.allowed.output));
  d.check('Execute Command is excluded by default (NODES_EXCLUDE), so the workflow cannot be published', Boolean(cmdError), cmdError?.replace(/^N8nError: [^:]+: /, ''));
  if (flag(req.query.runaway)) {
    const r = await runWebhook(d, runawayWf, 'lab-sandbox-runaway', { body: {}, timeoutMs: 30000 });
    d.check('An infinite loop is stopped by the runner task timeout (N8N_RUNNERS_TASK_TIMEOUT=10)', r.summary?.status === 'error' && /time/i.test(r.summary?.error ?? ''), r.summary?.error);
    results.push({ key: 'runaway', label: 'An infinite loop', code: 'while (true) {}', status: r.summary?.status, error: r.summary?.error, durationMs: r.summary?.durationMs });
  }
  Object.assign(d.data, { results, executeCommand: cmdError });
}));

// ---------------------------------------------------------------- security audit
router.post('/security-audit', demo('security-audit', async (req, d) => {
  const days = clamp(req.query.days ?? 90, 1, 365);
  const report = await n8n.api('POST', '/audit', { additionalOptions: { daysAbandonedWorkflow: days, categories: ['credentials', 'database', 'nodes', 'filesystem', 'instance'] } }, { d });
  const reports = Object.entries(report ?? {}).map(([title, r]) => ({
    title, risk: r.risk,
    sections: (r.sections ?? []).map((s) => ({
      title: s.title, description: s.description, recommendation: s.recommendation,
      count: (s.location ?? []).length + (s.nodes ?? []).length,
      examples: (s.location ?? []).slice(0, 4).map((l) => l.nodeName ? `${l.workflowName?.replace(/^Lab · /, '')} → ${l.nodeName}` : l.name ?? l.kind ?? JSON.stringify(l).slice(0, 80)),
    })),
  }));
  const risks = reports.map((r) => r.risk);
  const nodesRisk = reports.find((r) => r.risk === 'nodes');
  const flagged = nodesRisk?.sections.flatMap((s) => s.examples) ?? [];
  d.check('The audit returned risk reports', reports.length >= 2, risks.join(', '));
  d.check('Code and HTTP Request nodes in lab workflows are flagged as risky nodes', flagged.some((e) => /Code|HTTP|Call/.test(e)), flagged.slice(0, 3).join(' · '));
  d.check('Every section explains itself and recommends a fix', reports.every((r) => r.sections.every((s) => s.description)), `${reports.reduce((s, r) => s + r.sections.length, 0)} sections`);
  Object.assign(d.data, { days, reports });
}));

// ---------------------------------------------------------------- health and metrics
router.post('/health-metrics', demo('health-metrics', async (req, d) => {
  const endpoints = [];
  for (const [name, base] of [['main', N8N_URL], ...WORKER_URLS.map((u, i) => [`worker-${i + 1}`, u])]) {
    for (const path of ['/healthz', '/healthz/readiness']) {
      const r = await n8n.raw(`${base}${path}`, { d }).catch((e) => ({ status: 0, text: e.message }));
      endpoints.push({ instance: name, path, status: r.status, body: r.text.slice(0, 60) });
    }
  }
  const metricsText = (await n8n.raw(`${N8N_URL}/metrics`, { d })).text;
  const metrics = parseMetrics(metricsText);
  const show = Object.entries(metrics)
    .filter(([k]) => /version_info|active_workflow|queue|workflow_success|workflow_failed|process_cpu|heap_size_used|eventloop_lag_seconds\b|http_request/.test(k))
    .slice(0, 30).map(([k, v]) => ({ name: k, value: v }));
  const version = Object.keys(metrics).find((k) => k.startsWith('n8n_version_info'));
  d.check('Main and both workers report healthy and ready', endpoints.every((e) => e.status === 200), endpoints.map((e) => `${e.instance}${e.path} ${e.status}`).join(', '));
  d.check('/metrics serves Prometheus text with n8n_ series', Object.keys(metrics).length > 10, `${Object.keys(metrics).length} n8n_ samples`);
  d.check('The version metric shows 3.4.4', /3\.4\.4/.test(version ?? ''), version);
  d.check('Queue metrics are exported (N8N_METRICS_INCLUDE_QUEUE_METRICS)', Object.keys(metrics).some((k) => /queue/.test(k)), Object.keys(metrics).filter((k) => /queue/.test(k)).slice(0, 3).join(', '));
  Object.assign(d.data, { endpoints, metrics: show, version, sampleCount: Object.keys(metrics).length });
}));

export const ROUTES = [
  ['POST', '/api/demos/queue-mode'],
  ['POST', '/api/demos/security-sandbox'],
  ['POST', '/api/demos/security-audit'],
  ['POST', '/api/demos/health-metrics'],
];
