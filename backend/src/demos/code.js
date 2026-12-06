// Code and integrations: Code node (JavaScript, Python) in task runners, HTTP Request with
// pagination and retries, credentials, data tables.
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { demo, clamp, flag } from '../lab.js';
import { n8n } from '../n8n/client.js';
import { node, workflow, ensureWorkflow, withLock } from '../n8n/workflows.js';
import { webhookNode, codeNode, setNode, runWebhook } from '../n8n/run.js';
import { outputOf, runCount } from '../n8n/execution.js';
import { mockRouter, API_SECRET, callsFor } from '../mock.js';

export { mockRouter };
export const router = Router();

const BACKEND = (process.env.BACKEND_INTERNAL_URL || 'http://backend:8000').replace(/\/$/, '');

// ---------------------------------------------------------------- Code node: JavaScript
const JS_ALL = `// Run once for all items: $input.all() is every item, return an array of items
const crypto = require('crypto');      // allowed built-in (NODE_FUNCTION_ALLOW_BUILTIN)
const os = require('os');
const items = $input.all();
const total = items.reduce((sum, item) => sum + item.json.qty * item.json.price, 0);
return items.map((item, i) => ({
  json: {
    sku: item.json.sku,
    share: Math.round((item.json.qty * item.json.price / total) * 1000) / 10,
    fingerprint: crypto.createHash('sha256').update(item.json.sku).digest('hex').slice(0, 12),
    runner: os.hostname(),
  },
  pairedItem: i,
}));`;

const JS_EACH = `// Run once for each item: $json is the current item, return one object
return {
  ...$json,
  label: \`\${$json.sku.toUpperCase()} · \${$json.share} %\`,
  position: $itemIndex,
};`;

const JS_WRONG = `// Wrong: returns bare numbers instead of objects
return $input.all().map((item) => item.json.qty * item.json.price);`;

const jsWf = (wrong) => workflow(wrong ? 'Code node (wrong return shape)' : 'Code node: JavaScript', [
  webhookNode(wrong ? 'lab-code-js-wrong' : 'lab-code-js', { responseData: 'allEntries' }),
  node('Split Out', 'splitOut', { fieldToSplitOut: 'body.lines', options: {} }),
  ...(wrong
    ? [codeNode('Code', JS_WRONG)]
    : [codeNode('Once for all items', JS_ALL), codeNode('Once for each item', JS_EACH, { mode: 'runOnceForEachItem' })]),
], wrong
  ? [['Webhook', 'Split Out'], ['Split Out', 'Code']]
  : [['Webhook', 'Split Out'], ['Split Out', 'Once for all items'], ['Once for all items', 'Once for each item']]);

const LINES = [{ sku: 'mug', qty: 2, price: 9 }, { sku: 'kettle', qty: 1, price: 30 }, { sku: 'beans', qty: 3, price: 12 }, { sku: 'tray', qty: 4, price: 5 }];

router.post('/code-js', demo('code-js', async (req, d) => {
  const n = clamp(req.query.lines ?? 4, 1, 4);
  const lines = LINES.slice(0, n);
  if (flag(req.query.mistake)) {
    const bad = await runWebhook(d, jsWf(true), 'lab-code-js-wrong', { body: { lines } });
    d.check('Wrong: returning numbers instead of objects fails the node', bad.summary?.status === 'error', bad.summary?.error);
    d.data.mistake = { code: JS_WRONG, error: bad.summary?.error, execution: bad.summary };
  }
  const { response, exec, summary } = await runWebhook(d, jsWf(false), 'lab-code-js', { body: { lines } });
  const all = outputOf(exec, 'Once for all items');
  const each = Array.isArray(response.body) ? response.body : [];
  const shares = all.reduce((s, i) => s + i.share, 0);
  d.check('"Once for all items" saw every item at once (shares add up to 100 %)', Math.abs(shares - 100) < 0.5, `${shares.toFixed(1)} %`);
  d.check('An allowed built-in module (crypto) worked inside the sandbox', all.every((i) => /^[0-9a-f]{12}$/.test(i.fingerprint)), all[0]?.fingerprint);
  d.check('The code ran in an external task runner, not in n8n itself', all.every((i) => String(i.runner).startsWith('n8n-runners')), `runner ${all[0]?.runner}`);
  d.check('"Once for each item" ran per item with $json and $itemIndex', each.length === n && each.every((e, i) => e.position === i && e.label && !e.label.includes('undefined')), each.map((e) => e.label).join(', '));
  Object.assign(d.data, { lines, code: { all: JS_ALL, each: JS_EACH }, allItems: all, eachItems: each, execution: summary });
}));

