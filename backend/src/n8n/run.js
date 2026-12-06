// Shared building blocks for webhook-triggered lab workflows: a Webhook node that reports its
// execution id in a response header, and a helper that publishes, calls and reads back a run.
import { n8n, sleep } from './client.js';
import { node, ensureWorkflow } from './workflows.js';
import { summarize } from './execution.js';

export const EXEC_HEADER = 'x-execution-id';
const execHeader = { entries: [{ name: EXEC_HEADER, value: '={{ $execution.id }}' }] };

/**
 * Webhook trigger. mode: 'lastNode' (respond with the last node's output), 'responseNode'
 * (a Respond to Webhook node answers) or 'onReceived' (answer at once).
 */
export function webhookNode(path, { mode = 'lastNode', method = 'POST', name = 'Webhook', responseData, options = {} } = {}) {
  return node(name, 'webhook', {
    httpMethod: method,
    path,
    responseMode: mode,
    ...(responseData ? { responseData } : {}),
    options: { ...(mode === 'responseNode' ? {} : { responseHeaders: execHeader }), ...options },
  }, { v: 2.1 });
}

/** Respond to Webhook with the execution id header added. */
export function respondNode(name, params = {}, extraHeaders = []) {
  const { options = {}, ...rest } = params;
  return node(name, 'respondToWebhook', {
    respondWith: 'json',
    ...rest,
    options: { ...options, responseHeaders: { entries: [...execHeader.entries, ...extraHeaders] } },
  }, { v: 1.5 });
}

/** Edit Fields (Set) node from { field: value } pairs; values starting with "=" are expressions. */
export function setNode(name, fields, { include = false, v = 3.4 } = {}) {
  const assignments = Object.entries(fields).map(([field, value], i) => ({
    id: `${name}-${i}`,
    name: field,
    value,
    type: typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean'
      : Array.isArray(value) ? 'array' : (typeof value === 'object' && value) ? 'object' : 'string',
  }));
  // Expression values carry their own type hint: "={{ … }}::number"
  for (const a of assignments) {
    if (typeof a.value === 'string' && /::(number|boolean|array|object|string)$/.test(a.value)) {
      const [expr, t] = a.value.split(/::(?=[a-z]+$)/);
      a.value = expr;
      a.type = t;
    }
  }
  return node(name, 'set', { assignments: { assignments }, includeOtherFields: include, options: {} }, { v });
}

/** Code node (JavaScript unless language is 'pythonNative'). */
export function codeNode(name, code, { mode = 'runOnceForAllItems', language = 'javaScript' } = {}) {
  const params = { mode, language };
  if (language === 'pythonNative') params.pythonCode = code;
  else params.jsCode = code;
  return node(name, 'code', params, { v: 2 });
}

/**
 * Publish (if needed), call the webhook and read the execution back.
 * Returns { response, exec, summary, ensured }.
 */
export async function runWebhook(d, wf, path, { body, method = 'POST', query, publish = true, timeoutMs = 20000, headers } = {}) {
  const ensured = await ensureWorkflow(wf, { d, publish });
  const startedAfter = Date.now() - 1000;
  const response = await n8n.webhook(path, { method, body, d, query, headers });
  let execId = response.headers[EXEC_HEADER];
  if (!execId) execId = await latestExecutionId(ensured.id, startedAfter);
  let exec = null;
  if (execId) exec = await n8n.execution(execId, { d, timeoutMs });
  return { response, exec, summary: exec ? summarize(exec) : null, ensured };
}

/** The newest execution of a workflow that started after a time (when no header came back). */
export async function latestExecutionId(workflowId, startedAfter, tries = 20) {
  for (let i = 0; i < tries; i++) {
    const list = await n8n.executions(workflowId, { limit: 5 });
    const hit = list.find((e) => new Date(e.startedAt).getTime() >= startedAfter);
    if (hit) return hit.id;
    await sleep(150);
  }
  return null;
}
