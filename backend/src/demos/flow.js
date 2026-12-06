// Flow logic: IF / Switch routing, Merge, Loop Over Items, transform nodes, Wait, sub-workflows.
import { Router } from 'express';
import { demo, clamp, flag } from '../lab.js';
import { n8n, sleep, N8N_URL } from '../n8n/client.js';
import { node, workflow, ensureWorkflow } from '../n8n/workflows.js';
import { webhookNode, respondNode, setNode, runWebhook } from '../n8n/run.js';
import { summarize, outputOf, runCount } from '../n8n/execution.js';

export const router = Router();

/** A filter condition block as IF / Filter / Switch v3 store it. */
export const cond = (left, operation, right, type = 'number') => ({
  options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
  conditions: [{ id: `${left}-${operation}`.replace(/\W/g, ''), leftValue: left, rightValue: right, operator: { type, operation } }],
  combinator: 'and',
});

const REGIONS = ['eu', 'us', 'apac', 'eu', 'us', 'latam', 'eu', 'us', 'apac', 'eu', 'us', 'eu'];

// ---------------------------------------------------------------- IF and Switch
const routeWf = workflow('IF and Switch routing', [
  webhookNode('lab-routing'),
  node('Split Out', 'splitOut', { fieldToSplitOut: 'body.orders', options: {} }),
  node('Amount over limit?', 'if', { conditions: cond('={{ $json.amount }}', 'gt', '={{ $("Webhook").item.json.body.limit }}'), options: {} }, { v: 2.2 }),
  setNode('Needs approval', { id: '={{ $json.id }}', route: 'approval' }),
  setNode('Auto-approve', { id: '={{ $json.id }}', route: 'auto' }),
  node('Route by region', 'switch', {
    rules: {
      values: [
        { conditions: cond('={{ $json.region }}', 'equals', 'eu', 'string'), renameOutput: true, outputKey: 'EU' },
        { conditions: cond('={{ $json.region }}', 'equals', 'us', 'string'), renameOutput: true, outputKey: 'US' },
      ],
    },
    options: { fallbackOutput: 'extra', renameFallbackOutput: 'Rest of world' },
  }, { v: 3.2 }),
  setNode('EU desk', { id: '={{ $json.id }}', desk: 'eu' }),
  setNode('US desk', { id: '={{ $json.id }}', desk: 'us' }),
  setNode('Global desk', { id: '={{ $json.id }}', desk: 'global' }),
], [
  ['Webhook', 'Split Out'], ['Split Out', 'Amount over limit?'], ['Split Out', 'Route by region'],
  ['Amount over limit?', 'Needs approval', 0], ['Amount over limit?', 'Auto-approve', 1],
  ['Route by region', 'EU desk', 0], ['Route by region', 'US desk', 1], ['Route by region', 'Global desk', 2],
]);

router.post('/if-switch', demo('if-switch', async (req, d) => {
  const count = clamp(req.query.count ?? 10, 2, 12);
  const limit = clamp(req.query.limit ?? 100, 0, 500);
  const orders = Array.from({ length: count }, (_, i) => ({ id: `o${i + 1}`, amount: 20 + ((i * 53) % 260), region: REGIONS[i] }));
  const { exec, summary } = await runWebhook(d, routeWf, 'lab-routing', { body: { orders, limit } });
  const ifRun = summary.runs.find((r) => r.node === 'Amount over limit?');
  const sw = summary.runs.find((r) => r.node === 'Route by region');
  const over = orders.filter((o) => o.amount > limit).length;
  const count3 = (region) => orders.filter((o) => (region === 'rest' ? !['eu', 'us'].includes(o.region) : o.region === region)).length;
  d.check('IF sent items over the limit to the true output', ifRun.itemsOut[0] === over, `${ifRun.itemsOut[0]} true / ${ifRun.itemsOut[1]} false`);
  d.check('Every item left IF on exactly one output', ifRun.itemsOut[0] + ifRun.itemsOut[1] === count, `${count} in`);
  d.check('Switch routed by region with a fallback output', sw.itemsOut[0] === count3('eu') && sw.itemsOut[1] === count3('us') && sw.itemsOut[2] === count3('rest'),
    `EU ${sw.itemsOut[0]} · US ${sw.itemsOut[1]} · rest ${sw.itemsOut[2]}`);
  d.check('Both branches of Split Out received every item', runCount(exec, 'Amount over limit?') === 1 && runCount(exec, 'Route by region') === 1, 'one run each, all items');
  Object.assign(d.data, { orders, limit, execution: summary });
}));