// ---------------------------------------------------------------- Code node: Python
const PY_CODE = `# Native Python in the n8n runners sidecar. _items is the list of input items.
import statistics, socket

scores = [item["json"]["score"] for item in _items]
mean = statistics.mean(scores)
stdev = statistics.pstdev(scores) or 1
return [
    {"json": {
        "name": item["json"]["name"],
        "score": item["json"]["score"],
        "z": round((item["json"]["score"] - mean) / stdev, 2),
        "outlier": abs(item["json"]["score"] - mean) > 1.5 * stdev,
        "runner": socket.gethostname(),
    }}
    for item in _items
]`;

const PY_WRONG = `import os   # not in N8N_RUNNERS_STDLIB_ALLOW
return [{"json": {"home": os.environ.get("HOME")}}]`;

const pyWf = (wrong) => workflow(wrong ? 'Code node: Python (blocked import)' : 'Code node: Python', [
  webhookNode(wrong ? 'lab-code-py-wrong' : 'lab-code-py', { responseData: 'allEntries' }),
  node('Split Out', 'splitOut', { fieldToSplitOut: 'body.players', options: {} }),
  codeNode(wrong ? 'Python (import os)' : 'Python: z-scores', wrong ? PY_WRONG : PY_CODE, { language: 'pythonNative' }),
], [['Webhook', 'Split Out'], ['Split Out', wrong ? 'Python (import os)' : 'Python: z-scores']]);

router.post('/code-python', demo('code-python', async (req, d) => {
  const spike = clamp(req.query.spike ?? 95, 0, 200);
  const players = [
    { name: 'ana', score: 52 }, { name: 'bo', score: 48 }, { name: 'cy', score: 50 },
    { name: 'di', score: 47 }, { name: 'ed', score: 53 }, { name: 'fa', score: spike },
  ];
  if (flag(req.query.mistake)) {
    const bad = await runWebhook(d, pyWf(true), 'lab-code-py-wrong', { body: { players } });
    d.check('Wrong: importing a module that is not allow-listed fails', bad.summary?.status === 'error' && /os/.test(bad.summary?.error ?? ''), bad.summary?.error);
    d.data.mistake = { code: PY_WRONG, error: bad.summary?.error, execution: bad.summary };
  }
  const { response, summary } = await runWebhook(d, pyWf(false), 'lab-code-py', { body: { players } });
  const out = Array.isArray(response.body) ? response.body : [];
  const mean = players.reduce((s, p) => s + p.score, 0) / players.length;
  d.check('Python returned one item per player', out.length === players.length, `${out.length} items`);
  d.check('Python stdlib (statistics) computed z-scores', out.some((o) => o.z !== 0) && Math.abs(out.reduce((s, o) => s + o.z, 0)) < 0.1, `mean ${mean.toFixed(1)}`);
  d.check('Outliers were flagged', out.find((o) => o.name === 'fa')?.outlier === (Math.abs(spike - mean) > 1.5 * stdevOf(players.map((p) => p.score))),
    `fa: score ${spike}, outlier ${out.find((o) => o.name === 'fa')?.outlier}`);
  d.check('It ran in the Python task runner of the n8nio/runners sidecar', out.every((o) => String(o.runner).startsWith('n8n-runners')), `runner ${out[0]?.runner}`);
  Object.assign(d.data, { players, code: PY_CODE, results: out, execution: summary });
}));

