// Workflow basics: webhooks and responses, items, expressions, the publish model.
import { Router } from 'express';
import { demo, clamp, text, flag } from '../lab.js';
import { n8n, sleep } from '../n8n/client.js';
import { node, workflow, ensureWorkflow, withLock, forget, findByName, waitForWebhooks, LAB_PREFIX } from '../n8n/workflows.js';
import { webhookNode, respondNode, setNode, runWebhook, EXEC_HEADER } from '../n8n/run.js';
import { summarize, outputOf } from '../n8n/execution.js';

export const router = Router();

// ---------------------------------------------------------------- webhook + respond
const helloWf = workflow('Webhook and respond', [
  webhookNode('lab-hello', { mode: 'responseNode' }),
  setNode('Build greeting', {
    greeting: '=Hello, {{ $json.body.name }}!',
    nameLength: '={{ $json.body.name.length }}::number',
    receivedAt: '={{ $now.toISO() }}',
    method: '={{ $json.headers["x-forwarded-method"] ?? "POST" }}',
  }),
  respondNode('Respond to Webhook', {
    respondWith: 'json',
    responseBody: '={{ { greeting: $json.greeting, nameLength: $json.nameLength, receivedAt: $json.receivedAt } }}',
    options: { responseCode: '={{ $("Webhook").item.json.body.status }}' },
  }, [{ name: 'x-lab', value: 'n8n-visual-lab' }]),
], [['Webhook', 'Build greeting'], ['Build greeting', 'Respond to Webhook']]);

router.post('/webhook-respond', demo('webhook-respond', async (req, d) => {
  const name = text(req.query.name, 'Ada');
  const status = [200, 201, 202].includes(Number(req.query.status)) ? Number(req.query.status) : 201;
  if (flag(req.query.mistake)) {
    await ensureWorkflow(helloWf, { d });
    const test = await n8n.webhook('lab-hello', { kind: 'webhook-test', body: { name, status }, d });
    d.check('Wrong: the /webhook-test/ URL answers 404 when no one clicked "Execute workflow" in the editor',
      test.status === 404, test.body?.message ?? test.body);
    const wrongMethod = await n8n.webhook('lab-hello', { method: 'GET', d });
    d.check('Wrong: a GET to a POST-only webhook answers 404 with a hint', wrongMethod.status === 404, wrongMethod.body?.message ?? wrongMethod.body);
    d.data.mistakes = [
      { url: 'POST /webhook-test/lab-hello', status: test.status, body: test.body },
      { url: 'GET /webhook/lab-hello', status: wrongMethod.status, body: wrongMethod.body },
    ];
  }
  const { response, summary } = await runWebhook(d, helloWf, 'lab-hello', { body: { name, status } });
  d.check('The production URL /webhook/lab-hello answered', response.status === status, `HTTP ${response.status}`);
  d.check('Respond to Webhook built the JSON body', response.body?.greeting === `Hello, ${name}!`, JSON.stringify(response.body));
  d.check('Custom response header was set', response.headers['x-lab'] === 'n8n-visual-lab', `x-lab: ${response.headers['x-lab']}`);
  d.check('The run is stored as a production (webhook) execution', summary?.mode === 'webhook' && summary?.status === 'success',
    `execution ${summary?.id}: mode ${summary?.mode}, status ${summary?.status}`);
  Object.assign(d.data, {
    request: { method: 'POST', url: '/webhook/lab-hello', body: { name, status } },
    response: { status: response.status, body: response.body, headers: { 'x-lab': response.headers['x-lab'], [EXEC_HEADER]: response.headers[EXEC_HEADER] } },
    execution: summary,
  });
}));

// ---------------------------------------------------------------- items
const itemsWf = workflow('Items flow through nodes', [
  webhookNode('lab-items', { responseData: 'allEntries' }),
  node('Split Out', 'splitOut', { fieldToSplitOut: 'body.orders', options: {} }, { v: 1 }),
  setNode('Price each order', {
    sku: '={{ $json.sku }}',
    qty: '={{ $json.qty }}::number',
    lineTotal: '={{ $json.qty * $json.price }}::number',
    itemIndex: '={{ $itemIndex }}::number',
  }),
  node('Aggregate', 'aggregate', { aggregate: 'aggregateAllItemData', destinationFieldName: 'orders', options: {} }, { v: 1 }),
  setNode('Order summary', {
    orderCount: '={{ $json.orders.length }}::number',
    grandTotal: '={{ $json.orders.map(o => o.lineTotal).sum() }}::number',
  }),
], [['Webhook', 'Split Out'], ['Split Out', 'Price each order'], ['Price each order', 'Aggregate'], ['Aggregate', 'Order summary']]);

const SKUS = ['kettle', 'mug', 'teapot', 'filter', 'grinder', 'scale', 'beans', 'tray'];

