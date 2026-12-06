// The overview page: what n8n is, how to start a project with it (typed out in an animated
// terminal), and an honest pros / cons / when-to-use comparison. antiPatterns and troubleshooting
// also feed the #pitfalls page, next to every demo's own pitfalls.

/** A small sample run, drawn by the overview's canvas walkthrough (same shape the backend returns). */
export const SAMPLE_EXECUTION = {
  id: 'sample',
  status: 'success',
  mode: 'webhook',
  durationMs: 64,
  lastNode: 'Post to Slack',
  nodes: [
    { name: 'New order', type: 'webhook', position: [0, 80] },
    { name: 'Split Out', type: 'splitOut', position: [220, 80] },
    { name: 'Over 100?', type: 'if', position: [440, 80] },
    { name: 'Ask a manager', type: 'set', position: [680, 0] },
    { name: 'Auto-approve', type: 'set', position: [680, 160] },
    { name: 'Aggregate', type: 'aggregate', position: [900, 160] },
    { name: 'Post to Slack', type: 'httpRequest', position: [1120, 160] },
  ],
  edges: [
    { from: 'New order', to: 'Split Out', out: 0, type: 'main' },
    { from: 'Split Out', to: 'Over 100?', out: 0, type: 'main' },
    { from: 'Over 100?', to: 'Ask a manager', out: 0, type: 'main' },
    { from: 'Over 100?', to: 'Auto-approve', out: 1, type: 'main' },
    { from: 'Auto-approve', to: 'Aggregate', out: 0, type: 'main' },
    { from: 'Aggregate', to: 'Post to Slack', out: 0, type: 'main' },
  ],
  runs: [
    { node: 'New order', itemsOut: [1], items: [[{ orders: '[4 orders]' }]], timeMs: 0 },
    { node: 'Split Out', itemsOut: [4], items: [[{ id: 'o1', amount: 40 }, { id: 'o2', amount: 180 }, { id: 'o3', amount: 25 }, { id: 'o4', amount: 60 }]], timeMs: 1 },
    { node: 'Over 100?', itemsOut: [1, 3], items: [[{ id: 'o2', amount: 180 }], [{ id: 'o1', amount: 40 }, { id: 'o3', amount: 25 }, { id: 'o4', amount: 60 }]], timeMs: 2 },
    { node: 'Ask a manager', itemsOut: [1], items: [[{ id: 'o2', route: 'manager' }]], timeMs: 1 },
    { node: 'Auto-approve', itemsOut: [3], items: [[{ id: 'o1', route: 'auto' }, { id: 'o3', route: 'auto' }, { id: 'o4', route: 'auto' }]], timeMs: 1 },
    { node: 'Aggregate', itemsOut: [1], items: [[{ ids: ['o1', 'o3', 'o4'] }]], timeMs: 1 },
    { node: 'Post to Slack', itemsOut: [1], items: [[{ ok: true }]], timeMs: 52 },
  ],
};

