// Every lab demo in one place: what it teaches, how its request flows through the stack
// (drives the animated diagram), which buttons it has, and which call the "Run all" suite uses.
// Flow steps are [from, to, label]; from === to means work done inside that node.
import { BASICS } from './entries/basics.js';
import { FLOW } from './entries/flow.js';
import { CODE } from './entries/code.js';
import { ERRORS } from './entries/errors.js';
import { AI } from './entries/ai.js';
import { PLATFORM } from './entries/platform.js';
import { OPS } from './entries/ops.js';
import { MISTAKES } from './entries/mistakes.js';

/** The real containers a request passes through. Colors are CSS variables defined in App.css. */
export const NODE_META = {
  ui: { label: 'Browser', sub: 'this page', color: 'var(--ui)' },
  api: { label: 'Lab API', sub: 'Node backend', color: 'var(--api)' },
  main: { label: 'n8n main', sub: 'editor, API, webhooks', color: 'var(--main)' },
  redis: { label: 'Redis', sub: 'Bull job queue', color: 'var(--redis)' },
  worker: { label: 'Worker', sub: 'runs executions', color: 'var(--worker)' },
  runner: { label: 'Task runner', sub: 'JS / Python sandbox', color: 'var(--runner)' },
  db: { label: 'Postgres', sub: 'workflows, runs', color: 'var(--db)' },
  ext: { label: 'Outside API', sub: 'mock service', color: 'var(--ext)' },
};

/** Left-to-right order of the participants in every diagram. */
export const NODE_ORDER = ['ui', 'api', 'main', 'redis', 'worker', 'runner', 'db', 'ext'];

export function nodesFor(flow) {
  const used = new Set(flow.flatMap(([from, to]) => [from, to]));
  return NODE_ORDER.filter((id) => used.has(id));
}

export const CATEGORIES = [
  'Workflow basics',
  'Flow logic',
  'Code and integrations',
  'Errors and reliability',
  'AI',
  'Platform and API',
  'Operations and security',
  'Common mistakes',
];

/** The call each demo makes in "Run all demos" and in the isolated smoke test (one per line). */
const SELF_TESTS = {
  'webhook-respond': { test: { method: 'POST', path: '/api/demos/webhook-respond?name=Lab&status=201&mistake=true' } },
  'items': { test: { method: 'POST', path: '/api/demos/items?count=5' } },
  'expressions': { test: { method: 'POST', path: '/api/demos/expressions?name=Grace%20Hopper&vip=true&mistake=true' } },
  'publish-versions': { test: { method: 'POST', path: '/api/demos/publish-versions' } },
  'if-switch': { test: { method: 'POST', path: '/api/demos/if-switch?count=10&limit=100' } },
  'merge': { test: { method: 'POST', path: '/api/demos/merge?mistake=true' } },
  'loop-batches': { test: { method: 'POST', path: '/api/demos/loop-batches?rows=10&batchSize=3&mistake=true' } },
  'transform': { test: { method: 'POST', path: '/api/demos/transform?events=16&top=3' } },
  'wait': { test: { method: 'POST', path: '/api/demos/wait?decision=approved&pauseMs=800' } },
  'sub-workflows': { test: { method: 'POST', path: '/api/demos/sub-workflows?mode=once&lines=3&mistake=true' } },
  'code-js': { test: { method: 'POST', path: '/api/demos/code-js?lines=4&mistake=true' } },
  'code-python': { test: { method: 'POST', path: '/api/demos/code-python?spike=95&mistake=true' } },
  'http-request': { test: { method: 'POST', path: '/api/demos/http-request?failTimes=2&mistake=true' } },
  'credentials': { test: { method: 'POST', path: '/api/demos/credentials?mistake=true' } },
  'data-tables': { test: { method: 'POST', path: '/api/demos/data-tables?signups=5' } },
  'error-handling': { test: { method: 'POST', path: '/api/demos/error-handling' } },
  'error-workflow': { test: { method: 'POST', path: '/api/demos/error-workflow?rows=3&mistake=true' } },
  'executions-api': { test: { method: 'POST', path: '/api/demos/executions-api' } },
  'schedule-trigger': { test: { method: 'POST', path: '/api/demos/schedule-trigger?seconds=2&ticks=3&mistake=true' } },
  'ai-agent': { test: { method: 'POST', path: '/api/demos/ai-agent?mistake=true' } },
  'mcp-server': { test: { method: 'POST', path: '/api/demos/mcp-server?order=A-100' } },
  'public-api': { test: { method: 'POST', path: '/api/demos/public-api?pageSize=10' } },
  'tags-and-licensing': { test: { method: 'POST', path: '/api/demos/tags-and-licensing?tag=lab-nightly' } },
  'import-export': { test: { method: 'POST', path: '/api/demos/import-export' } },
  'queue-mode': { test: { method: 'POST', path: '/api/demos/queue-mode?jobs=10' } },
  'security-sandbox': { test: { method: 'POST', path: '/api/demos/security-sandbox' } },
  'security-audit': { test: { method: 'POST', path: '/api/demos/security-audit?days=90' } },
  'health-metrics': { test: { method: 'POST', path: '/api/demos/health-metrics' } },
  'paired-items': { test: { method: 'POST', path: '/api/demos/paired-items' } },
  'once-per-item': { test: { method: 'POST', path: '/api/demos/once-per-item?alerts=6' } },
};

export const DEMOS = [...BASICS, ...FLOW, ...CODE, ...ERRORS, ...AI, ...PLATFORM, ...OPS, ...MISTAKES]
  .map((demo) => ({ ...demo, ...SELF_TESTS[demo.id] }));
