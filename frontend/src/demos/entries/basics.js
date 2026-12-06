import { webhookFlow, apiFlow, run, wrong } from './shared.js';

const C = 'Workflow basics';

export const BASICS = [
  {
    id: 'webhook-respond',
    category: C,
    title: 'Webhooks and responses',
    tagline: 'Call a workflow over HTTP and decide exactly what it answers',
    description: [
      'A Webhook node gives a workflow its own URL. Every request becomes one item (headers, query, body) that flows into the next node. n8n gives each Webhook two URLs: /webhook-test/… works only while someone is listening in the editor, /webhook/… works once the workflow is published.',
      'This workflow sets "Respond: Using Respond to Webhook node", so the reply is built at the end: Edit Fields makes a greeting from the posted name, and Respond to Webhook returns it as JSON with the status code you pick and a custom header.',
      'Watch the canvas replay the run, then check the response card: status, body and headers came back from n8n, and the execution id in the header is the run you see drawn.',
    ],
    keyApis: ['Webhook node', 'Respond to Webhook', 'responseMode: responseNode', '/webhook/<path>', '/webhook-test/<path>'],
    useCases: ['Form and app backends', 'Callbacks from Stripe or GitHub', 'Small JSON APIs'],
    snippet: {
      lang: 'json', name: 'workflow (nodes, shortened)',
      code: `{ "type": "n8n-nodes-base.webhook",
  "parameters": { "path": "lab-hello", "httpMethod": "POST", "responseMode": "responseNode" } }
{ "type": "n8n-nodes-base.set", "name": "Build greeting",
  "parameters": { "greeting": "=Hello, {{ $json.body.name }}!" } }
{ "type": "n8n-nodes-base.respondToWebhook",
  "parameters": { "respondWith": "json",
    "responseBody": "={{ { greeting: $json.greeting, nameLength: $json.nameLength } }}",
    "options": { "responseCode": "={{ $('Webhook').item.json.body.status }}",
      "responseHeaders": { "entries": [{ "name": "x-lab", "value": "n8n-visual-lab" }] } } } }

curl -X POST https://n8n.example.com/webhook/lab-hello \\
  -H 'Content-Type: application/json' -d '{"name":"Ada","status":201}'`,
    },
    inputs: [
      { name: 'name', label: 'Name to post', type: 'text', default: 'Ada' },
      { name: 'status', label: 'Status code to answer', type: 'select', options: [200, 201, 202], default: 201 },
    ],
    flow: webhookFlow('webhook-respond', 'lab-hello'),
    actions: [
      run('webhook-respond', 'Call the webhook', (i) => ({ name: i.name, status: i.status })),
      wrong('webhook-respond', 'Call the wrong URLs', (i) => ({ name: i.name, status: i.status })),
    ],
    pitfalls: [
      {
        mistake: 'Calling the /webhook-test/ URL from an app',
        symptom: 'The requested webhook "lab-hello" is not registered.',
        why: 'The test URL only listens for one call after you click "Execute workflow" in the editor. Nothing listens otherwise.',
        fix: 'Publish the workflow and call /webhook/<path> instead.',
        avoid: 'Use the test URL only while building. Put the production URL in apps and third-party callbacks.',
        reproduce: 'mistake',
      },
      {
        mistake: 'Calling with a method the Webhook does not accept',
        symptom: 'This webhook is not registered for GET requests. Did you mean to make a POST request?',
        why: 'Each Webhook node listens for one HTTP method (or several, if you enable "Allow multiple HTTP methods").',
        fix: 'Send the method the node expects, or allow more methods on the node.',
        avoid: 'Write the method next to the URL wherever you document the webhook.',
        reproduce: 'mistake',
      },
      {
        mistake: 'Choosing "Using Respond to Webhook node" but never reaching that node',
        symptom: 'The caller never gets the body you built: the request hangs or ends without it',
        why: 'With responseMode responseNode, n8n waits for a Respond to Webhook node to answer. A branch that ends without one leaves the request open.',
        fix: 'Put a Respond to Webhook node at the end of every branch, including error branches.',
        avoid: 'Use "When last node finishes" unless you need a custom status or headers.',
      },
    ],
    visual: 'webhook-respond',
  },
  {
    id: 'items',
    category: C,
    title: 'Items: how data moves',
    tagline: 'Every node takes a list of items in and hands a list of items on',
    description: [
      'n8n data is a list of items. Each item is a JSON object (plus optional binary data). A node runs its logic for every item it receives, then passes its output items to the next node.',
      'Here the Webhook emits one item holding an array of orders. Split Out turns that one item into one item per order, Edit Fields prices each order (one node run, many items), and Aggregate folds them back into one item for the summary.',
      'Watch the numbers on the wires: 1 → N → N → 1 → 1. Click a node on the canvas to see its items, the same table n8n shows in its output panel.',
    ],
    keyApis: ['Split Out', 'Aggregate', 'Edit Fields (Set)', '$json', '$itemIndex', 'pairedItem'],
    useCases: ['Process each row of a CSV or API list', 'Fan out, then build one report'],
    snippet: {
      lang: 'json', name: 'one item, as n8n stores it',
      code: `[
  { "json": { "sku": "mug", "qty": 2, "lineTotal": 22, "itemIndex": 1 },
    "pairedItem": { "item": 1 } }
]

// Edit Fields: one run, an expression per item
"lineTotal": "={{ $json.qty * $json.price }}"
// Order summary after Aggregate (one item holding every order)
"grandTotal": "={{ $json.orders.map(o => o.lineTotal).sum() }}"`,
    },
    inputs: [{ name: 'count', label: 'Orders in the request (1–20)', type: 'number', min: 1, max: 20, default: 5 }],
    flow: webhookFlow('items', 'lab-items'),
    actions: [run('items', 'Send the orders', (i) => ({ count: i.count }))],
    pitfalls: [
      {
        mistake: 'Expecting a node to run once when it gets many items',
        symptom: 'Five Slack messages, five emails or five API calls instead of one',
        why: 'Action nodes run once per input item. After Split Out, everything downstream works per order.',
        fix: 'Fold the items first with Aggregate or Summarize, or turn on the node setting "Execute Once".',
        avoid: 'Read the item count on every wire before an action node. The "Common mistakes" category reproduces this.',
      },
      {
        mistake: 'Reading an array inside one item as if it were many items',
        symptom: 'An expression returns [object Object] or the node runs only once with the whole array',
        why: 'An array in a field is still one item. Nodes iterate over items, not over arrays inside items.',
        fix: 'Use Split Out on the array field first.',
        avoid: 'Look at the item count in the output panel, not just the JSON shape.',
      },
    ],
    visual: 'items',
  },
  {
    id: 'expressions',
    category: C,
    title: 'Expressions',
    tagline: 'JavaScript in {{ }} with n8n helpers, Luxon and JMESPath built in',
    description: [
      'Any node parameter can be an expression: text that starts with = and holds {{ }} blocks. Inside, $json is the current item, $("Node name") reaches any earlier node, and $execution, $workflow and $now describe the run.',
      'n8n adds helper methods to strings, arrays and numbers (.toSnakeCase(), .isEmail(), .sum()), ships Luxon as DateTime for dates, and $jmespath for queries. This demo evaluates ten expressions against one posted user and shows each result.',
      '"Do it wrong" runs an expression that names a node that is not in the workflow. Renaming a node is the usual way this happens.',
    ],
    keyApis: ['$json', '$("Node").item', '$itemIndex', '$execution', 'DateTime (Luxon)', '$jmespath()', '$if()'],
    useCases: ['Map fields between apps', 'Format dates and text', 'Small calculations without a Code node'],
    snippet: {
      lang: 'js', name: 'the expressions this demo evaluates',
      code: `{{ $json.body.user.name.toSnakeCase() }}
{{ $json.body.user.email.isEmail() }}
{{ $json.body.orders.map(o => o.qty * o.price).sum() }}
{{ $jmespath($json.body.orders, '[?qty > \`1\`].sku') }}
{{ DateTime.fromISO($json.body.user.signup).plus({ days: 30 }).toFormat('yyyy-LL-dd') }}
{{ $if($json.body.user.vip, 'gold', 'standard') }}
{{ $("Webhook").item.json.headers["content-type"] }}
{{ $itemIndex }} of {{ $input.all().length }}`,
    },
    inputs: [
      { name: 'name', label: 'User name', type: 'text', default: 'Grace Hopper' },
      { name: 'vip', label: 'VIP', type: 'checkbox', default: true },
    ],
    flow: webhookFlow('expressions', 'lab-expressions'),
    actions: [
      run('expressions', 'Evaluate', (i) => ({ name: i.name, vip: i.vip })),
      wrong('expressions', 'Reference a missing node', (i) => ({ name: i.name, vip: i.vip })),
    ],
    pitfalls: [
      {
        mistake: 'Referencing a node by a name that no longer exists',
        symptom: "Referenced node doesn't exist",
        why: '$("Name") looks nodes up by their current name. Renaming or deleting a node breaks every expression that used the old name.',
        fix: 'Point the expression at the node\'s new name. Renaming a node in the editor updates expressions that use $("…"), but copied or imported workflows can keep the old name.',
        avoid: 'Name nodes once, early, and search the workflow for $("Old name") after a rename.',
        lang: 'js',
        wrongCode: '{{ $("Price Orders").item.json.total }}',
        rightCode: '{{ $("Price each order").item.json.lineTotal }}',
        reproduce: 'mistake',
      },
      {
        mistake: 'Forgetting the = at the start of a parameter',
        symptom: 'The output contains the literal text {{ $json.name }}',
        why: 'Parameters without a leading = are fixed text; n8n only evaluates {{ }} in expression mode.',
        fix: 'Switch the field to Expression in the editor, or start the JSON value with =.',
        avoid: 'Check the field shows the green expression preview before running.',
      },
      {
        mistake: 'Using .item where there is no matching item',
        symptom: 'Paired item data for item from node … is unavailable.',
        why: '.item follows pairedItem links back to the earlier node. A Code node that builds new items without pairedItem breaks the chain.',
        fix: 'Set pairedItem in Code nodes, or use .first() / .all() when you do not need the matching item.',
        avoid: 'See the "Paired items" demo in Common mistakes.',
      },
    ],
    visual: 'expressions',
  },
  {
    id: 'publish-versions',
    category: C,
    title: 'Publishing and versions',
    tagline: 'Saving is a draft; publishing is what production runs',
    description: [
      'Since n8n 2.0, "active" became "published". You can save a workflow as often as you like; production triggers (webhooks, schedules) only run the version you published. Every save is kept in workflow history.',
      'This demo walks one workflow through its life over the Public API: saved but never published (production URL 404), published v1, a v2 saved as a draft with publishIfActive=false (production still serves v1), v2 published, then a plain PUT of v3 (which republishes at once), and finally unpublished.',
      'Each step calls the production webhook, so the version you see is the one n8n really served.',
    ],
    keyApis: ['POST /workflows/{id}/publish', 'POST /workflows/{id}/unpublish', 'PUT /workflows/{id}?publishIfActive=false', 'GET /workflows/{id}/history'],
    useCases: ['Edit live workflows safely', 'Roll back to an earlier version', 'Deploy from CI'],
    snippet: {
      lang: 'bash', name: 'Public API (header X-N8N-API-KEY)',
      code: `POST /api/v1/workflows                               # create: saved, not published
POST /api/v1/workflows/{id}/publish                  # production now runs this version
PUT  /api/v1/workflows/{id}?publishIfActive=false    # save a draft, production unchanged
PUT  /api/v1/workflows/{id}                          # default: a published workflow republishes
GET  /api/v1/workflows/{id}/history                  # every saved version
POST /api/v1/workflows/{id}/unpublish                # production webhook removed`,
    },
    inputs: [],
    flow: apiFlow('publish-versions', [
      'POST /api/v1/workflows (saved, unpublished)',
      ['api', 'main', 'GET /webhook/lab-publish → 404'],
      'POST /workflows/{id}/publish (v1)',
      'PUT ?publishIfActive=false (draft v2)',
      'POST /publish (v2), PUT (v3)',
      ['api', 'main', 'GET /webhook/lab-publish after each step'],
      'GET /workflows/{id}/history, POST /unpublish',
    ]),
    actions: [run('publish-versions', 'Walk through the versions')],
    pitfalls: [
      {
        mistake: 'Saving a workflow and expecting production to change',
        symptom: 'Webhook callers still get the old behaviour (or: The requested webhook "GET lab-publish" is not registered.)',
        why: 'Since 2.0, saving keeps a draft. Production runs only the published version, and an unpublished workflow has no production webhook at all.',
        fix: 'Click Publish in the editor, or POST /api/v1/workflows/{id}/publish.',
        avoid: 'Check the Published badge after every change you want live.',
      },
      {
        mistake: 'Updating a published workflow through the API while you only meant to save',
        symptom: 'Half-finished changes go live immediately',
        why: 'PUT /api/v1/workflows/{id} republishes a published workflow unless you pass publishIfActive=false.',
        fix: 'Roll back from workflow history, then save again with ?publishIfActive=false.',
        avoid: 'In CI and scripts always pass publishIfActive explicitly.',
      },
    ],
    visual: 'publish-versions',
  },
];