// ---------------------------------------------------------------- Merge
const SQL_FIXED = 'SELECT input1.name, COUNT(input2.id) AS orders, SUM(input2.`total`) AS spent FROM input1 LEFT JOIN input2 ON input1.id = input2.id GROUP BY input1.name ORDER BY spent DESC';
const SQL_BROKEN = SQL_FIXED.replace('input2.`total`', 'input2.total');

const mergeSqlBrokenWf = workflow('Merge SQL (reserved word)', [
  webhookNode('lab-merge-broken', { mode: 'onReceived' }),
  node('Customers', 'splitOut', { fieldToSplitOut: 'body.customers', options: {} }),
  node('Orders', 'splitOut', { fieldToSplitOut: 'body.orders', options: {} }),
  node('SQL query', 'merge', { mode: 'combineBySql', query: SQL_BROKEN }, { v: 3.1 }),
], [['Webhook', 'Customers'], ['Webhook', 'Orders'], ['Customers', 'SQL query', 0, 'main', 0], ['Orders', 'SQL query', 0, 'main', 1]]);

const mergeWf = workflow('Merge modes', [
  webhookNode('lab-merge', { mode: 'onReceived' }),
  node('Customers', 'splitOut', { fieldToSplitOut: 'body.customers', options: {} }),
  node('Orders', 'splitOut', { fieldToSplitOut: 'body.orders', options: {} }),
  node('Append', 'merge', {}, { v: 3.1 }),
  node('Match on customer id', 'merge', {
    mode: 'combine', combineBy: 'combineByFields',
    fieldsToMatchString: 'id', joinMode: 'keepMatches', options: {},
  }, { v: 3.1 }),
  node('Enrich customers', 'merge', {
    mode: 'combine', combineBy: 'combineByFields',
    fieldsToMatchString: 'id', joinMode: 'enrichInput1', options: {},
  }, { v: 3.1 }),
  node('By position', 'merge', { mode: 'combine', combineBy: 'combineByPosition', options: {} }, { v: 3.1 }),
  node('SQL query', 'merge', {
    mode: 'combineBySql',
    query: SQL_FIXED,
  }, { v: 3.1 }),
], [
  ['Webhook', 'Customers'], ['Webhook', 'Orders'],
  ...['Append', 'Match on customer id', 'Enrich customers', 'By position', 'SQL query'].flatMap((m) => [['Customers', m, 0, 'main', 0], ['Orders', m, 0, 'main', 1]]),
]);

