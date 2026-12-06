// Errors and reliability: per-node error handling, error workflows, the executions API with
// retries, and schedule triggers.
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { demo, clamp, flag } from '../lab.js';
import { n8n, sleep } from '../n8n/client.js';
import { node, workflow, ensureWorkflow, withLock } from '../n8n/workflows.js';
import { webhookNode, codeNode, setNode, runWebhook } from '../n8n/run.js';
import { summarize, outputOf } from '../n8n/execution.js';
import { callsFor } from '../mock.js';

export const router = Router();
const BACKEND = (process.env.BACKEND_INTERNAL_URL || 'http://backend:8000').replace(/\/$/, '');

// ---------------------------------------------------------------- node error handling
const CHARGE = `// Charge one payment; a negative amount is a bad record
if ($json.amount < 0) {
  throw new Error(\`Invalid amount \${$json.amount} for payment \${$json.id}\`);
}
return { ...$json, charged: true };`;

const PAYMENTS = [
  { id: 'p1', amount: 40 }, { id: 'p2', amount: -5 }, { id: 'p3', amount: 12 }, { id: 'p4', amount: 900 }, { id: 'p5', amount: 7 },
];

const SETTINGS = {
  stop: {},
  errorOutput: { onError: 'continueErrorOutput' },
  regular: { onError: 'continueRegularOutput' },
};

const errorWf = (mode) => {
  const charge = codeNode('Charge payment', CHARGE, { mode: 'runOnceForEachItem' });
  Object.assign(charge, SETTINGS[mode]);
  const nodes = [webhookNode(`lab-errors-${mode}`, { mode: 'onReceived' }), node('Split Out', 'splitOut', { fieldToSplitOut: 'body.payments', options: {} }), charge];
  const links = [['Webhook', 'Split Out'], ['Split Out', 'Charge payment']];
  if (mode === 'errorOutput') {
    nodes.push(setNode('Charged', { id: '={{ $json.id }}', amount: '={{ $json.amount }}::number' }));
    nodes.push(setNode('Send to review', { id: '={{ $json.id }}', reason: '={{ $json.error }}' }));
    links.push(['Charge payment', 'Charged', 0], ['Charge payment', 'Send to review', 1]);
  }
  if (mode === 'regular') {
    nodes.push(node('Over limit?', 'if', {
      conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 }, combinator: 'and',
        conditions: [{ id: 'lim', leftValue: '={{ $json.amount }}', rightValue: 500, operator: { type: 'number', operation: 'gt' } }] },
      options: {},
    }, { v: 2.2 }));
    nodes.push(node('Stop and Error', 'stopAndError', { errorType: 'errorMessage', errorMessage: '=Payment {{ $json.id }} is over the 500 limit' }));
    links.push(['Charge payment', 'Over limit?'], ['Over limit?', 'Stop and Error', 0]);
  }
  return workflow(`Error handling: ${mode}`, nodes, links);
};

router.post('/error-handling', demo('error-handling', async (req, d) => {
  const body = { payments: PAYMENTS };
  const runs = {};
  for (const mode of ['stop', 'errorOutput', 'regular']) {
    const r = await runWebhook(d, errorWf(mode), `lab-errors-${mode}`, { body });
    runs[mode] = r;
  }
  const stop = runs.stop.summary;
  const eo = runs.errorOutput.exec;
  const reg = runs.regular.summary;
  const charge = (s) => s.runs.find((r) => r.node === 'Charge payment');
  d.check('Default (stop workflow): the first bad item fails the whole execution', stop.status === 'error' && /Invalid amount -5/.test(stop.error ?? ''), stop.error);
  d.check('Continue (using error output): good items and bad items leave on separate outputs',
    outputOf(eo, 'Charged').length === 4 && outputOf(eo, 'Send to review').length === 1 && runs.errorOutput.summary.status === 'success',
    `${outputOf(eo, 'Charged').length} charged, ${outputOf(eo, 'Send to review').length} to review`);
  d.check('Continue (regular output): the error travels on as an item with an "error" field',
    charge(reg).itemsOut[0] === 5 && (charge(reg).items[0] ?? []).some((i) => i.error), `${charge(reg).itemsOut[0]} items out`);
  d.check('Stop and Error raised a custom error on purpose', reg.status === 'error' && /over the 500 limit/.test(reg.error ?? ''), reg.error);
  Object.assign(d.data, {
    payments: PAYMENTS, code: CHARGE,
    modes: Object.fromEntries(Object.entries(runs).map(([m, r]) => [m, r.summary])),
  });
}));

// ---------------------------------------------------------------- error workflow
const alertWf = workflow('Error workflow: alert', [
  node('Error Trigger', 'errorTrigger', {}),
  setNode('Build alert', {
    workflow: '={{ $json.workflow.name }}',
    executionId: '={{ $json.execution.id }}',
    failedNode: '={{ $json.execution.lastNodeExecuted }}',
    message: '={{ $json.execution.error.message }}',
    mode: '={{ $json.execution.mode }}',
  }),
  node('Post to on-call', 'httpRequest', {
    method: 'POST', url: `${BACKEND}/api/mock/alerts?key=error-workflow`,
    sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json) }}', options: {},
  }, { v: 4.2 }),
], [['Error Trigger', 'Build alert'], ['Build alert', 'Post to on-call']]);

