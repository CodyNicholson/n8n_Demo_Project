// Platform and API: API keys and scopes, pagination, tags, licensed features, export/import.
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { demo, clamp } from '../lab.js';
import { n8n } from '../n8n/client.js';
import { workflow, ensureWorkflow, withLock, LAB_PREFIX } from '../n8n/workflows.js';
import { webhookNode, setNode, runWebhook } from '../n8n/run.js';

export const router = Router();

// ---------------------------------------------------------------- API keys, scopes, pagination
router.post('/public-api', demo('public-api', async (req, d) => {
  const pageSize = clamp(req.query.pageSize ?? 10, 5, 25);
  await n8n.init();
  const label = `lab-readonly-${randomUUID().slice(0, 8)}`;
  const scopes = ['workflow:read', 'workflow:list'];
  d.command(`POST /rest/api-keys  {"label":"${label}","scopes":${JSON.stringify(scopes)},"expiresAt":+10 min}  (editor session)`);
  const created = await n8n.rest('POST', '/rest/api-keys', { label, scopes, expiresAt: Math.floor(Date.now() / 1000) + 600 });
  const key = created.data.rawApiKey;
  const keyId = created.data.id;
  try {
    const discover = await n8n.api('GET', '/discover', undefined, { d, key });
    const listed = await n8n.api('GET', '/workflows', undefined, { d, key, query: { limit: String(pageSize) } });
    const { error } = await d.attempt('POST /api/v1/workflows with the read-only key', () =>
      n8n.api('POST', '/workflows', { name: `${LAB_PREFIX}should not exist`, nodes: [], connections: {}, settings: {} }, { d, key }));
    const { error: noKey } = await d.attempt('GET /api/v1/workflows with no X-N8N-API-KEY header', () => n8n.api('GET', '/workflows', undefined, { d, key: '' }));
    // Cursor pagination: follow nextCursor until it is null (capped)
    const pages = [];
    let cursor;
    for (let i = 0; i < 40; i++) {
      const page = await n8n.api('GET', '/workflows', undefined, { d, key, query: { limit: String(pageSize), ...(cursor ? { cursor } : {}) } });
      pages.push({ page: i + 1, count: page.data.length, names: page.data.map((w) => w.name.replace(LAB_PREFIX, '')), hasNext: Boolean(page.nextCursor) });
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    const total = pages.reduce((s, p) => s + p.count, 0);
    const everything = await n8n.api('GET', '/workflows', undefined, { quiet: true, query: { limit: '250' } });
    const discovered = discover.data?.scopes ?? discover.scopes ?? [];
    d.check('/discover reports only the scopes this key was given', discovered.length === scopes.length && scopes.every((s) => discovered.includes(s)), discovered.join(', '));
    d.check('workflow:list lets the key read workflows', Array.isArray(listed.data), `${listed.data.length} workflows on page 1`);
    d.check('Creating a workflow is refused: the key lacks workflow:create', /403/.test(error ?? ''), error?.replace(/^N8nError: /, ''));
    d.check('No key at all is a 401', /401/.test(noKey ?? ''), noKey?.replace(/^N8nError: /, ''));
    d.check(`Cursor pagination walked every workflow, ${pageSize} at a time`, total === everything.data.length && pages.at(-1).hasNext === false,
      `${pages.length} pages, ${total} workflows`);
    Object.assign(d.data, { label, scopes, discovered, pages, pageSize, total, errors: { create: error, noKey }, keyPreview: `${key.slice(0, 10)}…` });
  } finally {
    d.command(`DELETE /rest/api-keys/${keyId}  (clean up the temporary key)`);
    await n8n.rest('DELETE', `/rest/api-keys/${keyId}`).catch(() => {});
  }
}));

// ---------------------------------------------------------------- tags and licensed features
const TAG_NAMES = ['lab-billing', 'lab-nightly', 'lab-ai'];
const taggedWfs = [
  ['Tagged: invoice reminder', ['lab-billing', 'lab-nightly']],
  ['Tagged: churn report', ['lab-nightly']],
  ['Tagged: support triage', ['lab-ai']],
].map(([name, tags]) => ({ wf: workflow(name, [webhookNode(`lab-tag-${name.split(': ')[1].replace(/\W+/g, '-')}`), setNode('Do work', { ok: true })], [['Webhook', 'Do work']]), tags }));

router.post('/tags-and-licensing', demo('tags-and-licensing', async (req, d) => {
  const filterTag = TAG_NAMES.includes(req.query.tag) ? req.query.tag : 'lab-nightly';
  await withLock('tags-demo', async () => {
    const existing = await n8n.api('GET', '/tags', undefined, { d, query: { limit: '100' } });
    const byName = Object.fromEntries((existing.data ?? []).map((t) => [t.name, t]));
    for (const name of TAG_NAMES) {
      if (!byName[name]) byName[name] = await n8n.api('POST', '/tags', { name }, { d });
    }
    const assigned = [];
    for (const { wf, tags } of taggedWfs) {
      const { id } = await ensureWorkflow(wf, { d, publish: false });
      await n8n.api('PUT', `/workflows/${id}/tags`, tags.map((t) => ({ id: byName[t].id })), { d });
      assigned.push({ id, name: wf.name.replace(LAB_PREFIX, ''), tags });
    }
    const filtered = await n8n.api('GET', '/workflows', undefined, { d, query: { tags: filterTag, limit: '50' } });
    const names = filtered.data.map((w) => w.name.replace(LAB_PREFIX, ''));
    const expected = assigned.filter((a) => a.tags.includes(filterTag)).map((a) => a.name);
    const { error: varErr } = await d.attempt('GET /api/v1/variables  (n8n variables, $vars)', () => n8n.api('GET', '/variables', undefined, { d }));
    const { error: projErr } = await d.attempt('GET /api/v1/projects  (team projects)', () => n8n.api('GET', '/projects', undefined, { d }));
    d.check('Tags were created once and reused', TAG_NAMES.every((t) => byName[t]?.id), TAG_NAMES.join(', '));
    d.check(`GET /workflows?tags=${filterTag} returned exactly the tagged workflows`, expected.every((n) => names.includes(n)) && names.length === expected.length, names.join(', '));
    d.check('Variables ($vars) need a paid licence: the API answers 403 on Community Edition', /403/.test(varErr ?? '') && /license/i.test(varErr ?? ''), varErr?.replace(/^N8nError: [^:]+: /, ''));
    d.check('Team projects are licensed too', /403/.test(projErr ?? ''), projErr?.replace(/^N8nError: [^:]+: /, ''));
    Object.assign(d.data, {
      tags: TAG_NAMES.map((t) => ({ name: t, id: byName[t].id })), assigned, filterTag, filtered: names,
      licensed: [{ feature: 'Variables ($vars)', error: varErr }, { feature: 'Projects', error: projErr }],
    });
  });
}));

// ---------------------------------------------------------------- export, import, archive
const sourceWf = workflow('Export me', [
  webhookNode('lab-export-source'),
  setNode('Answer', { from: '={{ $workflow.name }}', id: '={{ $workflow.id }}' }),
], [['Webhook', 'Answer']]);

router.post('/import-export', demo('import-export', async (req, d) => {
  const src = await ensureWorkflow(sourceWf, { d });
  const exported = await n8n.api('GET', `/workflows/${src.id}`, undefined, { d });
  // What you would commit to git: the portable parts of the workflow JSON
  const portable = { name: exported.name, nodes: exported.nodes, connections: exported.connections, settings: exported.settings };
  const json = JSON.stringify(portable, null, 2);
  // Import as a copy. The webhook path must be unique among published workflows
  const copyName = `${LAB_PREFIX}Imported copy ${randomUUID().slice(0, 6)}`;
  const nodes = portable.nodes.map((n) => (n.type === 'n8n-nodes-base.webhook'
    ? { ...n, webhookId: randomUUID(), parameters: { ...n.parameters, path: `lab-import-${randomUUID().slice(0, 8)}` } } : n));
  const { error: dupError } = await d.attempt('POST /workflows + publish a copy that keeps the same webhook path', async () => {
    const dup = await n8n.api('POST', '/workflows', { ...portable, name: `${copyName} (same path)` }, { d });
    try {
      await n8n.api('POST', `/workflows/${dup.id}/publish`, undefined, { d });
    } finally {
      await n8n.api('DELETE', `/workflows/${dup.id}`, undefined, { d }).catch(() => {});
    }
  });
  const copy = await n8n.api('POST', '/workflows', { ...portable, name: copyName, nodes }, { d });
  const copyWf = { name: copyName, nodes, connections: portable.connections, settings: portable.settings };
  await n8n.api('POST', `/workflows/${copy.id}/publish`, undefined, { d });
  const path = nodes.find((n) => n.type === 'n8n-nodes-base.webhook').parameters.path;
  const { waitForWebhooks } = await import('../n8n/workflows.js');
  await waitForWebhooks(copyWf, true, d);
  const answer = await n8n.webhook(path, { d });
  await n8n.api('POST', `/workflows/${copy.id}/unpublish`, undefined, { d });
  const archived = await n8n.api('POST', `/workflows/${copy.id}/archive`, undefined, { d });
  const gone = await n8n.api('DELETE', `/workflows/${copy.id}`, undefined, { d });
  d.check('Export is the same JSON the editor stores (nodes + connections + settings)', exported.nodes.length === 2 && Boolean(exported.connections.Webhook), `${json.length} bytes`);
  d.check('Import created a new workflow with a new id', copy.id && copy.id !== src.id, `${src.id} → ${copy.id}`);
  d.check('Publishing a copy with the same webhook path is refused (409 conflict)', /409|conflict|already/i.test(dupError ?? ''), dupError?.replace(/^N8nError: [^:]+: /, ''));
  d.check('The copy runs on its own production URL', answer.status === 200 && answer.body?.from === copyName, `${answer.body?.from}`);
  d.check('Archive, then delete, removed it', archived?.isArchived === true && Boolean(gone?.id), `archived ${archived?.isArchived}, deleted ${gone?.id}`);
  Object.assign(d.data, {
    sourceId: src.id, copyId: copy.id, json: json.length > 6000 ? `${json.slice(0, 6000)}\n…` : json,
    nodeCount: portable.nodes.length, dupError, answer: answer.body,
  });
}));

export const ROUTES = [
  ['POST', '/api/demos/public-api'],
  ['POST', '/api/demos/tags-and-licensing'],
  ['POST', '/api/demos/import-export'],
];
export { runWebhook };
