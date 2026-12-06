// Builds n8n workflow JSON the same way the editor stores it, and keeps one copy of each lab
// workflow in n8n: created through the Public API on first use, updated and republished when
// its definition changes (a content hash is kept in the workflow description).
import { createHash } from 'node:crypto';
import { n8n } from './client.js';

export const LAB_PREFIX = 'Lab · ';

const uuidFrom = (text) => {
  const h = createHash('sha1').update(text).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

/** One node. `type` without a package prefix means n8n-nodes-base. */
export function node(name, type, parameters = {}, opts = {}) {
  const fullType = type.includes('.') ? type : `n8n-nodes-base.${type}`;
  const n = {
    id: uuidFrom(`node:${name}:${fullType}`),
    name,
    type: fullType,
    typeVersion: opts.v ?? 1,
    position: opts.pos ?? null,
    parameters,
    ...(opts.extra ?? {}),
  };
  if (fullType.endsWith('.webhook') || fullType.endsWith('.wait') || fullType.endsWith('mcpTrigger') || fullType.endsWith('formTrigger')) {
    n.webhookId = opts.webhookId ?? uuidFrom(`webhook:${name}:${JSON.stringify(parameters.path ?? '')}`);
  }
  return n;
}

/** Workflow JSON from nodes and links: [from, to, fromOutput = 0, type = 'main', toInput = 0]. */
export function workflow(name, nodes, links, settings = {}) {
  const connections = {};
  for (const [from, to, out = 0, type = 'main', input = 0] of links) {
    connections[from] ??= {};
    connections[from][type] ??= [];
    while (connections[from][type].length <= out) connections[from][type].push([]);
    connections[from][type][out].push({ node: to, type, index: input });
  }
  layout(nodes, links);
  return { name: LAB_PREFIX + name, nodes, connections, settings: { executionOrder: 'v1', ...settings } };
}

/** Left-to-right layering, like a tidy canvas: x by depth along main links, AI sub-nodes below. */
function layout(nodes, links) {
  const depth = Object.fromEntries(nodes.map((n) => [n.name, 0]));
  const main = links.filter(([, , , type = 'main']) => type === 'main');
  for (let i = 0; i < nodes.length; i++) {
    for (const [from, to] of main) {
      // Loop-back links (Loop Over Items) would never settle; cap the depth
      if (depth[to] < depth[from] + 1 && depth[from] + 1 < nodes.length) depth[to] = depth[from] + 1;
    }
  }
  const sub = links.filter(([, , , type = 'main']) => type !== 'main');
  const subOf = Object.fromEntries(sub.map(([from, to]) => [from, to]));
  const rows = {};
  for (const n of nodes) {
    if (n.position) continue;
    if (subOf[n.name]) continue;
    const col = depth[n.name];
    rows[col] = (rows[col] ?? 0) + 1;
    n.position = [col * 240, (rows[col] - 1) * 160];
  }
  const subCount = {};
  for (const n of nodes) {
    if (n.position) continue;
    const parent = nodes.find((p) => p.name === subOf[n.name]);
    subCount[parent.name] = (subCount[parent.name] ?? 0) + 1;
    n.position = [parent.position[0] - 120 + (subCount[parent.name] - 1) * 140, parent.position[1] + 220];
  }
}

export const hashOf = (wf) =>
  createHash('sha1').update(JSON.stringify([wf.nodes, wf.connections, wf.settings])).digest('hex').slice(0, 16);

const cache = new Map(); // name -> { id, hash, active }
const locks = new Map();

export async function withLock(key, fn) {
  const prev = locks.get(key) ?? Promise.resolve();
  let release;
  const next = new Promise((r) => (release = r));
  locks.set(key, prev.then(() => next));
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

/** Find a workflow by exact name (Public API filters by name substring). */
export async function findByName(name, opts = {}) {
  const res = await n8n.api('GET', '/workflows', undefined, { ...opts, query: { name, limit: '50' } });
  return res.data.filter((w) => w.name === name);
}

/**
 * Make sure the workflow exists in n8n with exactly this definition, and is published when
 * `publish` is true. Returns { id, created, updated, published }.
 */
export async function ensureWorkflow(wf, { d, publish = true } = {}) {
  return withLock(wf.name, async () => {
    const hash = hashOf(wf);
    const known = cache.get(wf.name);
    if (known && known.hash === hash && known.active === publish) {
      if (d) d.command(`(workflow "${wf.name}" already in n8n as ${known.id}, ${publish ? 'published' : 'draft'})`);
      return { id: known.id, created: false, updated: false, published: publish };
    }
    const body = { name: wf.name, nodes: wf.nodes, connections: wf.connections, settings: wf.settings };
    const found = await findByName(wf.name, { d });
    let id;
    let created = false;
    let updated = false;
    const match = found.find((w) => w.description === `lab:${hash}`);
    for (const extra of found.filter((w) => w !== match).slice(match ? 0 : 1)) {
      // Older definitions of the same lab workflow: archive by unpublishing and deleting
      if (extra.active) await n8n.api('POST', `/workflows/${extra.id}/unpublish`, undefined, { d });
      await n8n.api('DELETE', `/workflows/${extra.id}`, undefined, { d });
    }
    if (match) {
      id = match.id;
    } else if (found.length) {
      const old = found[0];
      if (old.active) await n8n.api('POST', `/workflows/${old.id}/unpublish`, undefined, { d });
      await n8n.api('PUT', `/workflows/${old.id}`, { ...body, description: `lab:${hash}` }, { d });
      id = old.id;
      updated = true;
    } else {
      const res = await n8n.api('POST', '/workflows', { ...body, description: `lab:${hash}` }, { d });
      id = res.id;
      created = true;
    }
    const current = await n8n.api('GET', `/workflows/${id}`, undefined, { quiet: true });
    const isPublished = Boolean(current.activeVersionId) && current.activeVersionId === current.versionId;
    if (publish && !isPublished) {
      await n8n.api('POST', `/workflows/${id}/publish`, undefined, { d });
      await waitForWebhooks(wf, true, d);
    }
    if (!publish && current.active) {
      await n8n.api('POST', `/workflows/${id}/unpublish`, undefined, { d });
      await waitForWebhooks(wf, false, d);
    }
    cache.set(wf.name, { id, hash, active: publish });
    return { id, created, updated, published: publish };
  });
}

/** Forget cached state (after a demo deletes or changes a workflow behind the cache). */
export const forget = (name) => cache.delete(name.startsWith(LAB_PREFIX) ? name : LAB_PREFIX + name);

/**
 * Publishing returns before every n8n instance has registered the production webhooks (the
 * publication is applied asynchronously in queue mode). Probe each Webhook node's path with a
 * method it does not accept: n8n answers "not registered for PATCH requests. Did you mean…"
 * once the path is live, and "The requested webhook … is not registered" until then.
 */
export async function waitForWebhooks(wf, live = true, d, timeoutMs = 20000) {
  const hooks = wf.nodes.filter((n) => n.type === 'n8n-nodes-base.webhook').map((n) => ({ path: n.parameters.path, method: n.parameters.httpMethod ?? 'GET' }));
  const t0 = Date.now();
  for (const h of hooks) {
    const probe = h.method === 'PATCH' ? 'PUT' : 'PATCH';
    for (;;) {
      const r = await n8n.webhook(h.path, { method: probe });
      const known = r.status !== 404 || /Did you mean/.test(r.body?.message ?? '');
      if (known === live) break;
      if (Date.now() - t0 > timeoutMs) throw new Error(`Webhook ${h.path} not ${live ? 'registered' : 'removed'} after ${timeoutMs} ms`);
      await new Promise((r2) => setTimeout(r2, 250));
    }
  }
  if (hooks.length && d) d.command(`(waited ${Date.now() - t0} ms for n8n to ${live ? 'register' : 'remove'} the production webhook${hooks.length > 1 ? 's' : ''})`);
}
