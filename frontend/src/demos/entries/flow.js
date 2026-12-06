import { webhookFlow, run, wrong } from './shared.js';

const C = 'Flow logic';

export const FLOW = [
  {
    id: 'if-switch',
    category: C,
    title: 'IF and Switch',
    tagline: 'Send each item down the branch that fits it',
    description: [
      'IF checks a condition per item and puts the item on its true or false output. Switch does the same with as many outputs as you have rules, plus an optional fallback output for items no rule matched.',
      'Here Split Out turns the posted orders into items and feeds two routers at once: IF sends orders over your limit to "Needs approval", and Switch sends each order to the EU, US or "Rest of world" desk.',
      'One output can also feed two nodes: Split Out has two wires, and both routers receive every item. The canvas shows how many items took each wire.',
    ],
    keyApis: ['IF node', 'Switch node (Rules mode)', 'fallbackOutput', 'renameOutput'],
    useCases: ['Approval thresholds', 'Route tickets by team or region', 'Skip items that are already done'],
    snippet: {
      lang: 'json', name: 'Switch rules (v3)',
      code: `"rules": { "values": [
  { "outputKey": "EU", "renameOutput": true,
    "conditions": { "conditions": [{ "leftValue": "={{ $json.region }}",
      "rightValue": "eu", "operator": { "type": "string", "operation": "equals" } }] } },
  { "outputKey": "US", "renameOutput": true, "conditions": { … "us" … } }
] },
"options": { "fallbackOutput": "extra", "renameFallbackOutput": "Rest of world" }

// IF: true output = over the limit
"leftValue": "={{ $json.amount }}", "operation": "gt",
"rightValue": "={{ $('Webhook').item.json.body.limit }}"`,
    },
    inputs: [
      { name: 'count', label: 'Orders (2–12)', type: 'number', min: 2, max: 12, default: 10 },
      { name: 'limit', label: 'Approval limit', type: 'number', min: 0, max: 500, default: 100 },
    ],
    flow: webhookFlow('if-switch', 'lab-routing'),
    actions: [run('if-switch', 'Route the orders', (i) => ({ count: i.count, limit: i.limit }))],
    pitfalls: [
      {
        mistake: 'Items vanish because no Switch rule matched',
        symptom: 'Fewer items come out of Switch than went in, and no error is shown',
        why: 'Without a fallback output, items that match no rule are dropped silently.',
        fix: 'Set Options → Fallback Output to "Extra Output" (or to an existing output).',
        avoid: 'Compare item counts in and out of every Switch while testing.',
      },
      {
        mistake: 'Comparing a number field with a string',
        symptom: "Wrong type: '120' is a string but was expecting a number",
        why: 'IF, Filter and Switch v2+ check types strictly by default; webhook and CSV data often arrives as strings.',
        fix: 'Turn on "Convert types where required" (loose type validation), or convert the value with .toNumber().',
        avoid: 'Set field types in Edit Fields as soon as data enters the workflow.',
      },
    ],
    visual: 'if-switch',
  },
  {
    id: 'merge',
    category: C,
    title: 'Merge',
    tagline: 'Join two streams of items: append, match, enrich, by position or with SQL',
    description: [
      'Merge waits for both of its inputs, then combines them. Append stacks input 1 and input 2. Combine by matching fields works like a join (keep matches, keep everything, or enrich input 1). Combine by position pairs item 0 with item 0. SQL Query lets you write a SELECT over tables named input1 and input2.',
      'This demo sends 4 customers and 4 orders through all five modes at once. Order c9 has no customer, Linus and Ken have no orders: watch which items each mode keeps.',
      '"Do it wrong" runs the SQL query with a column named total, a reserved word in the SQL engine (AlaSQL). The real parse error comes back from n8n.',
    ],
    keyApis: ['Merge v3: append', 'combineByFields (keepMatches, enrichInput1)', 'combineByPosition', 'combineBySql'],
    useCases: ['Join CRM contacts with orders', 'Add lookup data to items', 'Wait for two API calls'],
    snippet: {
      lang: 'sql', name: 'Merge → SQL Query',
      code: `SELECT input1.name, COUNT(input2.id) AS orders, SUM(input2.\`total\`) AS spent
FROM input1 LEFT JOIN input2 ON input1.id = input2.id
GROUP BY input1.name ORDER BY spent DESC`,
    },
    inputs: [],
    flow: webhookFlow('merge', 'lab-merge'),
    actions: [run('merge', 'Merge five ways'), wrong('merge', 'Use a reserved word in SQL')],
    pitfalls: [
      {
        mistake: 'Using a reserved word as a column name in SQL mode',
        symptom: "Issue while executing query (Parse error on line 1: … Expecting 'LITERAL', 'BRALITERAL', 'VALUE', 'STAR', got 'TOTAL')",
        why: 'Merge\'s SQL mode runs AlaSQL, where words like total, value and count are keywords.',
        fix: 'Quote the column with backticks: input2.`total`.',
        avoid: 'Backtick every column name in Merge SQL queries.',
        lang: 'sql',
        wrongCode: 'SUM(input2.total) AS spent',
        rightCode: 'SUM(input2.`total`) AS spent',
        reproduce: 'mistake',
      },
      {
        mistake: 'Feeding Merge from one branch of an IF',
        symptom: 'Merge outputs nothing, or the workflow stops at Merge without an error',
        why: 'Merge needs data on both inputs to combine. If the other branch produced no items, there is nothing to match.',
        fix: 'Use Append (which passes one side through), or turn on "Always Output Data" on the branch that can be empty.',
        avoid: 'Know which side can be empty and choose the mode for it.',
      },
    ],
    visual: 'merge',
  },
  {
    id: 'loop-batches',
    category: C,
    title: 'Loop Over Items',
    tagline: 'Process items in batches, one batch per round',
    description: [
      'Most nodes already handle every item, so you rarely need a loop. Loop Over Items (Split in Batches) is for when you must go slowly: rate-limited APIs, one page at a time, or a node that only reads the first item.',
      'It has two outputs. "loop" emits the next batch; you wire the end of your batch work back into Loop Over Items. When all batches are done, "done" emits every item once.',
      'Pick the row count and batch size, then watch "Process batch" run once per batch. "Do it wrong" leaves out the wire back to Loop Over Items.',
    ],
    keyApis: ['Loop Over Items (splitInBatches v3)', 'batchSize', 'loop / done outputs', '$runIndex'],
    useCases: ['Stay under an API rate limit', 'Send emails 50 at a time', 'Process big lists in chunks'],
    snippet: {
      lang: 'json', name: 'connections',
      code: `"Loop Over Items": { "main": [
  [ { "node": "Done" } ],            // output 0: done, fires once at the end
  [ { "node": "Process batch" } ]    // output 1: loop, fires once per batch
] },
"Process batch": { "main": [[ { "node": "Loop Over Items" } ]] }   // the wire back`,
    },
    inputs: [
      { name: 'rows', label: 'Rows (1–30)', type: 'number', min: 1, max: 30, default: 10 },
      { name: 'batchSize', label: 'Batch size (1–10)', type: 'number', min: 1, max: 10, default: 3 },
    ],
    flow: webhookFlow('loop-batches', 'lab-loop'),
    actions: [
      run('loop-batches', 'Loop in batches', (i) => ({ rows: i.rows, batchSize: i.batchSize })),
      wrong('loop-batches', 'Forget the wire back', (i) => ({ rows: i.rows, batchSize: i.batchSize })),
    ],
    pitfalls: [
      {
        mistake: 'Not wiring the batch work back into Loop Over Items',
        symptom: 'Only the first batch is processed and the "done" branch never runs',
        why: 'Loop Over Items only sends the next batch when items come back into its input.',
        fix: 'Connect the last node of the loop body to Loop Over Items.',
        avoid: 'Every loop has exactly one wire back. Check it before publishing.',
        reproduce: 'mistake',
      },
      {
        mistake: 'Adding a loop where none is needed',
        symptom: 'Slow, hard-to-read workflows that do what one node could do',
        why: 'Nodes already run for every item. A loop only adds rounds.',
        fix: 'Remove the loop and let the node process all items, unless you need batching or a pause.',
        avoid: 'Reach for Loop Over Items only for rate limits, pagination or nodes that read one item.',
      },
    ],
    visual: 'loop-batches',
  },
  {
    id: 'transform',
    category: C,
    title: 'Filter, dedupe, sort, summarize',
    tagline: 'Shape a list of items without writing code',
    description: [
      'n8n has a node for most list operations: Filter keeps items that match, Remove Duplicates drops repeats, Sort orders them, Limit keeps the first N, and Summarize groups and counts like a pivot table.',
      'The demo generates events from 8 users in 4 countries; every fourth event failed. One branch finds the top scores per user, the other counts events and sums scores per country.',
      'The funnel shows how many items survive each step. The numbers come from the execution\'s run data.',
    ],
    keyApis: ['Filter', 'Remove Duplicates', 'Sort', 'Limit', 'Summarize'],
    useCases: ['Daily top-N reports', 'Clean imported lists', 'Group sales by region'],
    snippet: {
      lang: 'json', name: 'Summarize',
      code: `"fieldsToSummarize": { "values": [
  { "aggregation": "count", "field": "user" },
  { "aggregation": "sum",   "field": "score" } ] },
"fieldsToSplitBy": "country"
// → { "country": "PT", "count_user": 4, "sum_score": 188 }`,
    },
    inputs: [
      { name: 'events', label: 'Events (4–40)', type: 'number', min: 4, max: 40, default: 16 },
      { name: 'top', label: 'Top N (1–10)', type: 'number', min: 1, max: 10, default: 3 },
    ],
    flow: webhookFlow('transform', 'lab-transform'),
    actions: [run('transform', 'Transform the events', (i) => ({ events: i.events, top: i.top }))],
    pitfalls: [
      {
        mistake: 'Removing duplicates before sorting when you want the best one',
        symptom: 'The kept item per user is the first one seen, not the highest score',
        why: 'Remove Duplicates keeps the first occurrence in the current order.',
        fix: 'Sort first (by score, descending), then remove duplicates.',
        avoid: 'Decide which duplicate should win and order the items for it.',
      },
      {
        mistake: 'Using a Code node for every list operation',
        symptom: 'Workflows that are hard to read and break when field names change',
        why: 'Built-in nodes show their logic in the editor and validate fields.',
        fix: 'Replace simple filters, sorts and group-bys with the dedicated nodes.',
        avoid: 'Use Code for logic the nodes cannot express.',
      },
    ],
    visual: 'transform',
  },
  {
    id: 'wait',
    category: C,
    title: 'Wait and resume',
    tagline: 'Pause an execution for a time, or until someone calls it back',
    description: [
      'A Wait node parks the execution. In "after time interval" mode n8n wakes it up later; in "on webhook call" mode it waits for an HTTP call to $execution.resumeUrl, which is unique to that execution. While it waits, the execution is saved in the database with status "waiting", so a restart does not lose it.',
      'This demo answers the first request at once with the resume URL (like an approval email would), waits as long as you choose, then posts your decision to the resume URL. The same execution continues with the decision. A second workflow waits 2 seconds on a timer.',
    ],
    keyApis: ['Wait node', '$execution.resumeUrl', 'resume: webhook', 'resume: timeInterval', 'status: waiting'],
    useCases: ['Human approval steps', 'Follow-up emails after N days', 'Wait for a slow job to call back'],
    snippet: {
      lang: 'js', name: 'reply with the resume URL, then wait',
      code: `// Respond to Webhook (before the Wait node)
{{ { resumeUrl: $execution.resumeUrl, executionId: $execution.id } }}

// Wait node: resume on webhook call
{ "resume": "webhook", "httpMethod": "POST" }

// later, from the approver
POST https://n8n.example.com/webhook-waiting/105?signature=…  {"decision":"approved"}`,
    },
    inputs: [
      { name: 'decision', label: 'Decision to send', type: 'select', options: ['approved', 'rejected'], default: 'approved' },
      { name: 'pauseMs', label: 'Wait before deciding (ms)', type: 'number', min: 200, max: 4000, step: 100, default: 1500 },
    ],
    flow: [
      ['ui', 'api', 'POST /api/demos/wait'],
      ['api', 'main', 'POST /webhook/lab-wait'],
      ['main', 'redis', 'enqueue'],
      ['redis', 'worker', 'run until the Wait node'],
      ['worker', 'db', 'save execution, status "waiting"'],
      ['main', 'api', '{ resumeUrl } answered at once'],
      ['api', 'api', 'pause, then decide'],
      ['api', 'main', 'POST /webhook-waiting/{id}?signature=…'],
      ['main', 'redis', 'enqueue the resumed execution'],
      ['redis', 'worker', 'continue after Wait'],
      ['worker', 'db', 'status "success"'],
      ['api', 'ui', 'DemoResult'],
    ],
    actions: [run('wait', 'Request approval', (i) => ({ decision: i.decision, pauseMs: i.pauseMs }))],
    pitfalls: [
      {
        mistake: 'Resume URLs that point at localhost',
        symptom: 'The approver clicks a link like http://localhost:5678/webhook-waiting/… and it does not load',
        why: 'n8n builds resume URLs from WEBHOOK_URL. Without it, n8n uses its own host and port.',
        fix: 'Set WEBHOOK_URL to the public address, e.g. https://n8n.example.com/.',
        avoid: 'Set WEBHOOK_URL in every deployment behind a proxy.',
      },
      {
        mistake: 'Using Wait for very short pauses in tight loops',
        symptom: 'Many executions sitting in "waiting" and extra database writes',
        why: 'Waits over 65 seconds are offloaded to the database; shorter ones keep the execution in memory on the worker.',
        fix: 'For rate limits, use the node\'s batching or retry settings instead of Wait inside a loop.',
        avoid: 'Use Wait for real pauses: approvals, callbacks, follow-ups.',
      },
    ],
    visual: 'wait',
  },
  {
    id: 'sub-workflows',
    category: C,
    title: 'Sub-workflows',
    tagline: 'Call one workflow from another, like a function',
    description: [
      'Execute Workflow runs another workflow and returns its last node\'s output. The child starts with "When Executed by Another Workflow". Shared logic (pricing, lookups, notifications) lives in one place.',
      'Mode "once" sends all items in one child execution; mode "each" starts one child execution per item. Child executions are stored separately, in "integrated" mode, and the parent can wait for them or not.',
      'Since 2.0 a parent can only be published if the sub-workflows it calls are published. "Do it wrong" tries to publish a parent that calls a saved-but-unpublished copy.',
    ],
    keyApis: ['Execute Workflow (mode: once | each)', 'When Executed by Another Workflow', 'waitForSubWorkflow', 'mode: integrated'],
    useCases: ['Reusable pricing or lookup logic', 'Split big workflows into parts', 'Fan out work per customer'],
    snippet: {
      lang: 'json', name: 'Execute Workflow node',
      code: `{ "type": "n8n-nodes-base.executeWorkflow",
  "parameters": {
    "source": "database",
    "workflowId": { "__rl": true, "mode": "id", "value": "cJwnREa0N5FOZlIi" },
    "mode": "once",                       // or "each": one child run per item
    "options": { "waitForSubWorkflow": true } } }`,
    },
    inputs: [
      { name: 'mode', label: 'Mode', type: 'select', options: ['once', 'each'], default: 'once' },
      { name: 'lines', label: 'Order lines (1–6)', type: 'number', min: 1, max: 6, default: 3 },
    ],
    flow: webhookFlow('sub-workflows', 'lab-subworkflow-once', { extra: [['worker', 'worker', 'Execute Workflow runs the child']] }),
    actions: [
      run('sub-workflows', 'Call the sub-workflow', (i) => ({ mode: i.mode, lines: i.lines })),
      wrong('sub-workflows', 'Call an unpublished one', (i) => ({ mode: i.mode, lines: i.lines })),
    ],
    pitfalls: [
      {
        mistake: 'Publishing a parent that calls an unpublished sub-workflow',
        symptom: 'Cannot publish workflow: Node "Execute Workflow" references workflow … which is not published. Please publish all referenced sub-workflows first.',
        why: 'Since 2.0, production runs only published versions, so a parent cannot depend on a draft.',
        fix: 'Publish the sub-workflow first, then the parent.',
        avoid: 'Publish shared sub-workflows before the workflows that call them; deploy them first in CI too.',
        reproduce: 'mistake',
      },
      {
        mistake: 'Using mode "each" for many items',
        symptom: 'Hundreds of child executions, slow runs and a crowded executions list',
        why: '"each" starts one execution per item, each with its own overhead.',
        fix: 'Use "once" and let the child handle all items.',
        avoid: 'Choose "each" only when every item really needs its own isolated run.',
      },
    ],
    visual: 'sub-workflows',
  },
];