const draftAlertWf = { ...alertWf, name: `${alertWf.name} (unpublished copy)` };

const failingWf = (alertId, path = 'lab-nightly-import', title = 'Nightly import (fails)') => workflow(title, [
  webhookNode(path, { mode: 'onReceived' }),
  setNode('Parse file', { rows: '={{ $json.body.rows }}::number' }),
  node('Validate', 'stopAndError', { errorType: 'errorMessage', errorMessage: '=Import aborted: {{ $json.rows }} rows failed validation' }),
], [['Webhook', 'Parse file'], ['Parse file', 'Validate']], alertId ? { errorWorkflow: alertId } : {});

router.post('/error-workflow', demo('error-workflow', async (req, d) => {
  const rows = clamp(req.query.rows ?? 3, 1, 99);
  if (flag(req.query.mistake)) {
    const draft = await ensureWorkflow(draftAlertWf, { d, publish: false });
    const bad = await runWebhook(d, failingWf(draft.id, 'lab-nightly-import-draft', 'Nightly import (error workflow unpublished)'), 'lab-nightly-import-draft', { body: { rows } });
    await sleep(2500);
    const none = (await n8n.executions(draft.id, { d, limit: 5 })).filter((e) => new Date(e.startedAt) >= new Date(bad.summary.startedAt));
    d.check('Wrong: an unpublished error workflow is skipped (worker log: "… is not active and cannot be executed")', none.length === 0, `${none.length} error executions`);
    d.data.mistake = { errorExecutions: none.length, failing: bad.summary, log: `Calling Error Workflow for "${bad.ensured.id}". Workflow "${draft.id}" is not active and cannot be executed` };
  }
  const alert = await ensureWorkflow(alertWf, { d, publish: true });
  const before = callsFor('alerts:error-workflow').count;
  const { summary } = await runWebhook(d, failingWf(alert.id), 'lab-nightly-import', { body: { rows } });
  let got = null;
  for (let i = 0; i < 60 && !got; i++) {
    const entry = callsFor('alerts:error-workflow');
    got = entry.bodies.slice(before).find((b) => String(b?.executionId) === String(summary.id)) ?? null;
    if (!got) await sleep(200);
  }
  const alertRuns = await n8n.executions(alert.id, { d, limit: 5 });
  const alertExec = alertRuns.find((e) => new Date(e.startedAt) >= new Date(summary.startedAt));
  const alertSummary = alertExec ? summarize(await n8n.execution(alertExec.id, { d })) : null;
  d.check('The workflow failed at the Stop and Error node', summary.status === 'error' && summary.lastNode === 'Validate', `${summary.status} at ${summary.lastNode}`);
  d.check('n8n started the error workflow named in the failing workflow\'s settings', alertExec?.mode === 'error', alertExec ? `execution ${alertExec.id}, mode ${alertExec.mode}` : 'no error execution');
  d.check('The Error Trigger received the failed execution\'s id, node and message',
    got?.failedNode === 'Validate' && got?.message?.includes(`${rows} rows failed`), got ? `${got.failedNode}: ${got.message}` : 'no alert');
  d.check('The alert reached the on-call endpoint', Boolean(got), got ? 'POST /api/mock/alerts' : 'missing');
  Object.assign(d.data, { failing: summary, alert: got, alertExecution: alertSummary, settings: { errorWorkflow: alert.id } });
}));

// ---------------------------------------------------------------- executions API and retry
const syncWf = workflow('Order sync (flaky)', [
  webhookNode('lab-sync', { mode: 'onReceived' }),
  node('Call partner API', 'httpRequest', {
    url: `${BACKEND}/api/mock/flaky`, sendQuery: true,
    queryParameters: { parameters: [{ name: 'key', value: '={{ $json.body.key }}' }, { name: 'failTimes', value: '1' }] },
    options: {},
  }, { v: 4.2 }),
  setNode('Synced', { attempt: '={{ $json.attempt }}::number', ok: '={{ $json.ok }}::boolean' }),
], [['Webhook', 'Call partner API'], ['Call partner API', 'Synced']]);