router.post('/merge', demo('merge', async (req, d) => {
  const customers = [{ id: 'c1', name: 'Ada' }, { id: 'c2', name: 'Linus' }, { id: 'c3', name: 'Grace' }, { id: 'c4', name: 'Ken' }];
  const orders = [{ id: 'c1', total: 30 }, { id: 'c3', total: 12 }, { id: 'c1', total: 8 }, { id: 'c9', total: 99 }];
  if (flag(req.query.mistake)) {
    const bad = await runWebhook(d, mergeSqlBrokenWf, 'lab-merge-broken', { body: { customers, orders } });
    d.check('Wrong: "total" is a reserved word in the SQL engine, so the query does not parse', bad.summary?.status === 'error' && /Parse error/.test(bad.summary?.error ?? ''),
      (bad.summary?.error ?? '').split('\n')[0]);
    d.data.mistake = { query: SQL_BROKEN, error: bad.summary?.error, execution: bad.summary };
  }
  const { exec, summary } = await runWebhook(d, mergeWf, 'lab-merge', { body: { customers, orders } });
  const out = (n) => outputOf(exec, n);
  const matched = out('Match on customer id');
  const enriched = out('Enrich customers');
  const sql = out('SQL query');
  d.check('Append stacked input 1 then input 2', out('Append').length === customers.length + orders.length, `${out('Append').length} items`);
  d.check('Combine by matching field kept only matches (c1 twice, c3)', matched.length === 3 && matched.every((m) => m.name && m.total), `${matched.length} matches`);
  d.check('Enrich input 1 kept every customer, matched or not', enriched.length >= customers.length, `${enriched.length} items`);
  d.check('Combine by position paired item 0 with item 0', out('By position').length === 4 && out('By position')[0].name === 'Ada', `${out('By position').length} pairs`);
  d.check('SQL mode ran a LEFT JOIN with GROUP BY over both inputs', sql.length === 4 && sql[0]?.name === 'Ada' && Number(sql[0]?.spent) === 38, JSON.stringify(sql[0]));
  const results = Object.fromEntries(['Append', 'Match on customer id', 'Enrich customers', 'By position', 'SQL query'].map((n) => [n, out(n).slice(0, 8)]));
  Object.assign(d.data, { customers, orders, results, sql: SQL_FIXED, execution: summary });
}));

// ---------------------------------------------------------------- Loop Over Items
const loopWf = (broken) => workflow(broken ? 'Loop Over Items (not looped back)' : 'Loop Over Items', [
  webhookNode(broken ? 'lab-loop-broken' : 'lab-loop', { mode: 'onReceived' }),
  node('Split Out', 'splitOut', { fieldToSplitOut: 'body.rows', options: {} }),
  node('Loop Over Items', 'splitInBatches', { batchSize: '={{ $("Webhook").first().json.body.batchSize }}', options: {} }, { v: 3 }),
  setNode('Process batch', { row: '={{ $json.row }}', batch: '={{ $runIndex + 1 }}::number' }),
  setNode('Done', { rows: '={{ $input.all().length }}::number' }),
], [
  ['Webhook', 'Split Out'], ['Split Out', 'Loop Over Items'],
  ['Loop Over Items', 'Done', 0], ['Loop Over Items', 'Process batch', 1],
  ...(broken ? [] : [['Process batch', 'Loop Over Items']]),
]);

router.post('/loop-batches', demo('loop-batches', async (req, d) => {
  const rows = clamp(req.query.rows ?? 10, 1, 30);
  const batchSize = clamp(req.query.batchSize ?? 3, 1, 10);
  const body = { rows: Array.from({ length: rows }, (_, i) => ({ row: i + 1 })), batchSize };
  if (flag(req.query.mistake)) {
    const bad = await runWebhook(d, loopWf(true), 'lab-loop-broken', { body });
    const badRuns = runCount(bad.exec, 'Process batch');
    d.check('Wrong: without the link back to Loop Over Items only the first batch is processed', badRuns === 1 && runCount(bad.exec, 'Done') === 0,
      `Process batch ran ${badRuns}×, Done never ran`);
    d.data.mistake = { execution: bad.summary, processed: outputOf(bad.exec, 'Process batch').length };
  }
  const { exec, summary } = await runWebhook(d, loopWf(false), 'lab-loop', { body });
  const expected = Math.ceil(rows / batchSize);
  const batches = exec.data.resultData.runData['Process batch'].map((r) => r.data.main[0].map((i) => i.json.row));
  d.check(`Process batch ran once per batch (${rows} rows / ${batchSize} = ${expected} runs)`, batches.length === expected, `${batches.length} runs`);
  d.check('Each run received at most batchSize items', batches.every((b) => b.length <= batchSize), batches.map((b) => b.length).join(' + '));
  d.check('The done output fired once with every row', runCount(exec, 'Done') === 1 && outputOf(exec, 'Loop Over Items', 0).length === rows,
    `${outputOf(exec, 'Loop Over Items', 0).length} rows on "done"`);
  Object.assign(d.data, { rows, batchSize, batches, execution: summary });
}));

