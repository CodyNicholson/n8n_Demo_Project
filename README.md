# n8n Visual Lab

An interactive lab for [n8n](https://n8n.io) 3.4.4, the self-hostable workflow automation tool.
Every button runs a real workflow on a real queue-mode n8n stack: Postgres, Redis, a main
instance, two workers and two task-runner sidecars. The page then redraws that execution the
way the n8n editor shows it and replays it node by node, with items travelling along the
wires. There are 30 features in 8 categories. Each page also covers the mistakes people make
with that feature, with the exact error text n8n prints, and 22 of those mistakes can be
reproduced on demand.

## What each page shows

- **Overview and getting started**: what n8n is, a replayed sample run, versions and
  licence, getting-started steps (single container, then a production compose file, a first
  workflow and an API key), pros and cons, when to use it and when not to, and alternatives.
- **One page per feature**: a plain-language explanation, an animated request-flow diagram
  through the real containers (browser → lab API → n8n main → Redis → worker → task
  runner → Postgres), buttons that run the demo (and "Do it wrong" where safe), the
  replayed execution canvas plus a feature-specific visual, the code, the mistakes and
  fixes, and the commands the backend ran with the checks it verified.
- **Mistakes, errors and fixes** (`#pitfalls`): every anti-pattern, troubleshooting entry and
  per-feature pitfall, searchable by pasting an error message.
- **Run all demos** (`#suite`): calls all 30 endpoints in order and shows which checks passed.

## Quick start

```bash
docker network create tunnel-net        # once; docker-compose.yml expects it
cp .env.example .env && chmod 600 .env  # then fill in every value (see Configuration)
docker compose up -d --build
```

Open http://localhost:3000. The first start takes about a minute: n8n runs its database
migrations, then the backend creates the owner account and an API key.

| Service | Container | Port (host) | What it is |
|---|---|---|---|
| postgres | `n8n-lab-postgres` | none | n8n's database (workflows, executions, credentials) |
| redis | `n8n-lab-redis` | none | Bull job queue for queue mode; also chat memory for the AI demo |
| n8n | `n8n-lab-n8n` | 127.0.0.1:5678 | main instance: editor, Public API, webhooks, MCP |
| n8n-worker-1, n8n-worker-2 | `n8n-lab-worker-1`, `n8n-lab-worker-2` | none | `n8n worker --concurrency=5`, run the executions |
| n8n-runners-1, n8n-runners-2 | `n8n-lab-runners-1`, `n8n-lab-runners-2` | none | `n8nio/runners:3.4.4`, run Code nodes (JS and Python) per worker |
| backend | `n8n-lab-backend` | 127.0.0.1:8000 | Node 22 / Express 5: the demo endpoints and mock services |
| frontend | `rixus-frontend` | 127.0.0.1:3000 | nginx serving the React app and proxying `/api/` |

The editor is reachable on the host at http://127.0.0.1:5678 with the owner account from `.env`.

## Feature coverage

| Area | Demo | Features and APIs |
|---|---|---|
| Workflow basics | Webhooks and responses | Webhook trigger, Respond to Webhook, test vs production URL, method matching |
| | Items: how data moves | items, Split Out, Edit Fields, Aggregate, `pairedItem` |
| | Expressions | `$json`, `$('Node')`, Luxon dates, `$jmespath`, string and array extensions |
| | Publishing and versions | publish / unpublish, `publishIfActive`, workflow history |
| Flow logic | IF and Switch | IF true/false outputs, Switch rules with a fallback output |
| | Merge | append, match by field, enrich, by position, SQL query mode |
| | Loop Over Items | batches, the loop-back connection, done output |
| | Filter, dedupe, sort, summarize | Filter, Remove Duplicates, Sort, Limit, Summarize |
| | Wait and resume | Wait on a resume webhook (`$execution.resumeUrl`), timed waits |
| | Sub-workflows | Execute Workflow and its trigger, once vs once per item |
| Code and integrations | Code node: JavaScript | run once for all items vs each item, external task runner, allowed built-ins |
| | Code node: Python | native Python runner, the standard-library allow-list |
| | HTTP Request | pagination by cursor, retry on fail, Execute Once |
| | Credentials | encrypted header-auth credential, never returned by the API |
| | Data tables | Data Table node, the data tables API, upsert |
| Errors and reliability | Node error handling | Stop Workflow, Continue (error output), Continue (regular output), Stop and Error |
| | Error workflows | Error Trigger, the error workflow setting |
| | Executions and retries | executions API, retry from the failed node, `retryOf` |
| | Schedule Trigger | interval schedules, fires only when published |
| AI | AI Agent with tools and memory | AI Agent, OpenAI Chat Model with a base URL, Calculator and Code tools, Redis Chat Memory |
| | n8n as an MCP server | MCP Server Trigger, JSON-RPC `initialize`, `tools/list`, `tools/call` |
| Platform and API | Public API and API keys | scoped keys, `/discover`, cursor pagination, 401 and 403 |
| | Tags and licensing | tags, filtering by tag, licensed features answering 403 on Community Edition |
| | Export, import, archive | export JSON, import, duplicate webhook path conflict, archive and delete |
| Operations and security | Queue mode and workers | jobs spread over 2 workers, `/healthz` per worker, queue metrics |
| | Code sandbox and node limits | `$env` blocked, `fs` blocked, Execute Command excluded, runaway loop timeout |
| | Security audit | `POST /audit` risk report |
| | Health checks and metrics | `/healthz`, `/healthz/readiness`, Prometheus `/metrics` |
| Common mistakes | Paired items lost in a Code node | `pairedItem` on items a Code node creates |
| | One message per item | fan-out vs Aggregate before an action node |

## Architecture

```
 browser ──► rixus-frontend (nginx :80) ──/api/──► backend (Express :8000)
                                                    │  REST /rest/login, /rest/api-keys
                                                    │  Public API /api/v1 (X-N8N-API-KEY)
                                                    │  webhooks /webhook/…, MCP /mcp/…
                                                    ▼
                                          n8n main (:5678) ──enqueue──► Redis (Bull)
                                                    │                      │
                                                    │               ┌──────┴──────┐
                                                    ▼               ▼             ▼
                                               Postgres ◄──── worker-1       worker-2
                                                               │  ▲            │  ▲
                                                               ▼  │            ▼  │
                                                          runners-1        runners-2
                                                       (JS / Python Code nodes, broker :5679)
 Workflows that call "outside" APIs reach mock services in the backend
 (/api/mock/…: paginated products, a flaky API, Slack-style notify, a scripted chat model).
```

The backend deploys each demo's workflow idempotently: it stores a hash of the workflow
definition in its description and updates and republishes only when the definition changes. It
calls the workflow, then reads the execution back with `includeData=true` and returns a
DemoResult (`commands`, `data`, `checks`, `elapsedMs`).

## How not to use it and common errors

Anti-patterns (each with "why not" and "instead" on the `#pitfalls` page):

- Using n8n as a data warehouse loader for millions of rows
- Putting core business logic only in workflows
- Running a public instance on SQLite with default settings
- Pasting API keys into HTTP headers, URLs or Code nodes instead of credentials
- Building one giant workflow that does everything
- Polling an API every few seconds when it can call you
- Editing production workflows directly in the editor

The most common errors (R = reproduced for real in the lab; the text is what n8n 3.4.4 printed):

| Error | Cause | Fix | Avoid | Source |
|---|---|---|---|---|
| `The requested webhook "lab-hello" is not registered.` (R) | Calling the test URL when the editor is not listening, or the workflow is not published | Publish and use `/webhook/…` | Use the production URL outside the editor | lab run; [webhook node docs](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook/) |
| `This webhook is not registered for GET requests. Did you mean to make a POST request?` (R) | Wrong HTTP method | Match the Webhook node's method | Document the method with the URL | lab run |
| `Referenced node doesn't exist` (R) | Expression points at a renamed or missing node | Fix the node name in `$('…')` | Rename nodes before writing expressions | lab run |
| `Code doesn't return items properly (Please return an array of objects, one for each item you would like to output.)` (R) | Code node returned plain values | Return `{ json: … }` objects | Keep the mode (all items / each item) in mind | lab run |
| `Paired item data for item from node 'Dedupe emails' is unavailable.` (R) | A Code node built new items without `pairedItem` | Set `pairedItem: { item: index }` | Spread the input item or set `pairedItem` | lab run |
| `The service refused the connection - perhaps it is offline` (R) | `localhost` inside a container is the container itself | Use the service name (`http://backend:8000`) | Never use localhost between containers | lab run |
| `Your license does not allow for feat:variables.` (R) | Licensed feature on Community Edition | Use a data table or credential, or get a licence | Check the edition's feature list first | lab run |
| `There is a conflict with one of the webhooks.` (R) | Two published workflows on the same method and path | Change the copy's path or unpublish the original | Keep paths unique per instance | lab run |
| `Task execution timed out after 10 seconds` (R) | Runaway Code node (lab sets `N8N_RUNNERS_TASK_TIMEOUT=10`) | Fix the loop; raise the timeout only on purpose | Bound loops; test with real sizes | lab run; [task runners](https://docs.n8n.io/hosting/configuration/task-runners/) |
| `Unrecognized node type: n8n-nodes-base.executeCommand` (R) | Execute Command is excluded by default since 2.0 | Use a service with an API instead | Do not re-enable shell nodes on shared instances | lab run; [2.0 breaking changes](https://docs.n8n.io/2-0-breaking-changes/) |
| `access to env vars denied` (R) | `N8N_BLOCK_ENV_ACCESS_IN_NODE` defaults to true | Store settings in credentials or data tables | Keep secrets out of expressions | lab run; [2.0 breaking changes](https://docs.n8n.io/2-0-breaking-changes/) |
| `POST /api/v1/workflows → 403 Forbidden`, `→ 401 Unauthorized` (R) | Key lacks the scope, or no `X-N8N-API-KEY` header | Create a key with the scope; send the header | One key per script, smallest scopes | lab run; [API authentication](https://docs.n8n.io/connect/n8n-api/authentication.md) |
| `Mismatching encryption keys` | Workers or a restored instance use another `N8N_ENCRYPTION_KEY` | Use the same key everywhere | Back up the key with the database | described; [queue mode](https://docs.n8n.io/hosting/scaling/queue-mode/) |

All 65 per-feature pitfalls (22 of them reproducible from their page), the 7 anti-patterns and
the 8 general troubleshooting entries are on the `#pitfalls` page. The troubleshooting entries cover WEBHOOK_URL behind a proxy, secure cookies over http, SQLite with queue mode,
major upgrades, runners, the timezone and execution pruning. Sources: the n8n docs pages above,
the [3.0 breaking changes](https://docs.n8n.io/changelog/v30-breaking-changes.md), the
[CLI](https://docs.n8n.io/deploy/host-n8n/configure-n8n/use-the-command-line.md) and the
live instance's `/api/v1/openapi.yml`. Every error marked R was produced by this lab's own runs.

## Configuration

All variables live in `.env` (git-ignored, chmod 600). `.env.example` lists them with empty
values. `pipeline-run.sh` creates `.env` from it and generates every empty secret.

| Variable | Used by | Notes |
|---|---|---|
| `TUNNEL_TOKEN` | pipeline-run.sh | only when not set globally on the server |
| `DB_PASSWORD` | postgres, n8n | required (`${DB_PASSWORD:?}`); the volume keeps the password it was created with |
| `REDIS_PASSWORD` | redis, n8n, workers | required |
| `N8N_ENCRYPTION_KEY` | n8n, workers | required; never change it once credentials exist |
| `N8N_RUNNERS_AUTH_TOKEN` | workers, runners | required; shared secret with the task runners |
| `N8N_OWNER_EMAIL`, `N8N_OWNER_PASSWORD` | backend | the owner the backend creates on first start |

## Tests

| Test | Command | Result on 2026-12-06 |
|---|---|---|
| Backend unit tests | `docker build --target test backend` | 11 passed, 2 skipped (integration needs a stack) |
| Backend integration | the test image with `LAB_BASE_URL=http://127.0.0.1:3900` against the isolated stack | 13/13 passed (every demo's checks and every mistake mode) |
| Frontend (Vitest) | `docker build --target test frontend` | 187/187 passed: catalog completeness, every page renders, every visual renders with a captured real result |
| Isolated smoke test | `test-isolated.sh` (visual-lab skill) | security and design checks passed; `/`, `/api/health` and all 30 demo calls passed through nginx |
| Browser check | `screenshot.sh` at 1440 and 390 px | 22 screenshots, no console errors, no phone overflow |
| In-UI self-test | the "Run all demos" page | the same 30 calls from the browser |

## Local development

- Backend: `backend/src/demos/*.js` (one module per category), `backend/src/n8n/` (client,
  deployer, execution summarizer), `backend/src/mock.js` (mock services). Rebuild with
  `docker compose up -d --build backend`.
- Frontend: `frontend/src/demos/entries/*.js` (catalog entries), `frontend/src/demos/guide.js`
  (overview and pitfalls), `frontend/src/visuals/` (one component per demo; `Canvas.jsx` is the
  execution replay). Design decisions are in `frontend/DESIGN.md`.
- The host needs only Docker: run npm inside `node:22-alpine` containers.

## Deployment

`pipeline-run.sh` (git-ignored) deploys the lab behind the Cloudflare tunnel. It creates
`.env` if missing, reads `TUNNEL_TOKEN`, pulls the repo, **removes every container on the
host**, starts `cloudflared-tunnel` on `tunnel-net` and runs `docker compose up -d --build`.
The tunnel routes to `http://rixus-frontend:80`. Only one app can be live at a time, so
running the pipeline replaces whatever app is deployed now. To test without touching the
live app, use the skill's `test-isolated.sh`, which runs a renamed copy on 127.0.0.1:3900.

## Notes and limits

- **Licensed features are not demonstrated**: variables (`$vars`), projects and roles,
  source control, external secrets, log streaming, SSO and LDAP. The lab shows the 403 that
  Community Edition returns for them instead.
- **The AI model is scripted**: a small OpenAI-compatible endpoint in the backend that asks
  for the tools and answers from their results, so no API key or paid model is needed.
  Everything on the n8n side is real: the agent loop, the tool calls and Redis memory.
- **Not run**: multi-main high availability, S3 binary data storage, the cloud version,
  community node installs, and major-version upgrades (described on the pitfalls page).
- Visitors cannot run their own code: every input is a clamped number or a fixed choice,
  and the Code nodes are the lab's own.
- n8n is under the [Sustainable Use License](https://docs.n8n.io/sustainable-use-license/):
  self-hosting for your own use is fine; reselling n8n as a hosted service is not.