function stdevOf(xs) {
  const m = xs.reduce((s, x) => s + x, 0) / xs.length;
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / xs.length) || 1;
}

// ---------------------------------------------------------------- HTTP Request
const httpWf = (base) => workflow(base.includes('localhost') ? 'HTTP Request to localhost' : 'HTTP Request: pagination and retries', [
  webhookNode(base.includes('localhost') ? 'lab-http-localhost' : 'lab-http', { mode: 'onReceived' }),
  node('Get all pages', 'httpRequest', {
    url: `${base}/api/mock/products`,
    options: {
      pagination: {
        pagination: {
          paginationMode: 'updateAParameterInEachRequest',
          parameters: { parameters: [{ type: 'qs', name: 'page', value: '={{ $pageCount + 1 }}' }] },
          paginationCompleteWhen: 'other',
          completeExpression: '={{ $response.body.nextPage === null }}',
          limitPagesFetched: true,
          maxRequests: 10,
        },
      },
    },
  }, { v: 4.2 }),
  node('Split Out', 'splitOut', { fieldToSplitOut: 'items', options: {} }),
  node('Flaky API (retry on fail)', 'httpRequest', {
    url: `${base}/api/mock/flaky`,
    sendQuery: true,
    queryParameters: { parameters: [{ name: 'key', value: '={{ $("Webhook").first().json.body.key }}' }, { name: 'failTimes', value: '={{ $("Webhook").first().json.body.failTimes }}' }] },
    options: {},
  }, { v: 4.2, extra: { retryOnFail: true, maxTries: 4, waitBetweenTries: 300, executeOnce: true } }),
], [['Webhook', 'Get all pages'], ['Get all pages', 'Split Out'], ['Split Out', 'Flaky API (retry on fail)']]);

router.post('/http-request', demo('http-request', async (req, d) => {
  const failTimes = clamp(req.query.failTimes ?? 2, 0, 3);
  const key = randomUUID();
  if (flag(req.query.mistake)) {
    const bad = await runWebhook(d, httpWf('http://localhost:8000'), 'lab-http-localhost', { body: { key: `${key}-bad`, failTimes: 0 } });
    d.check('Wrong: "localhost" inside the n8n container is n8n itself, so the call is refused', bad.summary?.status === 'error', bad.summary?.error);
    d.data.mistake = { url: 'http://localhost:8000/api/mock/products', error: bad.summary?.error, execution: bad.summary };
  }
  const { exec, summary } = await runWebhook(d, httpWf(BACKEND), 'lab-http', { body: { key, failTimes } });
  const pages = outputOf(exec, 'Get all pages');
  const products = outputOf(exec, 'Split Out');
  const flaky = callsFor(`flaky:${key}`);
  const final = outputOf(exec, 'Flaky API (retry on fail)')[0];
  d.check('Pagination followed nextPage until it was null', pages.length === 5 && pages.at(-1)?.nextPage === null, `${pages.length} pages fetched`);
  d.check('All 23 products arrived after Split Out', products.length === 23, `${products.length} products`);
  d.check(`Retry on fail rode out ${failTimes} × HTTP 503`, final?.ok === true && flaky.count === failTimes + 1, `${flaky.count} calls, success on attempt ${final?.attempt}`);
  d.check('Execute Once made one call, not one per product', flaky.count === failTimes + 1 && runCount(exec, 'Flaky API (retry on fail)') === 1, `${flaky.count} calls for ${products.length} items`);
  const t0 = flaky.times[0] ?? 0;
  Object.assign(d.data, {
    pages: pages.map((p) => ({ page: p.page, count: p.items?.length, nextPage: p.nextPage })),
    attempts: flaky.times.map((t, i) => ({ attempt: i + 1, atMs: t - t0, status: i < failTimes ? 503 : 200 })),
    failTimes, execution: summary,
  });
}));

// ---------------------------------------------------------------- Credentials
const CRED_NAME = 'Lab mock API key';
let credentialReady = null;

