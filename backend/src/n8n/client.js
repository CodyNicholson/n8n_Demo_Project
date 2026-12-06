// A small n8n client: bootstraps the instance owner and a Public API key, then makes the
// Public API, webhook and health calls the demos need. Every call can be recorded on a Demo
// so the UI shows exactly what was sent to n8n.

const N8N_URL = (process.env.N8N_URL || 'http://n8n:5678').replace(/\/$/, '');
const OWNER_EMAIL = process.env.N8N_OWNER_EMAIL || '';
const OWNER_PASSWORD = process.env.N8N_OWNER_PASSWORD || '';
const KEY_LABEL = 'visual-lab-backend';

// Scopes the lab's own key needs (n8n 2.14+ supports scopes on every plan)
export const LAB_SCOPES = [
  'workflow:create', 'workflow:read', 'workflow:list', 'workflow:update', 'workflow:delete',
  'workflow:activate', 'workflow:deactivate', 'workflow:move', 'workflow:export', 'workflow:import',
  'workflowTags:list', 'workflowTags:update',
  'execution:read', 'execution:list', 'execution:delete', 'execution:retry', 'execution:stop',
  'credential:create', 'credential:read', 'credential:list', 'credential:delete', 'credential:update',
  'tag:create', 'tag:read', 'tag:list', 'tag:update', 'tag:delete',
  'variable:create', 'variable:list', 'variable:update', 'variable:delete',
  'dataTable:create', 'dataTable:read', 'dataTable:list', 'dataTable:update', 'dataTable:delete',
  'dataTableColumn:create', 'dataTableColumn:read',
  'dataTableRow:create', 'dataTableRow:read', 'dataTableRow:update', 'dataTableRow:delete', 'dataTableRow:upsert',
  'securityAudit:generate', 'project:list', 'folder:list', 'user:list', 'user:read',
];

export class N8nError extends Error {
  constructor(status, body, where) {
    const message = typeof body === 'object' && body ? body.message || JSON.stringify(body) : String(body);
    super(`${where} -> HTTP ${status}: ${message}`.slice(0, 600));
    this.name = 'N8nError';
    this.status = status;
    this.body = body;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function readBody(res) {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return text;
  }
}

class N8nClient {
  constructor() {
    this.cookie = null;
    this.apiKey = null;
    this.ownerId = null;
    this.ready = null;
  }