// ---------------------------------------------------------------- transform nodes
const transformWf = workflow('Filter, dedupe, sort, limit, summarize', [
  webhookNode('lab-transform', { mode: 'onReceived' }),
  node('Split Out', 'splitOut', { fieldToSplitOut: 'body.events', options: {} }),
  node('Filter', 'filter', { conditions: cond('={{ $json.status }}', 'equals', 'ok', 'string'), options: {} }, { v: 2.2 }),
  node('Remove Duplicates', 'removeDuplicates', { compare: 'selectedFields', fieldsToCompare: 'user', options: {} }, { v: 1.1 }),
  node('Sort', 'sort', { sortFieldsUi: { sortField: [{ fieldName: 'score', order: 'descending' }] }, options: {} }),
  node('Limit', 'limit', { maxItems: '={{ $("Webhook").first().json.body.top }}' }),
  node('Summarize', 'summarize', {
    fieldsToSummarize: { values: [{ aggregation: 'count', field: 'user' }, { aggregation: 'sum', field: 'score' }] },
    fieldsToSplitBy: 'country', options: {},
  }, { v: 1.1 }),
], [
  ['Webhook', 'Split Out'], ['Split Out', 'Filter'], ['Filter', 'Remove Duplicates'], ['Remove Duplicates', 'Sort'], ['Sort', 'Limit'],
  ['Split Out', 'Summarize'],
]);

const USERS = ['ana', 'bo', 'cy', 'di', 'ed', 'fa', 'gu', 'ha'];
const COUNTRIES = ['PT', 'SE', 'JP', 'BR'];

router.post('/transform', demo('transform', async (req, d) => {
  const n = clamp(req.query.events ?? 16, 4, 40);
  const top = clamp(req.query.top ?? 3, 1, 10);
  const events = Array.from({ length: n }, (_, i) => ({
    user: USERS[(i * 5) % USERS.length], country: COUNTRIES[i % COUNTRIES.length],
    status: i % 4 === 3 ? 'failed' : 'ok', score: (i * 37) % 100,
  }));
  const { exec, summary } = await runWebhook(d, transformWf, 'lab-transform', { body: { events, top } });
  const ok = events.filter((e) => e.status === 'ok');
  const firstPerUser = [...new Map(ok.map((e) => [e.user, e])).values()];
  // Remove Duplicates keeps the first item it sees for each user
  const seen = new Set();
  const deduped = ok.filter((e) => (seen.has(e.user) ? false : seen.add(e.user)));
  const expectTop = [...deduped].sort((a, b) => b.score - a.score).slice(0, top).map((e) => e.score);
  const gotTop = outputOf(exec, 'Limit').map((e) => e.score);
  const sums = outputOf(exec, 'Summarize');
  d.check('Filter dropped the failed events', outputOf(exec, 'Filter').length === ok.length, `${n} → ${ok.length}`);
  d.check('Remove Duplicates kept one event per user', outputOf(exec, 'Remove Duplicates').length === firstPerUser.length, `${ok.length} → ${firstPerUser.length}`);
  d.check(`Sort + Limit returned the top ${top} scores`, JSON.stringify(gotTop) === JSON.stringify(expectTop), gotTop.join(', '));
  d.check('Summarize grouped by country with count and sum', sums.length === COUNTRIES.length && sums.every((s) => 'count_user' in s && 'sum_score' in s),
    sums.map((s) => `${s.country}:${s.count_user}`).join(' '));
  Object.assign(d.data, { events, top, counts: Object.fromEntries(summary.runs.map((r) => [r.node, r.itemsOut[0]])), topItems: outputOf(exec, 'Limit'), summary: sums, execution: summary });
}));