router.post('/executions-api', demo('executions-api', async (req, d) => {
  const key = randomUUID();
  const first = await runWebhook(d, syncWf, 'lab-sync', { body: { key } });
  const failedId = first.summary.id;
  const errors = await n8n.api('GET', '/executions', undefined, { d, query: { workflowId: first.ensured.id, status: 'error', limit: '5' } });
  const retried = await n8n.api('POST', `/executions/${failedId}/retry`, { loadWorkflow: false }, { d });
  const retryId = retried.id ?? retried.data?.id;
  const retry = retryId ? await n8n.execution(retryId, { d }) : null;
  const original = await n8n.execution(failedId, { d });
  const recent = await n8n.executions(first.ensured.id, { d, limit: 10 });
  d.check('The first run failed with HTTP 503 from the partner API', first.summary.status === 'error' && /503|unavailable/i.test(first.summary.error ?? ''), first.summary.error);
  d.check('GET /executions?status=error found it', (errors.data ?? []).some((e) => e.id === failedId), `${(errors.data ?? []).length} failed execution(s) listed`);
  d.check('POST /executions/{id}/retry created a new execution that succeeded', retry?.status === 'success', retry ? `execution ${retry.id}: ${retry.status}` : JSON.stringify(retried).slice(0, 120));
  d.check('The retry is linked to the original (retryOf / retrySuccessId)', String(retry?.retryOf) === String(failedId) && String(original.retrySuccessId) === String(retry?.id),
    `retryOf ${retry?.retryOf}, retrySuccessId ${original.retrySuccessId}`);
  d.check('The retry started from the failed node, reusing the Webhook\'s saved output', retry && Object.keys(retry.data.resultData.runData).includes('Webhook'),
    `retried nodes: ${retry ? Object.keys(retry.data.resultData.runData).join(' → ') : '-'}`);
  Object.assign(d.data, {
    failed: first.summary, retry: retry ? summarize(retry) : null,
    list: recent.slice(0, 8).map((e) => ({ id: e.id, status: e.status, mode: e.mode, retryOf: e.retryOf, retrySuccessId: e.retrySuccessId, startedAt: e.startedAt, stoppedAt: e.stoppedAt })),
  });
}));

// ---------------------------------------------------------------- schedule trigger
const scheduleWf = (seconds) => workflow('Schedule: heartbeat', [
  node('Schedule Trigger', 'scheduleTrigger', { rule: { interval: [{ field: 'seconds', secondsInterval: seconds }] } }, { v: 1.2 }),
  setNode('Tick', { firedAt: '={{ $now.toISO() }}', scheduled: '={{ $json.timestamp }}' }),
  node('Report', 'httpRequest', {
    method: 'POST', url: `${BACKEND}/api/mock/notify?key=schedule`,
    sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json) }}', options: {},
  }, { v: 4.2 }),
], [['Schedule Trigger', 'Tick'], ['Tick', 'Report']]);

router.post('/schedule-trigger', demo('schedule-trigger', async (req, d) => {
  const seconds = clamp(req.query.seconds ?? 2, 2, 5);
  const ticks = clamp(req.query.ticks ?? 3, 2, 4);
  await withLock('schedule-demo', async () => {
    const wf = scheduleWf(seconds);
    if (flag(req.query.mistake)) {
      const draft = await ensureWorkflow(wf, { d, publish: false });
      const t0 = new Date();
      await sleep(seconds * 1000 + 800);
      const none = (await n8n.executions(draft.id, { d, limit: 5 })).filter((e) => new Date(e.startedAt) >= t0);
      d.check(`Wrong: a saved but unpublished schedule never fires (${seconds + 0.8} s, ${none.length} runs)`, none.length === 0, `${none.length} executions`);
      d.data.mistake = { waitedMs: seconds * 1000 + 800, executions: none.length };
    }
    const t0 = new Date();
    const ensured = await ensureWorkflow(wf, { d, publish: true });
    await sleep(seconds * 1000 * ticks + 900);
    await ensureWorkflow(wf, { d, publish: false });
    const after = new Date();
    await sleep(seconds * 1000 + 300);
    const all = (await n8n.executions(ensured.id, { d, limit: 20 })).filter((e) => new Date(e.startedAt) >= t0).reverse();
    const fired = all.filter((e) => new Date(e.startedAt) <= after);
    const late = all.filter((e) => new Date(e.startedAt) > after);
    const gaps = fired.slice(1).map((e, i) => new Date(e.startedAt) - new Date(fired[i].startedAt));
    // Each run's startedAt is when a worker picked the job up, so single gaps jitter; the average holds
    const avg = gaps.length ? gaps.reduce((s, g) => s + g, 0) / gaps.length : 0;
    d.check(`Published: the trigger fired about every ${seconds} s`, fired.length >= ticks - 1 && Math.abs(avg - seconds * 1000) < seconds * 350,
      `${fired.length} runs, average gap ${Math.round(avg)} ms (${gaps.map((g) => `${g}`).join(', ')} ms)`);
    d.check('Runs are recorded in "trigger" mode', fired.every((e) => e.mode === 'trigger'), [...new Set(fired.map((e) => e.mode))].join(', '));
    d.check('Unpublishing stopped the schedule', late.length === 0, `${late.length} runs after unpublishing`);
    Object.assign(d.data, {
      seconds, ticks, rule: { interval: [{ field: 'seconds', secondsInterval: seconds }] },
      runs: fired.map((e) => ({ id: e.id, status: e.status, mode: e.mode, atMs: new Date(e.startedAt) - t0, durationMs: new Date(e.stoppedAt) - new Date(e.startedAt) })),
      unpublishedAtMs: after - t0,
    });
  });
}));

export const ROUTES = [
  ['POST', '/api/demos/error-handling'],
  ['POST', '/api/demos/error-workflow'],
  ['POST', '/api/demos/executions-api'],
  ['POST', '/api/demos/schedule-trigger'],
];