router.post('/items', demo('items', async (req, d) => {
  const count = clamp(req.query.count ?? 5, 1, 20);
  const orders = Array.from({ length: count }, (_, i) => ({ sku: SKUS[i % SKUS.length], qty: (i % 3) + 1, price: 4 + ((i * 7) % 11) }));
  const { response, exec, summary } = await runWebhook(d, itemsWf, 'lab-items', { body: { orders } });
  const per = Object.fromEntries(summary.runs.map((r) => [r.node, r.itemsOut[0] ?? 0]));
  const expected = orders.reduce((s, o) => s + o.qty * o.price, 0);
  const priced = exec.data.resultData.runData['Price each order'][0].data.main[0];
  d.check('The Webhook node emitted 1 item (the whole request)', per.Webhook === 1, `${per.Webhook} item`);
  d.check(`Split Out turned 1 item into ${count}`, per['Split Out'] === count, `${per['Split Out']} items`);
  d.check('Edit Fields ran its expressions once per item, in one node run', per['Price each order'] === count && summary.runs.filter((r) => r.node === 'Price each order').length === 1,
    `${per['Price each order']} items, 1 run`);
  d.check('Every output item is paired with the input item it came from', priced.every((it, i) => it.pairedItem?.item === i), 'pairedItem.item = 0..n-1');
  d.check('Aggregate folded the items back into 1', per.Aggregate === 1 && response.body?.[0]?.grandTotal === expected, `grandTotal ${response.body?.[0]?.grandTotal} = ${expected}`);
  Object.assign(d.data, { orders, counts: per, response: response.body, execution: summary });
}));

// ---------------------------------------------------------------- expressions
const EXPRESSIONS = [
  ['Current item field', '{{ $json.body.user.name }}'],
  ['String extension', '{{ $json.body.user.name.toSnakeCase() }}'],
  ['Is it an email?', '{{ $json.body.user.email.isEmail() }}'],
  ['Array extension: sum', '{{ $json.body.orders.map(o => o.qty * o.price).sum() }}'],
  ['JMESPath query', "{{ $jmespath($json.body.orders, '[?qty > `1`].sku') }}"],
  ['Luxon date maths', "{{ DateTime.fromISO($json.body.user.signup).plus({ days: 30 }).toFormat('yyyy-LL-dd') }}"],
  ['Ternary with $if()', "{{ $if($json.body.user.vip, 'gold', 'standard') }}"],
  ['Another node by name', '{{ $("Webhook").item.json.headers["content-type"] }}'],
  ['Execution metadata', '{{ $execution.mode }} / {{ $workflow.name }}'],
  ['Item position', '{{ $itemIndex }} of {{ $input.all().length }}'],
];

const exprWf = workflow('Expressions', [
  webhookNode('lab-expressions'),
  node('Evaluate', 'set', {
    assignments: {
      assignments: EXPRESSIONS.map(([label, expr], i) => ({ id: `e${i}`, name: label, value: `=${expr}`, type: 'string' })),
    },
    includeOtherFields: false,
    options: {},
  }, { v: 3.4 }),
], [['Webhook', 'Evaluate']]);

const brokenExprWf = workflow('Expressions (broken reference)', [
  webhookNode('lab-expressions-broken'),
  setNode('Uses a missing node', { total: '={{ $("Price Orders").item.json.total }}' }),
], [['Webhook', 'Uses a missing node']]);

router.post('/expressions', demo('expressions', async (req, d) => {
  const name = text(req.query.name, 'Grace Hopper', 40);
  const vip = flag(req.query.vip ?? 'true');
  const body = {
    user: { name, email: 'grace@example.com', signup: '2026-11-20', vip },
    orders: [{ sku: 'mug', qty: 2, price: 9 }, { sku: 'kettle', qty: 1, price: 30 }, { sku: 'beans', qty: 3, price: 12 }],
  };
  if (flag(req.query.mistake)) {
    const broken = await runWebhook(d, brokenExprWf, 'lab-expressions-broken', { body });
    d.check('Wrong: $("Price Orders") names a node that does not exist, so the run fails', broken.summary?.status === 'error', broken.summary?.error);
    d.data.mistake = { expression: '{{ $("Price Orders").item.json.total }}', status: broken.response.status, error: broken.summary?.error, execution: broken.summary };
  }
  const { response, summary } = await runWebhook(d, exprWf, 'lab-expressions', { body });
  const out = response.body ?? {};
  const results = EXPRESSIONS.map(([label, expr]) => ({ label, expr, value: out[label] }));
  const v = (label) => out[label];
  d.check('$json reads the current item', v('Current item field') === name, v('Current item field'));
  d.check('n8n string and array extensions work (.toSnakeCase(), .isEmail(), .sum())',
    String(v('Is it an email?')) === 'true' && Number(v('Array extension: sum')) === 84, `${v('String extension')}, sum ${v('Array extension: sum')}`);
  d.check('Luxon DateTime added 30 days', v('Luxon date maths') === '2026-12-20', v('Luxon date maths'));
  d.check('$jmespath filtered the orders', String(v('JMESPath query')).includes('mug') && String(v('JMESPath query')).includes('beans') && !String(v('JMESPath query')).includes('kettle'), v('JMESPath query'));
  d.check('$("Webhook") reached back to an earlier node', v('Another node by name') === 'application/json', v('Another node by name'));
  Object.assign(d.data, { input: body, results, execution: summary });
}));

