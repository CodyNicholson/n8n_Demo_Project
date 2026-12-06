import { webhookFlow, run, wrong } from './shared.js';

const C = 'Code and integrations';

export const CODE = [
  {
    id: 'code-js',
    category: C,
    title: 'Code node: JavaScript',
    tagline: 'Write JavaScript when no node does the job, in a sandboxed task runner',
    description: [
      'The Code node runs your JavaScript in one of two modes. "Run once for all items" gives you $input.all() and expects an array of items back. "Run once for each item" gives you $json and expects one object back.',
      'In n8n 2.0 and later the code does not run inside n8n: it goes to a task runner, a separate process (here the n8nio/runners sidecar next to each worker). Built-in modules are blocked unless allowed with NODE_FUNCTION_ALLOW_BUILTIN; this lab allows crypto and os.',
      'The first node computes each line\'s share of the total (it needs every item), the second labels each line (it needs one item). Each output shows which runner ran it.',
    ],
    keyApis: ['$input.all()', '$json', '$itemIndex', 'pairedItem', 'runOnceForAllItems / runOnceForEachItem', 'NODE_FUNCTION_ALLOW_BUILTIN'],
    useCases: ['Custom maths across items', 'Reshape awkward API responses', 'Hashing and signing'],
    snippet: {
      lang: 'js', name: 'Once for all items',
      code: `const crypto = require('crypto');      // allowed built-in (NODE_FUNCTION_ALLOW_BUILTIN)
const items = $input.all();
const total = items.reduce((sum, item) => sum + item.json.qty * item.json.price, 0);
return items.map((item, i) => ({
  json: {
    sku: item.json.sku,
    share: Math.round((item.json.qty * item.json.price / total) * 1000) / 10,
    fingerprint: crypto.createHash('sha256').update(item.json.sku).digest('hex').slice(0, 12),
  },
  pairedItem: i,
}));`,
    },
    inputs: [{ name: 'lines', label: 'Order lines (1–4)', type: 'number', min: 1, max: 4, default: 4 }],
    flow: webhookFlow('code-js', 'lab-code-js', { runner: true }),
    actions: [
      run('code-js', 'Run the code', (i) => ({ lines: i.lines })),
      wrong('code-js', 'Return the wrong shape', (i) => ({ lines: i.lines })),
    ],
    pitfalls: [
      {
        mistake: 'Returning plain values instead of objects',
        symptom: "Code doesn't return items properly (Please return an array of objects, one for each item you would like to output.)",
        why: 'Every item must be an object. In "all items" mode return an array of objects (or { json } wrappers).',
        fix: 'Wrap values: return values.map((v) => ({ json: { value: v } })).',
        avoid: 'Return objects from the start, and keep the mode in mind: array for all items, one object for each item.',
        lang: 'js',
        wrongCode: 'return $input.all().map((item) => item.json.qty * item.json.price);',
        rightCode: 'return $input.all().map((item) => ({ json: { total: item.json.qty * item.json.price } }));',
        reproduce: 'mistake',
      },
      {
        mistake: 'Requiring a module that is not allowed',
        symptom: "Module 'fs' is disallowed [line 1] (DisallowedModuleError)",
        why: 'Task runners block every built-in and npm module that is not on the allow-list.',
        fix: 'Add the module to NODE_FUNCTION_ALLOW_BUILTIN (built-ins) or NODE_FUNCTION_ALLOW_EXTERNAL (npm) in the runner\'s config, and install npm modules into a custom runners image.',
        avoid: 'Allow only what workflows need. See "Code sandbox and node limits".',
      },
    ],
    visual: 'code-js',
  },
  {
    id: 'code-python',
    category: C,
    title: 'Code node: Python',
    tagline: 'Native Python in the task runner, with an allow-listed standard library',
    description: [
      'Since 2.0, Python Code nodes run real CPython in the runners image (the old Pyodide version is gone). Items arrive as _items (all items) or _item (each item), and you return a list of {"json": …} dicts.',
      'Only allow-listed standard library modules can be imported (N8N_RUNNERS_STDLIB_ALLOW); third-party packages need N8N_RUNNERS_EXTERNAL_ALLOW and a custom image. This lab allows json, math, statistics, datetime, hashlib, socket, re and collections.',
      'The demo scores six players with statistics.mean and pstdev and flags outliers. Raise the spike to see a player cross the line.',
    ],
    keyApis: ['_items', '_item', 'N8N_RUNNERS_STDLIB_ALLOW', 'N8N_RUNNERS_EXTERNAL_ALLOW', 'language: pythonNative'],
    useCases: ['Statistics and data science helpers', 'Reuse existing Python snippets'],
    snippet: {
      lang: 'python', name: 'Python: z-scores',
      code: `import statistics, socket
scores = [item["json"]["score"] for item in _items]
mean = statistics.mean(scores)
stdev = statistics.pstdev(scores) or 1
return [
    {"json": {
        "name": item["json"]["name"],
        "z": round((item["json"]["score"] - mean) / stdev, 2),
        "outlier": abs(item["json"]["score"] - mean) > 1.5 * stdev,
        "runner": socket.gethostname(),
    }}
    for item in _items
]`,
    },
    inputs: [{ name: 'spike', label: 'Score of player "fa" (0–200)', type: 'number', min: 0, max: 200, default: 95 }],
    flow: webhookFlow('code-python', 'lab-code-py', { runner: true }),
    actions: [
      run('code-python', 'Run the Python', (i) => ({ spike: i.spike })),
      wrong('code-python', 'Import os', (i) => ({ spike: i.spike })),
    ],
    pitfalls: [
      {
        mistake: 'Importing a module that is not allow-listed',
        symptom: "Security violations detected (Line 1: Import of standard library module 'os' is disallowed. Allowed stdlib modules: collections, datetime, hashlib, json, math, re, socket, statistics)",
        why: 'The Python runner checks imports before running and refuses anything outside N8N_RUNNERS_STDLIB_ALLOW.',
        fix: 'Add the module to N8N_RUNNERS_STDLIB_ALLOW in the runners container (or n8n-task-runners.json), if it is safe to allow.',
        avoid: 'Keep the list short; os and subprocess give code access to the container.',
        lang: 'python',
        wrongCode: 'import os\nreturn [{"json": {"home": os.environ.get("HOME")}}]',
        rightCode: 'import statistics\nreturn [{"json": {"mean": statistics.mean([1, 2, 3])}}]',
        reproduce: 'mistake',
      },
      {
        mistake: 'Expecting Python to run without the runners sidecar',
        symptom: 'The Python Code node fails, or waits until the task request times out',
        why: 'Since 2.0 Python runs only in an external task runner (n8nio/runners image).',
        fix: 'Add the runners sidecar next to n8n (and next to each worker in queue mode) with N8N_RUNNERS_MODE=external.',
        avoid: 'Pin the runners image to the same version as n8n.',
      },
    ],
    visual: 'code-python',
  },
  {
    id: 'http-request',
    category: C,
    title: 'HTTP Request: pagination and retries',
    tagline: 'Call any API, follow its pages and ride out failures',
    description: [
      'HTTP Request is the node for any API without its own node. It can follow pagination (update a page parameter until a condition is met), retry on failure, and run once instead of once per item.',
      'The demo fetches 23 products from a mock API, 5 per page: n8n keeps asking for page = $pageCount + 1 until the body says nextPage is null. Then it calls a flaky endpoint that answers 503 the first N times; "Retry on fail" keeps trying, 300 ms apart. "Execute once" makes one call, not one per product.',
      '"Do it wrong" points the node at http://localhost. Inside the n8n container, localhost is n8n itself.',
    ],
    keyApis: ['pagination: updateAParameterInEachRequest', '$pageCount', '$response.body', 'retryOnFail / maxTries', 'executeOnce'],
    useCases: ['Sync all records from a paginated API', 'Call flaky partner APIs', 'Webhooks out to other systems'],
    snippet: {
      lang: 'json', name: 'Get all pages',
      code: `"options": { "pagination": { "pagination": {
  "paginationMode": "updateAParameterInEachRequest",
  "parameters": { "parameters": [{ "type": "qs", "name": "page", "value": "={{ $pageCount + 1 }}" }] },
  "paginationCompleteWhen": "other",
  "completeExpression": "={{ $response.body.nextPage === null }}",
  "limitPagesFetched": true, "maxRequests": 10 } } }

// node settings on "Flaky API"
"retryOnFail": true, "maxTries": 4, "waitBetweenTries": 300, "executeOnce": true`,
    },
    inputs: [{ name: 'failTimes', label: 'Failures before success (0–3)', type: 'number', min: 0, max: 3, default: 2 }],
    flow: webhookFlow('http-request', 'lab-http', { ext: 'GET /api/mock/products?page=1…5, GET /flaky (503, 503, 200)' }),
    actions: [
      run('http-request', 'Fetch and retry', (i) => ({ failTimes: i.failTimes })),
      wrong('http-request', 'Call localhost', (i) => ({ failTimes: i.failTimes })),
    ],
    pitfalls: [
      {
        mistake: 'Calling localhost from n8n in Docker',
        symptom: 'The service refused the connection - perhaps it is offline',
        why: 'In a container, localhost is the container itself, not your machine or another container.',
        fix: 'Use the service name on the Docker network (http://backend:8000) or host.docker.internal for the host.',
        avoid: 'Write service URLs as they are seen from inside the n8n container.',
        reproduce: 'mistake',
      },
      {
        mistake: 'Pagination that never ends',
        symptom: 'The node runs for a long time and returns the same page again and again',
        why: 'The completion condition never becomes true, for example because the API returns an empty list instead of nextPage: null.',
        fix: 'Match the condition to what the API really returns, and set "Limit pages fetched".',
        avoid: 'Always set maxRequests as a safety net.',
      },
      {
        mistake: 'No retry on a flaky API',
        symptom: 'Service unavailable - try again later or consider setting this node to retry automatically (in the node settings)',
        why: 'By default a node fails on the first error.',
        fix: 'Turn on Retry On Fail with a wait between tries, and an error output or error workflow for the last failure.',
        avoid: 'Turn on retries for every call to a service you do not control.',
      },
    ],
    visual: 'http-request',
  },
  {
    id: 'credentials',
    category: C,
    title: 'Credentials',
    tagline: 'Secrets live encrypted in n8n; workflows only point at them',
    description: [
      'A credential holds a secret (API key, OAuth token, password) encrypted with N8N_ENCRYPTION_KEY. Workflows store only the credential\'s id and name, so you can share or export a workflow without leaking the secret.',
      'The lab creates an "HTTP Header Auth" credential over the Public API (rotating its value on every backend start), then calls a protected mock API with it. Reading the credential back returns metadata only, never the secret.',
      '"Do it wrong" calls the same API with no credential and gets the 401.',
    ],
    keyApis: ['POST /credentials', 'PATCH /credentials/{id}', 'GET /credentials/schema/{type}', 'httpHeaderAuth', 'N8N_ENCRYPTION_KEY'],
    useCases: ['Store API keys once, use them everywhere', 'Rotate a key without editing workflows'],
    snippet: {
      lang: 'json', name: 'what the workflow stores',
      code: `{ "type": "n8n-nodes-base.httpRequest",
  "parameters": { "url": "http://backend:8000/api/mock/secure/orders",
    "authentication": "genericCredentialType", "genericAuthType": "httpHeaderAuth" },
  "credentials": { "httpHeaderAuth": { "id": "bK7wcCuz1TdgWu0c", "name": "Lab mock API key" } } }

POST /api/v1/credentials
{ "name": "Lab mock API key", "type": "httpHeaderAuth",
  "data": { "name": "X-Api-Key", "value": "<secret>" } }`,
    },
    inputs: [],
    flow: webhookFlow('credentials', 'lab-credential', {
      ext: 'GET /secure/orders with X-Api-Key',
      extra: [['worker', 'db', 'load + decrypt the credential']],
    }),
    actions: [run('credentials', 'Call with the credential'), wrong('credentials', 'Call without it')],
    pitfalls: [
      {
        mistake: 'Calling a protected API without attaching the credential',
        symptom: 'Authorization failed - please check your credentials (Missing or invalid X-Api-Key)',
        why: 'The node sent no auth header, so the API answered 401.',
        fix: 'Set Authentication on the node and pick the credential.',
        avoid: 'Never paste keys into headers or URLs; always use a credential.',
        reproduce: 'mistake',
      },
      {
        mistake: 'Losing or changing N8N_ENCRYPTION_KEY',
        symptom: 'Credentials could not be decrypted. The likely reason is that a different "encryptionKey" was used to encrypt the data.',
        why: 'Credentials are encrypted with the key. A new key cannot read the old data.',
        fix: 'Restore the original key from your backup or the old ~/.n8n/config file.',
        avoid: 'Set N8N_ENCRYPTION_KEY explicitly, store it with your backups and give every worker the same value.',
      },
    ],
    visual: 'credentials',
  },
  {
    id: 'data-tables',
    category: C,
    title: 'Data tables',
    tagline: 'Built-in tables that keep data between executions',
    description: [
      'Data tables are small tables stored inside n8n. Workflows read and write them with the Data Table node; scripts use the Public API. They are good for state between runs (what was already processed, small lookups, counters) without an external database.',
      'The demo inserts one row per signup with the Data Table node, reads back the "pro" rows inside the same workflow, then upserts one row over the API: the row for user1 is updated, not duplicated.',
    ],
    keyApis: ['Data Table node (insert, get, upsert)', 'POST /data-tables/{id}/rows', 'POST /data-tables/{id}/rows/upsert', 'GET /data-tables/{id}/rows?filter='],
    useCases: ['Remember processed ids', 'Small lookup lists', 'Simple counters and queues'],
    snippet: {
      lang: 'bash', name: 'Public API',
      code: `POST /api/v1/data-tables  {"name":"lab_signups","columns":[{"name":"email","type":"string"},…]}
POST /api/v1/data-tables/{id}/rows/upsert
  {"filter":{"type":"and","filters":[{"columnName":"email","condition":"eq","value":"user1@example.com"}]},
   "data":{"plan":"pro","seats":10}}
GET  /api/v1/data-tables/{id}/rows?filter={"type":"and","filters":[{"columnName":"plan","condition":"eq","value":"pro"}]}`,
    },
    inputs: [{ name: 'signups', label: 'Signups (1–10)', type: 'number', min: 1, max: 10, default: 5 }],
    flow: webhookFlow('data-tables', 'lab-datatable', {
      extra: [['worker', 'db', 'insert rows, select plan = pro']],
    }).concat([['api', 'main', 'POST /data-tables/{id}/rows/upsert'], ['api', 'ui', 'rows after the upsert']]),
    actions: [run('data-tables', 'Insert and upsert', (i) => ({ signups: i.signups }))],
    pitfalls: [
      {
        mistake: 'Using data tables as a production database',
        symptom: 'Slow workflows and a large n8n database as tables grow',
        why: 'Data tables share n8n\'s own database and have a size limit (N8N_DATA_TABLES_MAX_SIZE_BYTES).',
        fix: 'Move large or busy data to Postgres, MySQL or another real database and use its node.',
        avoid: 'Keep data tables for small state and lookups.',
      },
      {
        mistake: 'Inserting where you meant to upsert',
        symptom: 'The same email appears in many rows',
        why: 'Insert always adds a row; only upsert matches existing rows by your filter.',
        fix: 'Use the upsert operation with a filter on the key column, then delete the duplicates.',
        avoid: 'Decide on a key column for every table and upsert by it.',
      },
    ],
    visual: 'data-tables',
  },
];