  /** Owner account + API key, created once per backend process. */
  init() {
    if (!this.ready) {
      this.ready = this.#bootstrap().catch((err) => {
        this.ready = null;
        throw err;
      });
    }
    return this.ready;
  }

  async #bootstrap() {
    if (!OWNER_EMAIL || !OWNER_PASSWORD) throw new Error('N8N_OWNER_EMAIL and N8N_OWNER_PASSWORD must be set');
    const settings = await this.rest('GET', '/rest/settings');
    if (settings?.data?.userManagement?.showSetupOnFirstLoad) {
      await this.rest('POST', '/rest/owner/setup', {
        email: OWNER_EMAIL, firstName: 'Lab', lastName: 'Owner', password: OWNER_PASSWORD,
      });
      console.log('n8n owner account created');
    }
    await this.login();
    // One key per backend process: remove the previous process's key, create a fresh one
    const keys = await this.rest('GET', '/rest/api-keys');
    const list = Array.isArray(keys?.data) ? keys.data : keys?.data?.items ?? [];
    for (const k of list) {
      if (k.label === KEY_LABEL) await this.rest('DELETE', `/rest/api-keys/${k.id}`);
    }
    const created = await this.rest('POST', '/rest/api-keys', { label: KEY_LABEL, expiresAt: null, scopes: LAB_SCOPES });
    this.apiKey = created.data.rawApiKey;
    console.log('n8n API key ready');
  }

  async login() {
    const res = await fetch(`${N8N_URL}/rest/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ emailOrLdapLoginId: OWNER_EMAIL, password: OWNER_PASSWORD }),
    });
    const body = await readBody(res);
    if (!res.ok) throw new N8nError(res.status, body, 'POST /rest/login');
    this.cookie = (res.headers.getSetCookie?.() ?? [res.headers.get('set-cookie')])
      .filter(Boolean).map((c) => c.split(';')[0]).join('; ');
    this.ownerId = body.data.id;
  }

  /** The editor's internal REST API (session cookie). Used only for bootstrap and API-key demos. */
  async rest(method, path, body) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetch(`${N8N_URL}${path}`, {
        method,
        headers: { 'content-type': 'application/json', 'browser-id': 'visual-lab', ...(this.cookie ? { cookie: this.cookie } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const parsed = await readBody(res);
      if (res.status === 401 && this.cookie && attempt === 0) {
        await this.login();
        continue;
      }
      if (!res.ok) throw new N8nError(res.status, parsed, `${method} ${path}`);
      return parsed;
    }
  }

  /**
   * Public API call: /api/v1 + path with the X-N8N-API-KEY header.
   * Pass a Demo as `d` to record the call; `key` overrides the lab key (scope demos).
   */
  async api(method, path, body, { d, key, query, quiet } = {}) {
    await this.init();
    const qs = query ? `?${new URLSearchParams(query)}` : '';
    const t0 = performance.now();
    const res = await fetch(`${N8N_URL}/api/v1${path}${qs}`, {
      method,
      headers: { 'content-type': 'application/json', 'X-N8N-API-KEY': key ?? this.apiKey },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const parsed = await readBody(res);
    const ms = Math.round(performance.now() - t0);
    if (d && !quiet) d.command(`${method} /api/v1${path}${qs}  -> ${res.status} (${ms} ms)`);
    if (!res.ok) throw new N8nError(res.status, parsed, `${method} /api/v1${path}`);
    return parsed;
  }

  /** Call a webhook. kind: 'webhook' (production), 'webhook-test' or 'webhook-waiting'. */
  async webhook(path, { method = 'POST', body, headers = {}, kind = 'webhook', d, query } = {}) {
    const qs = query ? `?${new URLSearchParams(query)}` : '';
    const url = path.startsWith('http') ? path : `${N8N_URL}/${kind}/${path}${qs}`;
    const t0 = performance.now();
    const res = await fetch(url, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const parsed = await readBody(res);
    const ms = Math.round(performance.now() - t0);
    const shown = url.replace(N8N_URL, '');
    if (d) d.command(`${method} ${shown}  -> ${res.status} (${ms} ms)`);
    return { status: res.status, body: parsed, headers: Object.fromEntries(res.headers), ms };
  }

  /** A plain GET against n8n or a worker (health, metrics). */
  async raw(url, { d } = {}) {
    const t0 = performance.now();
    const res = await fetch(url);
    const text = await res.text();
    if (d) d.command(`GET ${url.replace(/^http:\/\//, '')}  -> ${res.status} (${Math.round(performance.now() - t0)} ms)`);
    return { status: res.status, text };
  }

  /** Fetch an execution with its run data, waiting until it has finished. */
  async execution(id, { d, timeoutMs = 20000, until = (e) => !['new', 'running'].includes(e.status) } = {}) {
    const deadline = Date.now() + timeoutMs;
    let polls = 0;
    for (;;) {
      polls++;
      let exec = null;
      try {
        exec = await this.api('GET', `/executions/${id}`, undefined, { query: { includeData: 'true' }, quiet: true });
      } catch (err) {
        if (err.status !== 404) throw err;
      }
      if (exec && until(exec)) {
        if (d) d.command(`GET /api/v1/executions/${id}?includeData=true  -> 200 (status ${exec.status}, ${polls} poll${polls > 1 ? 's' : ''})`);
        return exec;
      }
      if (Date.now() > deadline) throw new Error(`Execution ${id} did not finish within ${timeoutMs} ms (status ${exec?.status ?? 'unknown'})`);
      await sleep(150);
    }
  }

  /** List executions for a workflow (newest first). */
  async executions(workflowId, { d, limit = 20, status, includeData = false } = {}) {
    const query = { workflowId, limit: String(limit), includeData: String(includeData) };
    if (status) query.status = status;
    const res = await this.api('GET', '/executions', undefined, { d, query });
    return res.data;
  }
}

export const n8n = new N8nClient();
export { N8N_URL, sleep };
