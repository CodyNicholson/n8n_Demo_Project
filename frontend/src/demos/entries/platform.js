import { apiFlow, run } from './shared.js';

const C = 'Platform and API';

export const PLATFORM = [
  {
    id: 'public-api',
    category: C,
    title: 'Public API and API keys',
    tagline: 'Scoped keys, cursor pagination and the errors you get without them',
    description: [
      'The Public API (/api/v1) manages workflows, executions, credentials, tags, data tables and users. You authenticate with an API key in the X-N8N-API-KEY header. Keys can be limited to scopes such as workflow:read, so a reporting script cannot change anything.',
      'The lab creates a temporary read-only key, asks /discover what it may do, lists workflows page by page with nextCursor, and tries to create a workflow with it (403) and to list without a key (401). Then it deletes the key.',
    ],
    keyApis: ['X-N8N-API-KEY', 'scopes (workflow:read, workflow:list…)', 'GET /discover', 'limit + cursor / nextCursor'],
    useCases: ['Back up workflows from CI', 'Dashboards over executions', 'Provision credentials by script'],
    snippet: {
      lang: 'bash', name: 'curl',
      code: `curl -H "X-N8N-API-KEY: $N8N_API_KEY" "https://n8n.example.com/api/v1/workflows?limit=10"
# → { "data": [...10 workflows...], "nextCursor": "eyJsaW1pdCI6MTAsIm9mZnNldCI6MTB9" }
curl -H "X-N8N-API-KEY: $N8N_API_KEY" "https://n8n.example.com/api/v1/workflows?limit=10&cursor=eyJ..."
# repeat until nextCursor is null`,
    },
    inputs: [{ name: 'pageSize', label: 'Page size (5–25)', type: 'number', min: 5, max: 25, default: 10 }],
    flow: apiFlow('public-api', [
      'POST /rest/api-keys (scopes: workflow:read, workflow:list)',
      'GET /api/v1/discover',
      'GET /workflows?limit=N, then ?cursor=… until null',
      'POST /workflows with the read-only key → 403',
      'GET /workflows without a key → 401',
      'DELETE /rest/api-keys/{id}',
    ]),
    actions: [run('public-api', 'Use a read-only key', (i) => ({ pageSize: i.pageSize }))],
    pitfalls: [
      {
        mistake: 'Using a key without the scope the call needs',
        symptom: 'POST /api/v1/workflows -> HTTP 403: Forbidden',
        why: 'The key was created with scopes that do not include workflow:create.',
        fix: 'Create a key with the needed scopes, or ask /discover what a key may do.',
        avoid: 'Give each script its own key with the smallest set of scopes.',
        reproduce: 'run',
      },
      {
        mistake: 'Forgetting the header, or sending the key as a Bearer token',
        symptom: 'GET /api/v1/workflows -> HTTP 401: Unauthorized',
        why: 'The Public API reads only the X-N8N-API-KEY header.',
        fix: 'Send X-N8N-API-KEY: <key>.',
        avoid: 'Keep the key in a secret store and set the header in one shared client.',
        reproduce: 'run',
      },
      {
        mistake: 'Reading only the first page',
        symptom: 'Scripts see 100 workflows when there are more',
        why: 'List endpoints return at most limit items (max 250) plus a nextCursor.',
        fix: 'Loop until nextCursor is null.',
        avoid: 'Write one helper that pages for you.',
      },
    ],
    visual: 'public-api',
  },
  {
    id: 'tags-and-licensing',
    category: C,
    title: 'Tags, and what needs a licence',
    tagline: 'Organise workflows with tags; see which features Community Edition locks',
    description: [
      'Tags group workflows and let you filter them in the editor and over the API (GET /workflows?tags=…). The lab creates three tags once, tags three workflows and filters by the tag you choose.',
      'Some features need a paid licence: variables ($vars), projects and roles, source control (Git), external secrets, log streaming, SSO. On the free Community Edition their API endpoints answer 403 with the licence message, which the demo shows.',
    ],
    keyApis: ['POST /tags', 'PUT /workflows/{id}/tags', 'GET /workflows?tags=', 'GET /variables (licensed)', 'GET /projects (licensed)'],
    useCases: ['Group workflows by team or client', 'Find every workflow that touches billing'],
    snippet: {
      lang: 'bash', name: 'Public API',
      code: `POST /api/v1/tags                     {"name":"lab-nightly"}
PUT  /api/v1/workflows/{id}/tags      [{"id":"<tag id>"}]
GET  /api/v1/workflows?tags=lab-nightly
GET  /api/v1/variables   # Community Edition → 403 "Your license does not allow for feat:variables…"`,
    },
    inputs: [{ name: 'tag', label: 'Filter by tag', type: 'select', options: ['lab-nightly', 'lab-billing', 'lab-ai'], default: 'lab-nightly' }],
    flow: apiFlow('tags-and-licensing', [
      'GET /tags, POST /tags (only missing ones)',
      'PUT /workflows/{id}/tags ×3',
      'GET /workflows?tags=…',
      'GET /variables → 403',
      'GET /projects → 403',
    ]),
    actions: [run('tags-and-licensing', 'Tag and filter', (i) => ({ tag: i.tag }))],
    pitfalls: [
      {
        mistake: 'Building on $vars or projects on Community Edition',
        symptom: 'Your license does not allow for feat:variables. To enable feat:variables, please upgrade to a license that supports this feature.',
        why: 'Variables, projects, source control and external secrets are licensed features.',
        fix: 'Use environment-free alternatives: a data table or a credential for shared settings, or get a licence.',
        avoid: 'Check the feature list for your edition before designing around a feature.',
        reproduce: 'run',
      },
      {
        mistake: 'Expecting $env to replace variables',
        symptom: 'access to env vars denied',
        why: 'Since 2.0, N8N_BLOCK_ENV_ACCESS_IN_NODE defaults to true, so expressions and Code nodes cannot read environment variables.',
        fix: 'Store settings in a data table or credential; only allow env access if you trust every workflow author.',
        avoid: 'Keep secrets out of expressions entirely.',
      },
    ],
    visual: 'tags-and-licensing',
  },
  {
    id: 'import-export',
    category: C,
    title: 'Export, import, archive',
    tagline: 'Workflows are JSON: copy them between instances and keep them in git',
    description: [
      'A workflow is one JSON document: nodes, connections and settings. GET /workflows/{id} exports it; POST /workflows imports it as a new workflow with a new id. Credentials travel by reference only, so the target instance needs credentials with the same names.',
      'The lab exports a workflow, tries to publish a copy that keeps the same webhook path (n8n refuses with 409), then imports a copy with a new path, publishes it, calls it, archives it and deletes it.',
      'From the CLI the same thing is n8n export:workflow --all --output=… and n8n import:workflow --input=….',
    ],
    keyApis: ['GET /workflows/{id}', 'POST /workflows', 'POST /workflows/{id}/archive', 'DELETE /workflows/{id}', 'n8n export:workflow / import:workflow'],
    useCases: ['Promote workflows dev → prod', 'Back up to git', 'Share templates'],
    snippet: {
      lang: 'bash', name: 'CLI inside the container',
      code: `docker compose exec n8n n8n export:workflow --all --pretty --output=/backup/workflows.json
docker compose exec n8n n8n import:workflow --input=/backup/workflows.json
docker compose exec n8n n8n export:credentials --all --output=/backup/creds.json   # encrypted`,
    },
    inputs: [],
    flow: apiFlow('import-export', [
      'GET /workflows/{id} (export)',
      'POST /workflows + publish (same path) → 409',
      'POST /workflows (copy, new path) + publish',
      ['api', 'main', 'POST /webhook/lab-import-… (call the copy)'],
      'POST /unpublish, /archive, DELETE',
    ]),
    actions: [run('import-export', 'Export and import')],
    pitfalls: [
      {
        mistake: 'Publishing a copy that keeps the same webhook path',
        symptom: 'There is a conflict with one of the webhooks.',
        why: 'Each method + path can belong to only one published workflow.',
        fix: 'Change the path (and webhookId) in the copy, or unpublish the original.',
        avoid: 'Give imported copies new paths; keep paths unique per instance.',
        reproduce: 'run',
      },
      {
        mistake: 'Importing workflows without their credentials',
        symptom: 'Nodes show "Credentials not found" (or a red credential field) after import',
        why: 'Exports hold credential ids and names, never the secrets.',
        fix: 'Create credentials with the same names in the target instance, then reselect them in the nodes.',
        avoid: 'Script credential creation per environment, separately from workflows.',
      },
    ],
    visual: 'import-export',
  },
];