// ---------------------------------------------------------------- Wait
const waitWf = workflow('Wait for approval', [
  webhookNode('lab-wait', { mode: 'responseNode' }),
  setNode('Request', { request: '={{ $json.body.request }}', amount: '={{ $json.body.amount }}::number' }),
  respondNode('Reply with resume URL', { respondWith: 'json', responseBody: '={{ { resumeUrl: $execution.resumeUrl, executionId: $execution.id } }}' }),
  node('Wait for decision', 'wait', { resume: 'webhook', httpMethod: 'POST', options: {} }, { v: 1.1 }),
  setNode('Decision', {
    request: '={{ $("Request").item.json.request }}',
    decision: '={{ $json.body.decision }}',
  }),
], [['Webhook', 'Request'], ['Request', 'Reply with resume URL'], ['Reply with resume URL', 'Wait for decision'], ['Wait for decision', 'Decision']]);

const timerWf = workflow('Wait for a time interval', [
  webhookNode('lab-wait-timer', { mode: 'onReceived' }),
  node('Wait', 'wait', { amount: '={{ $json.body.seconds }}', unit: 'seconds' }, { v: 1.1 }),
  setNode('After the wait', { resumedAt: '={{ $now.toISO() }}' }),
], [['Webhook', 'Wait'], ['Wait', 'After the wait']]);

router.post('/wait', demo('wait', async (req, d) => {
  const decision = ['approved', 'rejected'].includes(req.query.decision) ? req.query.decision : 'approved';
  const pauseMs = clamp(req.query.pauseMs ?? 1500, 200, 4000);
  await ensureWorkflow(waitWf, { d });
  const first = await n8n.webhook('lab-wait', { body: { request: 'New laptop', amount: 1800 }, d });
  const execId = first.body.executionId;
  const waiting = await n8n.execution(execId, { d, until: (e) => e.status === 'waiting' });
  await sleep(pauseMs);
  // n8n built the resume URL from WEBHOOK_URL; the backend reaches n8n at the same host
  const resumeUrl = String(first.body.resumeUrl).replace(/^https?:\/\/[^/]+/, N8N_URL);
  const resumed = await n8n.webhook(resumeUrl, { body: { decision }, d });
  const done = await n8n.execution(execId, { d });
  const summary = summarize(done);
  d.check('The webhook answered straight away with a resume URL', first.status === 200 && /webhook-waiting/.test(first.body.resumeUrl), String(first.body.resumeUrl).replace(/signature=[^&]+/, 'signature=…'));
  d.check('The execution parked with status "waiting"', waiting.status === 'waiting', `status ${waiting.status}`);
  d.check('Calling the resume URL continued the same execution', resumed.status === 200 && done.id === execId && done.status === 'success', `execution ${done.id}: ${done.status}`);
  d.check('Data sent to the resume URL reached the next node', outputOf(done, 'Decision')[0]?.decision === decision, outputOf(done, 'Decision')[0]?.decision);

  // A timed wait: under 65 s n8n keeps it in memory; longer waits are written to the database
  const seconds = clamp(req.query.seconds ?? 2, 1, 4);
  const timed = await runWebhook(d, timerWf, 'lab-wait-timer', { body: { seconds }, timeoutMs: 15000 });
  const waitRun = timed.exec.data.resultData.runData;
  const gap = waitRun['After the wait'][0].startTime - waitRun.Webhook[0].startTime;
  d.check(`The timed Wait resumed after about ${seconds} s`, gap >= seconds * 1000 - 50, `${gap} ms between Webhook and the next node`);
  Object.assign(d.data, {
    decision, pauseMs, startedAt: waiting.startedAt, waitTill: waiting.waitTill, resumedAfterMs: pauseMs,
    execution: summary, timed: { seconds, gapMs: gap, execution: timed.summary },
  });
}));