async function ensureCredential(d) {
  return withLock('credential', async () => {
    if (credentialReady) {
      d.command(`(credential "${CRED_NAME}" already in n8n as ${credentialReady})`);
      return credentialReady;
    }
    const list = await n8n.api('GET', '/credentials', undefined, { d });
    const data = { name: 'X-Api-Key', value: API_SECRET };
    const found = (list.data ?? []).find((c) => c.name === CRED_NAME);
    let id;
    if (found) {
      // The backend makes a new secret on every start: rotate the stored value
      await n8n.api('PATCH', `/credentials/${found.id}`, { name: CRED_NAME, type: 'httpHeaderAuth', data }, { d });
      id = found.id;
    } else {
      const created = await n8n.api('POST', '/credentials', { name: CRED_NAME, type: 'httpHeaderAuth', data }, { d });
      id = created.id;
    }
    credentialReady = id;
    return id;
  });
}

const credWf = (credId) => workflow(credId ? 'HTTP Request with a credential' : 'HTTP Request without a credential', [
  webhookNode(credId ? 'lab-credential' : 'lab-credential-missing', { mode: 'onReceived' }),
  node('Call protected API', 'httpRequest', {
    url: `${BACKEND}/api/mock/secure/orders`,
    ...(credId ? { authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth' } : {}),
    options: {},
  }, { v: 4.2, extra: credId ? { credentials: { httpHeaderAuth: { id: credId, name: CRED_NAME } } } : {} }),
], [['Webhook', 'Call protected API']]);

router.post('/credentials', demo('credentials', async (req, d) => {
  const credId = await ensureCredential(d);
  if (flag(req.query.mistake)) {
    const bad = await runWebhook(d, credWf(null), 'lab-credential-missing', { body: {} });
    d.check('Wrong: without the credential the API answers 401', bad.summary?.status === 'error' && /401|Authorization/i.test(bad.summary?.error ?? ''), bad.summary?.error);
    d.data.mistake = { error: bad.summary?.error, execution: bad.summary };
  }
  const stored = await n8n.api('GET', `/credentials/${credId}`, undefined, { d });
  const schema = await n8n.api('GET', '/credentials/schema/httpHeaderAuth', undefined, { d });
  const { exec, summary } = await runWebhook(d, credWf(credId), 'lab-credential', { body: {} });
  const out = outputOf(exec, 'Call protected API')[0];
  const storedText = JSON.stringify(stored);
  d.check('The workflow authenticated with the stored credential', out?.orders?.length === 2, `${out?.orders?.length ?? 0} orders`);
  d.check('Reading the credential back never returns the secret', !storedText.includes(API_SECRET), `fields returned: ${Object.keys(stored).join(', ')}`);
  d.check('The workflow JSON holds only a reference (id + name), not the secret', !JSON.stringify(credWf(credId)).includes(API_SECRET), `credentials.httpHeaderAuth = { id: "${credId}" }`);
  d.check('The credential type schema lists the fields to send', Boolean(schema?.properties?.name && schema?.properties?.value), Object.keys(schema?.properties ?? {}).join(', '));
  Object.assign(d.data, {
    credential: { id: credId, name: stored.name, type: stored.type, createdAt: stored.createdAt },
    returnedFields: Object.keys(stored), schemaFields: Object.keys(schema?.properties ?? {}),
    secretPreview: `${API_SECRET.slice(0, 4)}…${API_SECRET.slice(-2)} (${API_SECRET.length} chars, rotated on backend start)`,
    response: out, execution: summary,
  });
}));

// ---------------------------------------------------------------- Data tables
const TABLE = 'lab_signups';
const tableCols = [{ name: 'email', type: 'string' }, { name: 'plan', type: 'string' }, { name: 'seats', type: 'number' }];

async function ensureTable(d) {
  const list = await n8n.api('GET', '/data-tables', undefined, { d, query: { limit: '100' } });
  const found = (list.data ?? []).find((t) => t.name === TABLE);
  if (found) return found.id;
  const created = await n8n.api('POST', '/data-tables', { name: TABLE, columns: tableCols }, { d });
  return created.id;
}

const tableWf = (tableId) => workflow('Data table insert and read', [
  webhookNode('lab-datatable', { responseData: 'allEntries' }),
  node('Split Out', 'splitOut', { fieldToSplitOut: 'body.signups', options: {} }),
  node('Insert rows', 'dataTable', {
    resource: 'row', operation: 'insert',
    dataTableId: { __rl: true, value: tableId, mode: 'id' },
    columns: { mappingMode: 'autoMapInputData', value: {}, matchingColumns: [], schema: [], attemptToConvertTypes: false, convertFieldsToString: false },
    options: {},
  }, { v: 1.1 }),
  node('Read pro plans', 'dataTable', {
    resource: 'row', operation: 'get',
    dataTableId: { __rl: true, value: tableId, mode: 'id' },
    matchType: 'allConditions',
    filters: { conditions: [{ keyName: 'plan', condition: 'eq', keyValue: 'pro' }] },
    returnAll: true,
  }, { v: 1.1, extra: { executeOnce: true } }),
], [['Webhook', 'Split Out'], ['Split Out', 'Insert rows'], ['Insert rows', 'Read pro plans']]);

router.post('/data-tables', demo('data-tables', async (req, d) => {
  const n = clamp(req.query.signups ?? 5, 1, 10);
  await withLock('data-table-demo', async () => {
    const tableId = await ensureTable(d);
    await n8n.api('POST', `/data-tables/${tableId}/rows/clear`, undefined, { d }).catch(async (err) => {
      if (err.status !== 404 && err.status !== 405) throw err;
      await n8n.api('DELETE', `/data-tables/${tableId}/rows/clear`, undefined, { d });
    });
    const signups = Array.from({ length: n }, (_, i) => ({ email: `user${i + 1}@example.com`, plan: i % 2 ? 'pro' : 'free', seats: 1 + (i % 3) }));
    const { exec, summary } = await runWebhook(d, tableWf(tableId), 'lab-datatable', { body: { signups } });
    const upsert = await n8n.api('POST', `/data-tables/${tableId}/rows/upsert`, {
      filter: { type: 'and', filters: [{ columnName: 'email', condition: 'eq', value: 'user1@example.com' }] },
      data: { email: 'user1@example.com', plan: 'pro', seats: 10 },
      returnData: true,
    }, { d });
    const rows = await n8n.api('GET', `/data-tables/${tableId}/rows`, undefined, { d, query: { sortBy: 'id:asc', limit: '50' } });
    const pro = await n8n.api('GET', `/data-tables/${tableId}/rows`, undefined, {
      d, query: { filter: JSON.stringify({ type: 'and', filters: [{ columnName: 'plan', condition: 'eq', value: 'pro' }] }), limit: '50' },
    });
    const all = rows.data ?? [];
    const readInWf = outputOf(exec, 'Read pro plans');
    const expectedPro = signups.filter((s) => s.plan === 'pro').length;
    d.check('The Data Table node inserted one row per item', outputOf(exec, 'Insert rows').length === n, `${outputOf(exec, 'Insert rows').length} rows`);
    d.check('A filtered read inside the workflow saw only "pro" rows', readInWf.length === expectedPro && readInWf.every((r) => r.plan === 'pro'), `${readInWf.length} pro rows`);
    d.check('Upsert through the Public API updated the matching row instead of adding one', all.length === n && all.find((r) => r.email === 'user1@example.com')?.seats === 10,
      `${all.length} rows; user1 seats ${all.find((r) => r.email === 'user1@example.com')?.seats}`);
    d.check('Rows persist outside executions and can be filtered over the API', (pro.data ?? []).length === expectedPro + 1, `${(pro.data ?? []).length} pro rows after upsert`);
    Object.assign(d.data, { tableId, columns: tableCols, signups, rows: all, upserted: upsert, execution: summary });
  });
}));

export const ROUTES = [
  ['POST', '/api/demos/code-js'],
  ['POST', '/api/demos/code-python'],
  ['POST', '/api/demos/http-request'],
  ['POST', '/api/demos/credentials'],
  ['POST', '/api/demos/data-tables'],
];