// ---------------------------------------------------------------- publish model and versions
const publishWf = (version) => workflow('Publish and versions', [
  webhookNode('lab-publish', { method: 'GET' }),
  setNode('Answer', { version, servedAt: '={{ $now.toISO() }}' }),
], [['Webhook', 'Answer']]);

router.post('/publish-versions', demo('publish-versions', async (req, d) => {
  const name = LAB_PREFIX + 'Publish and versions';
  await withLock(name, async () => {
    forget(name);
    const steps = [];
    // Republishing swaps the version behind a live path: wait until production serves it
    const waitForPayload = async (version) => {
      const t0 = Date.now();
      while (Date.now() - t0 < 20000) {
        const r = await n8n.webhook('lab-publish', { method: 'GET' });
        if (r.body?.version === version) break;
        await sleep(250);
      }
      d.command(`(waited ${Date.now() - t0} ms for production to switch to ${version})`);
    };
    const call = async (label) => {
      const r = await n8n.webhook('lab-publish', { method: 'GET', d });
      steps.push({ label, status: r.status, served: r.body?.version ?? null, message: r.status === 404 ? r.body?.message : null });
      return r;
    };
    // Start from a clean copy every time
    for (const w of await findByName(name, { d })) {
      if (w.active) await n8n.api('POST', `/workflows/${w.id}/unpublish`, undefined, { d });
      await n8n.api('DELETE', `/workflows/${w.id}`, undefined, { d });
    }
    const v1 = publishWf('v1');
    const created = await n8n.api('POST', '/workflows', { name, nodes: v1.nodes, connections: v1.connections, settings: v1.settings }, { d });
    const id = created.id;
    const r0 = await call('Saved, never published');
    await n8n.api('POST', `/workflows/${id}/publish`, {}, { d });
    await waitForWebhooks(v1, true, d);
    const r1 = await call('Published v1');
    const v2 = publishWf('v2');
    const saved = await n8n.api('PUT', `/workflows/${id}`, { name, nodes: v2.nodes, connections: v2.connections, settings: v2.settings },
      { d, query: { publishIfActive: 'false' } });
    await sleep(300);
    const r2 = await call('Saved v2 as a draft (publishIfActive=false)');
    await n8n.api('POST', `/workflows/${id}/publish`, {}, { d });
    await waitForPayload('v2');
    const r3 = await call('Published v2');
    const v3 = publishWf('v3');
    const auto = await n8n.api('PUT', `/workflows/${id}`, { name, nodes: v3.nodes, connections: v3.connections, settings: v3.settings }, { d });
    await waitForPayload('v3');
    const r4 = await call('PUT v3 without publishIfActive');
    const history = await n8n.api('GET', `/workflows/${id}/history`, undefined, { d });
    await n8n.api('POST', `/workflows/${id}/unpublish`, undefined, { d });
    await waitForWebhooks(v1, false, d);
    const r5 = await call('Unpublished');
    const versions = (history.data ?? history).map((h) => ({ versionId: h.versionId, createdAt: h.createdAt, authors: h.authors }));

    d.check('A saved but unpublished workflow has no production webhook', r0.status === 404, r0.body?.message);
    d.check('After publishing, the production URL serves v1', r1.status === 200 && r1.body?.version === 'v1', r1.body?.version);
    d.check('A draft save (publishIfActive=false) leaves the published version live', r2.body?.version === 'v1' && saved.activeVersionId !== saved.versionId,
      `still serving ${r2.body?.version}; draft ${saved.versionId?.slice(0, 8)} vs published ${saved.activeVersionId?.slice(0, 8)}`);
    d.check('Publishing again switches production to v2', r3.body?.version === 'v2', r3.body?.version);
    d.check('A plain PUT on a published workflow goes live at once', r4.body?.version === 'v3' && auto.activeVersionId === auto.versionId, `serving ${r4.body?.version}`);
    d.check('Workflow history kept every version', versions.length >= 3, `${versions.length} versions`);
    d.check('Unpublishing removes the production webhook', r5.status === 404, r5.body?.message);
    Object.assign(d.data, { workflowId: id, steps, versions });
  });
}));

export const ROUTES = [
  ['POST', '/api/demos/webhook-respond'],
  ['POST', '/api/demos/items'],
  ['POST', '/api/demos/expressions'],
  ['POST', '/api/demos/publish-versions'],
];
export { summarize, outputOf };