// ---------------------------------------------------------------- sub-workflows
const childWf = workflow('Sub-workflow: price a line', [
  node('When called by another workflow', 'executeWorkflowTrigger', { inputSource: 'passthrough' }, { v: 1.1 }),
  setNode('Price line', {
    sku: '={{ $json.sku }}',
    lineTotal: '={{ $json.qty * $json.price * (1 + $json.taxRate) }}::number',
    pricedBy: '={{ $workflow.name }}',
    childExecution: '={{ $execution.id }}',
  }),
], [['When called by another workflow', 'Price line']]);

const draftChildWf = { ...childWf, name: `${childWf.name} (draft copy)` };

const parentWf = (childId, mode, path = `lab-subworkflow-${mode}`, title = `Parent calls sub-workflow (${mode})`) => workflow(title, [
  webhookNode(path, { responseData: 'allEntries' }),
  node('Split Out', 'splitOut', { fieldToSplitOut: 'body.lines', options: {} }),
  node('Execute Workflow', 'executeWorkflow', {
    source: 'database',
    workflowId: { __rl: true, value: childId, mode: 'id' },
    mode,
    options: { waitForSubWorkflow: true },
  }, { v: 1.2 }),
], [['Webhook', 'Split Out'], ['Split Out', 'Execute Workflow']]);

router.post('/sub-workflows', demo('sub-workflows', async (req, d) => {
  const mode = req.query.mode === 'each' ? 'each' : 'once';
  const n = clamp(req.query.lines ?? 3, 1, 6);
  const lines = Array.from({ length: n }, (_, i) => ({ sku: ['mug', 'kettle', 'beans', 'tray', 'filter', 'scale'][i], qty: i + 1, price: 10 + i * 5, taxRate: 0.2 }));
  if (flag(req.query.mistake)) {
    const draft = await ensureWorkflow(draftChildWf, { d, publish: false });
    const { error } = await d.attempt('publish a parent whose sub-workflow is only saved, never published',
      () => ensureWorkflow(parentWf(draft.id, mode, 'lab-subworkflow-draft', 'Parent calls an unpublished sub-workflow'), { d }));
    d.check('Wrong: n8n refuses to publish a parent that calls an unpublished sub-workflow', /not published/.test(error ?? ''), error?.replace(/^N8nError: [^:]+: /, ''));
    d.data.mistake = { error };
  }
  const child = await ensureWorkflow(childWf, { d, publish: true });
  const { response, exec, summary } = await runWebhook(d, parentWf(child.id, mode), `lab-subworkflow-${mode}`, { body: { lines } });
  const childRuns = await n8n.executions(child.id, { d, limit: 20 });
  const fresh = childRuns.filter((e) => new Date(e.startedAt) >= new Date(exec.startedAt));
  const out = Array.isArray(response.body) ? response.body : [];
  d.check('The parent received the sub-workflow\'s output items', out.length === n && out.every((o) => o.pricedBy?.includes('Sub-workflow')), `${out.length} items back`);
  d.check(mode === 'once' ? 'Mode "once": one sub-workflow execution for all items' : 'Mode "each": one sub-workflow execution per item',
    fresh.length === (mode === 'once' ? 1 : n), `${fresh.length} child execution(s)`);
  d.check('Child executions are recorded separately, in "integrated" mode', fresh.every((e) => e.mode === 'integrated'), fresh.map((e) => `${e.id}:${e.mode}`).join(' '));
  d.check('The child computed the totals', Math.abs(out[0]?.lineTotal - lines[0].qty * lines[0].price * 1.2) < 1e-9, `first line ${out[0]?.lineTotal}`);
  Object.assign(d.data, {
    mode, lines, results: out, childWorkflowId: child.id,
    childExecutions: fresh.map((e) => ({ id: e.id, status: e.status, mode: e.mode, startedAt: e.startedAt, stoppedAt: e.stoppedAt })),
    execution: summary,
  });
}));

export const ROUTES = [
  ['POST', '/api/demos/if-switch'],
  ['POST', '/api/demos/merge'],
  ['POST', '/api/demos/loop-batches'],
  ['POST', '/api/demos/transform'],
  ['POST', '/api/demos/wait'],
  ['POST', '/api/demos/sub-workflows'],
];
