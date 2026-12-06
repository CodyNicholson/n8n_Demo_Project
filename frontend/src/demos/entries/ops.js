import { webhookFlow, run } from './shared.js';

const C = 'Operations and security';

export const OPS = [
  {
    id: 'queue-mode',
    category: C,
    title: 'Queue mode and workers',
    tagline: 'Main takes requests, Redis queues jobs, workers run them in parallel',
    description: [
      'By default one n8n process does everything. In queue mode (EXECUTIONS_MODE=queue) the main instance receives webhooks, schedules and editor traffic, and puts each execution on a Redis queue. Worker processes (n8n worker) take jobs and run them; add workers to run more at once. All of them share Postgres and the same encryption key.',
      'This lab runs two workers with concurrency 5, each with its own task runner sidecar. The demo fires a burst of jobs at once; each job\'s Code node sleeps 400 ms and reports its runner\'s hostname. The chart shows which runner ran which job and when.',
    ],
    keyApis: ['EXECUTIONS_MODE=queue', 'QUEUE_BULL_REDIS_HOST', 'n8n worker --concurrency=5', 'N8N_ENCRYPTION_KEY (shared)', '/healthz on workers'],
    useCases: ['More executions at once', 'Keep the editor fast during heavy runs', 'Scale workers up and down'],
    snippet: {
      lang: 'yaml', name: 'docker-compose.yml (this lab, shortened)',
      code: `x-n8n-env: &n8n-env
  DB_TYPE: postgresdb
  EXECUTIONS_MODE: queue
  QUEUE_BULL_REDIS_HOST: redis
  N8N_ENCRYPTION_KEY: \${N8N_ENCRYPTION_KEY:?}
  N8N_RUNNERS_MODE: external
services:
  n8n:          { image: n8nio/n8n:3.4.4, environment: *n8n-env }
  n8n-worker-1: { image: n8nio/n8n:3.4.4, command: ["worker", "--concurrency=5"], environment: *n8n-env }
  n8n-runners-1:
    image: n8nio/runners:3.4.4
    environment: { N8N_RUNNERS_TASK_BROKER_URI: "http://n8n-worker-1:5679" }`,
    },
    inputs: [{ name: 'jobs', label: 'Jobs in the burst (2–16)', type: 'number', min: 2, max: 16, default: 10 }],
    flow: [
      ['ui', 'api', 'POST /api/demos/queue-mode'],
      ['api', 'main', 'N × POST /webhook/lab-queue at once'],
      ['main', 'redis', 'N jobs on the queue'],
      ['redis', 'worker', 'worker 1 and worker 2 take jobs'],
      ['worker', 'runner', 'Code node: sleep 400 ms, report hostname'],
      ['worker', 'db', 'save executions'],
      ['main', 'api', 'N responses'],
      ['api', 'main', 'GET /metrics'],
      ['api', 'worker', 'GET /healthz on each worker'],
      ['api', 'ui', 'DemoResult'],
    ],
    actions: [run('queue-mode', 'Fire the burst', (i) => ({ jobs: i.jobs }))],
    pitfalls: [
      {
        mistake: 'Workers with a different encryption key',
        symptom: 'Credentials could not be decrypted. The likely reason is that a different "encryptionKey" was used to encrypt the data.',
        why: 'Every instance decrypts credentials itself. A worker with another key cannot read them.',
        fix: 'Give main and every worker the same N8N_ENCRYPTION_KEY.',
        avoid: 'Define the environment once (a compose anchor or a shared secret) and use it for every n8n container.',
      },
      {
        mistake: 'Queue mode with SQLite or in-memory state',
        symptom: 'Workers cannot see executions, or data saved by one instance is missing on another',
        why: 'Queue mode needs one shared Postgres database; SQLite is a file inside one container.',
        fix: 'Switch to DB_TYPE=postgresdb before turning on queue mode.',
        avoid: 'Start production installs on Postgres.',
      },
      {
        mistake: 'Binary data kept in memory in queue mode',
        symptom: 'Files uploaded by a webhook are missing when the worker runs the next node',
        why: 'N8N_DEFAULT_BINARY_DATA_MODE=default keeps binaries in the memory of one process.',
        fix: 'Use database or S3 binary data mode for queue mode.',
        avoid: 'Set the binary data mode together with EXECUTIONS_MODE=queue.',
      },
    ],
    visual: 'queue-mode',
  },
  {
    id: 'security-sandbox',
    category: C,
    title: 'Code sandbox and node limits',
    tagline: 'What workflow code is not allowed to touch, and the nodes that are off',
    description: [
      'Anyone who can edit workflows can run code, so n8n limits what code can reach. Since 2.0: Code nodes run in task runners, environment variables are blocked ($env), built-in and npm modules need an allow-list, and dangerous nodes (Execute Command, Local File Trigger) are excluded by default. Runner tasks also have a time limit.',
      'The demo runs four small Code nodes: read $env, require fs, reach process, and use an allowed module. Then it tries to publish a workflow that uses Execute Command. Tick "runaway loop" to also run while (true) {} and watch the runner stop it after 10 seconds.',
    ],
    keyApis: ['N8N_BLOCK_ENV_ACCESS_IN_NODE', 'NODE_FUNCTION_ALLOW_BUILTIN', 'NODES_EXCLUDE', 'N8N_RUNNERS_TASK_TIMEOUT'],
    useCases: ['Multi-user instances', 'Hardening a public n8n', 'Audits and compliance'],
    snippet: {
      lang: 'json', name: 'n8n-task-runners.json (this lab)',
      code: `{ "runner-type": "javascript",
  "env-overrides": {
    "NODE_FUNCTION_ALLOW_BUILTIN": "crypto,os",
    "NODE_FUNCTION_ALLOW_EXTERNAL": "" } },
{ "runner-type": "python",
  "env-overrides": {
    "N8N_RUNNERS_STDLIB_ALLOW": "json,math,statistics,datetime,hashlib,socket,re,collections" } }

# n8n: N8N_RUNNERS_TASK_TIMEOUT=10   (NODES_EXCLUDE keeps its 2.0 default)`,
    },
    inputs: [{ name: 'runaway', label: 'Also run an endless loop (+10 s)', type: 'checkbox', default: false }],
    flow: webhookFlow('security-sandbox', 'lab-sandbox-{env|fs|process|allowed}', { runner: true }).concat([
      ['api', 'main', 'publish a workflow with Execute Command → 400'],
    ]),
    actions: [run('security-sandbox', 'Probe the sandbox', (i) => ({ runaway: i.runaway }))],
    pitfalls: [
      {
        mistake: 'Reading environment variables in a Code node',
        symptom: 'access to env vars denied',
        why: 'N8N_BLOCK_ENV_ACCESS_IN_NODE defaults to true since 2.0, so secrets in the environment stay out of workflows.',
        fix: 'Put the value in a credential, or (only on a trusted single-user instance) set N8N_BLOCK_ENV_ACCESS_IN_NODE=false.',
        avoid: 'Treat workflow code as untrusted.',
        reproduce: 'run',
      },
      {
        mistake: 'Expecting Execute Command to be there',
        symptom: 'Unrecognized node type: n8n-nodes-base.executeCommand',
        why: 'Execute Command and Local File Trigger are in the default NODES_EXCLUDE since 2.0.',
        fix: 'If you really need it, set NODES_EXCLUDE without it, and lock down who can edit workflows.',
        avoid: 'Prefer HTTP calls to a small service over running shell commands in n8n.',
        reproduce: 'run',
      },
      {
        mistake: 'An endless loop in a Code node',
        symptom: 'Task execution timed out after 10 seconds',
        why: 'The runner stops tasks that run longer than N8N_RUNNERS_TASK_TIMEOUT (default 300 s; 10 s in this lab).',
        fix: 'Fix the loop condition; process big lists in batches.',
        avoid: 'Keep the task timeout short enough that one bad workflow cannot hold a runner for long.',
      },
    ],
    visual: 'security-sandbox',
  },
  {
    id: 'security-audit',
    category: C,
    title: 'Security audit',
    tagline: 'Ask n8n which workflows, nodes and settings carry risk',
    description: [
      'n8n can audit itself: POST /api/v1/audit (or n8n audit on the CLI) returns risk reports for credentials, database queries, file system access, risky nodes and instance settings, each with the workflows and nodes involved and a recommendation.',
      'On this lab it flags the Code and HTTP Request nodes the other demos use, and the webhooks that have no authentication. The "days" setting decides when an unused credential counts as abandoned.',
    ],
    keyApis: ['POST /api/v1/audit', 'n8n audit', 'categories: credentials, database, nodes, filesystem, instance', 'daysAbandonedWorkflow'],
    useCases: ['Regular security reviews', 'Find unauthenticated webhooks', 'Find unused credentials'],
    snippet: {
      lang: 'bash', name: 'Public API',
      code: `POST /api/v1/audit
{ "additionalOptions": { "daysAbandonedWorkflow": 90,
    "categories": ["credentials", "database", "nodes", "filesystem", "instance"] } }`,
    },
    inputs: [{ name: 'days', label: 'Abandoned after (days)', type: 'number', min: 1, max: 365, default: 90 }],
    flow: apiFlow('security-audit', ['POST /api/v1/audit']),
    actions: [run('security-audit', 'Run the audit', (i) => ({ days: i.days }))],
    pitfalls: [
      {
        mistake: 'Public webhooks without authentication',
        symptom: 'Audit: "Unprotected webhooks in instance"',
        why: 'Anyone who finds the URL can start the workflow.',
        fix: 'Set Header or Basic auth on the Webhook node, or check a signature in the first node.',
        avoid: 'Authenticate every webhook that is reachable from the internet.',
      },
      {
        mistake: 'Running the audit once and never again',
        symptom: 'New risky nodes and unused credentials pile up unnoticed',
        why: 'Workflows change every week.',
        fix: 'Schedule the audit in a workflow and post the summary to your team.',
        avoid: 'Make the audit part of your regular maintenance.',
      },
    ],
    visual: 'security-audit',
  },
  {
    id: 'health-metrics',
    category: C,
    title: 'Health checks and metrics',
    tagline: 'Readiness for your load balancer, Prometheus metrics for your dashboards',
    description: [
      '/healthz answers when the process is up; /healthz/readiness answers when it can reach the database (and Redis in queue mode). Workers serve /healthz on QUEUE_HEALTH_CHECK_PORT. Use these in Docker or Kubernetes health checks.',
      'With N8N_METRICS=true, /metrics serves Prometheus metrics: version, active workflows, event loop lag, memory, and with N8N_METRICS_INCLUDE_QUEUE_METRICS the queue\'s waiting, active, completed and failed jobs.',
    ],
    keyApis: ['/healthz', '/healthz/readiness', '/metrics', 'N8N_METRICS', 'N8N_METRICS_INCLUDE_QUEUE_METRICS', 'QUEUE_HEALTH_CHECK_ACTIVE'],
    useCases: ['Container health checks', 'Grafana dashboards', 'Alert on a growing queue'],
    snippet: {
      lang: 'bash', name: 'what the lab calls',
      code: `curl http://n8n:5678/healthz                # {"status":"ok"}
curl http://n8n:5678/healthz/readiness      # 200 when DB (and Redis) are reachable
curl http://n8n-worker-1:5678/healthz       # worker, QUEUE_HEALTH_CHECK_ACTIVE=true
curl http://n8n:5678/metrics | grep n8n_scaling_mode_queue_jobs`,
    },
    inputs: [],
    flow: [
      ['ui', 'api', 'POST /api/demos/health-metrics'],
      ['api', 'main', 'GET /healthz, /healthz/readiness'],
      ['api', 'worker', 'GET /healthz on worker 1 and 2'],
      ['api', 'main', 'GET /metrics'],
      ['api', 'ui', 'DemoResult'],
    ],
    actions: [run('health-metrics', 'Check health')],
    pitfalls: [
      {
        mistake: 'Using /healthz as a readiness check',
        symptom: 'Traffic reaches n8n while it cannot reach its database, and requests fail',
        why: '/healthz only says the process is running.',
        fix: 'Point readiness probes at /healthz/readiness.',
        avoid: 'Liveness: /healthz. Readiness: /healthz/readiness.',
      },
      {
        mistake: 'Exposing /metrics to the internet',
        symptom: 'Anyone can read instance details such as version and workflow counts',
        why: '/metrics has no authentication.',
        fix: 'Block /metrics at the proxy and scrape it from inside the network.',
        avoid: 'Publish only /webhook/, /form/ and the editor paths you need.',
      },
    ],
    visual: 'health-metrics',
  },
];

function apiFlow(id, calls) {
  return [
    ['ui', 'api', `POST /api/demos/${id}`],
    ...calls.map((c) => ['api', 'main', c]),
    ['main', 'db', 'read workflows, credentials, settings'],
    ['api', 'ui', 'DemoResult'],
  ];
}