export const OVERVIEW = {
  title: 'n8n in one page',
  intro: 'n8n is a workflow automation tool you can host yourself. You draw a workflow as nodes on a canvas: a trigger (a webhook, a schedule, a chat message, an app event) starts it, and each node does one step, such as calling an API, transforming data, branching or asking an AI model. Data travels between nodes as a list of items, and every run is saved as an execution you can inspect and retry. Code nodes and HTTP Request fill the gaps where no ready-made node exists. Below is a run of the kind this lab draws on every page, then how to start, and when n8n is and is not the right tool.',
  facts: [
    ['Version in this lab', '3.4.4 (stable)'],
    ['Licence', 'Sustainable Use (fair-code)'],
    ['Written in', 'TypeScript / Node.js'],
    ['Built-in nodes', '400+ integrations'],
  ],
  steps: [
    {
      title: 'Try it in one container',
      text: 'One container with SQLite and the editor on port 5678. Good for learning; the volume keeps your workflows and the encryption key.',
      commands: [
        'docker volume create n8n_data',
        'docker run -it --rm -p 5678:5678 -e GENERIC_TIMEZONE=Europe/Lisbon -v n8n_data:/home/node/.n8n n8nio/n8n:3.4.4',
      ],
    },
    {
      title: 'Run it properly: Postgres, queue mode, task runners',
      text: 'For production use Postgres, set the encryption key and public URL yourself, and run workers and task runners next to the main instance. This is the shape of this lab\'s own stack.',
      file: {
        name: 'docker-compose.yml', lang: 'yaml',
        code: `x-n8n: &n8n
  image: n8nio/n8n:3.4.4
  environment:
    DB_TYPE: postgresdb
    DB_POSTGRESDB_HOST: postgres
    DB_POSTGRESDB_PASSWORD: \${DB_PASSWORD:?}
    N8N_ENCRYPTION_KEY: \${N8N_ENCRYPTION_KEY:?}   # same on every instance, keep a backup
    EXECUTIONS_MODE: queue
    QUEUE_BULL_REDIS_HOST: redis
    N8N_RUNNERS_MODE: external
    N8N_RUNNERS_AUTH_TOKEN: \${N8N_RUNNERS_AUTH_TOKEN:?}
    WEBHOOK_URL: https://n8n.example.com/
    GENERIC_TIMEZONE: Europe/Lisbon
services:
  postgres: { image: postgres:17-alpine }
  redis:    { image: redis:8-alpine }
  n8n:      { <<: *n8n, ports: ["127.0.0.1:5678:5678"] }
  worker:   { <<: *n8n, command: ["worker", "--concurrency=5"] }
  runners:
    image: n8nio/runners:3.4.4
    environment:
      N8N_RUNNERS_TASK_BROKER_URI: http://worker:5679
      N8N_RUNNERS_AUTH_TOKEN: \${N8N_RUNNERS_AUTH_TOKEN:?}`,
      },
    },
    {
      title: 'Build your first workflow',
      text: 'Open http://localhost:5678, create the owner account, add a Webhook trigger and an Edit Fields node, click "Execute workflow" and call the test URL. When it works, Publish it and switch callers to the production URL.',
      commands: [
        "curl -X POST http://localhost:5678/webhook-test/hello -H 'Content-Type: application/json' -d '{\"name\":\"Ada\"}'",
        "curl -X POST http://localhost:5678/webhook/hello -H 'Content-Type: application/json' -d '{\"name\":\"Ada\"}'",
      ],
    },
    {
      title: 'Automate n8n itself',
      text: 'Create an API key under Settings → n8n API (pick only the scopes you need) and drive n8n from scripts or CI.',
      commands: ['curl -H "X-N8N-API-KEY: $N8N_API_KEY" http://localhost:5678/api/v1/workflows?limit=5'],
    },
  ],
  pros: [
    'Self-hosted: your data and credentials stay on your servers.',
    'Visual canvas that shows the data of every run, node by node, so debugging is concrete.',
    'Hundreds of integrations, plus HTTP Request, Code (JavaScript and Python) and community nodes for the rest.',
    'Scales out with queue mode: add workers behind one Redis queue.',
    'Good AI building blocks: agents, tools, memory, vector stores, and an MCP server and client.',
    'Workflows are JSON, so they can be exported, reviewed and versioned.',
  ],
  cons: [
    'Fair-code licence, not open source: you may not resell n8n as a hosted service.',
    'Teams features (projects and roles, Git source control, variables, SSO, log streaming) need a paid licence.',
    'Large workflows get hard to review; diffs of workflow JSON are noisy.',
    'Item-by-item processing in one Node.js process is slow for big data volumes.',
    'Upgrades across major versions (1 → 2 → 3) have breaking changes you must read first.',
  ],
  whenToUse: [
    'Connecting SaaS tools and internal APIs: syncs, notifications, approvals.',
    'Glue logic that changes often and that non-developers should be able to read.',
    'AI agents that need real tools and your company data, hosted by you.',
    'Webhook backends and small internal APIs.',
  ],
  whenNotToUse: [
    'Heavy data processing or ETL over millions of rows: use a data pipeline (dbt, Spark, Airflow).',
    'Core product logic with strict latency, tests and code review: write a service.',
    'Long-running stateful processes with strong guarantees: use a durable workflow engine such as Temporal.',
    'Reselling automation as your own hosted product: the licence does not allow it.',
  ],
  alternatives: [
    ['Zapier / Make', 'Hosted only, simpler, priced per task; no self-hosting or code-level control.'],
    ['Node-RED', 'Flow-based and open source, strong for IoT and MQTT; fewer SaaS integrations and AI nodes.'],
    ['Apache Airflow', 'Python DAGs for scheduled data pipelines; code first, not event or webhook driven.'],
    ['Temporal', 'Durable workflows as code with strong guarantees; no visual editor or ready integrations.'],
    ['Activepieces / Windmill', 'Open-source automation and script runners with a similar audience.'],
  ],
  antiPatterns: [
    {
      dont: 'Use n8n as your data warehouse loader for millions of rows',
      why: 'Every item is a JSON object in memory; big batches make executions slow, heavy on the database and prone to out-of-memory crashes.',
      instead: 'Move bulk data with database tools or a pipeline, and let n8n trigger and monitor it.',
    },
    {
      dont: 'Put core business logic only in workflows',
      why: 'Workflows have no unit tests, code review is hard, and one edit in the editor changes production behaviour.',
      instead: 'Keep core logic in a tested service with an API, and call it from n8n.',
    },
    {
      dont: 'Run a public instance on SQLite with default settings',
      why: 'No encryption key backup, no queue, a single file database and webhooks without auth: data loss and abuse waiting to happen.',
      instead: 'Postgres, an explicit N8N_ENCRYPTION_KEY, HTTPS, authenticated webhooks and regular backups.',
    },
    {
      dont: 'Paste API keys into HTTP headers, URLs or Code nodes',
      why: 'The secret is stored in plain workflow JSON, ends up in exports, executions and screenshots.',
      instead: 'Store it in a credential and select it on the node.',
    },
    {
      dont: 'Build one giant workflow that does everything',
      why: 'It becomes impossible to read, retry or change safely; one failing node stops unrelated work.',
      instead: 'Split by job into sub-workflows and small workflows linked by webhooks or queues.',
    },
    {
      dont: 'Poll an API every few seconds when it can call you',
      why: 'Thousands of empty executions fill the database and use your rate limit.',
      instead: 'Use the app\'s trigger node or a webhook; poll only when there is no other way.',
    },
    {
      dont: 'Edit production workflows directly in the editor',
      why: 'Since 2.0 drafts help, but a publish still goes live at once with no review.',
      instead: 'Build on a dev instance, export the JSON, review it, and publish via API or source control.',
    },
  ],
  troubleshooting: [
    {
      mistake: 'Starting n8n with a different encryption key than before',
      symptom: 'Mismatching encryption keys. The encryption key in the settings file /home/node/.n8n/config does not match the N8N_ENCRYPTION_KEY env var.',
      why: 'n8n saved a generated key on first start; you now set another one (or lost the volume).',
      fix: 'Set N8N_ENCRYPTION_KEY to the key in the old config file, or restore the volume.',
      avoid: 'Set N8N_ENCRYPTION_KEY explicitly from day one and back it up with the database.',
    },
    {
      mistake: 'Webhook URLs show localhost or the wrong port behind a proxy',
      symptom: 'The editor shows http://localhost:5678/webhook/… and third-party callbacks fail',
      why: 'n8n builds public URLs from WEBHOOK_URL; without it, it uses its own host and port.',
      fix: 'Set WEBHOOK_URL=https://n8n.example.com/ (and N8N_PROXY_HOPS=1 behind one proxy).',
      avoid: 'Set WEBHOOK_URL whenever n8n is behind a reverse proxy or tunnel.',
    },
    {
      mistake: 'Opening the editor over plain http on a server',
      symptom: 'Your n8n server is configured to use a secure cookie, however you are either visiting this via an insecure URL, or using Safari.',
      why: 'n8n sets secure cookies by default, which browsers only send over HTTPS.',
      fix: 'Put n8n behind HTTPS. Only for a private test box: N8N_SECURE_COOKIE=false.',
      avoid: 'Serve n8n over HTTPS from the start.',
    },
    {
      mistake: 'Queue mode or workers with SQLite',
      symptom: 'Workers fail at startup or never see executions saved by main',
      why: 'Queue mode needs one shared database; SQLite is a file inside one container.',
      fix: 'Migrate to Postgres (export and import workflows and credentials), then enable queue mode.',
      avoid: 'Use Postgres for anything beyond a laptop.',
    },
    {
      mistake: 'Upgrading across a major version without reading the notes',
      symptom: 'Workflows stop running after the upgrade, or Code nodes and community nodes fail',
      why: '2.0 made publishing explicit, moved Code to task runners and blocked $env by default; 3.0 removed installing npm packages from the UI and changed more defaults.',
      fix: 'Roll back to the backup, read the breaking-changes page for every major version you cross, fix what it lists, then upgrade.',
      avoid: 'Back up the database and encryption key, pin image tags (never :latest) and upgrade one major version at a time.',
    },
    {
      mistake: 'Code nodes hang or fail after moving to 2.x or later',
      symptom: 'Task request timed out, or the Python Code node is unavailable',
      why: 'Code now runs in task runners; external mode needs the n8nio/runners sidecar with the same auth token and version.',
      fix: 'Add the runners container next to n8n (and every worker), with N8N_RUNNERS_AUTH_TOKEN and N8N_RUNNERS_TASK_BROKER_URI.',
      avoid: 'Keep n8n and runners images on the same tag.',
    },
    {
      mistake: 'Schedules run at the wrong time',
      symptom: 'A 07:00 job runs at 02:00 or 12:00 local time',
      why: 'GENERIC_TIMEZONE defaults to America/New_York; the container clock is UTC.',
      fix: 'Set GENERIC_TIMEZONE (and TZ) to your zone, or set the timezone in the workflow settings.',
      avoid: 'Set the timezone in the compose file when you install.',
    },
    {
      mistake: 'Executions fill the disk',
      symptom: 'The database grows by gigabytes and the executions list gets slow',
      why: 'Every run with its item data is saved; busy webhooks and schedules add up.',
      fix: 'Set EXECUTIONS_DATA_PRUNE=true with EXECUTIONS_DATA_MAX_AGE and EXECUTIONS_DATA_PRUNE_MAX_COUNT, and save successful runs only where needed.',
      avoid: 'Decide retention when you install; this lab keeps 24 hours.',
    },
  ],
};
