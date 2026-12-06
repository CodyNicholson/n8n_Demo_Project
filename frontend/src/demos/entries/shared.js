// Building blocks shared by the catalog entries.

/**
 * The path of one webhook-triggered run in queue mode: the lab API makes sure the workflow
 * exists and is published, calls its production URL on n8n main, main queues the execution in
 * Redis, a worker runs it (Code nodes go to its task runner) and stores it in Postgres, then the
 * lab API reads the stored execution back for the canvas.
 */
export function webhookFlow(id, path, { runner = false, ext = null, method = 'POST', extra = [] } = {}) {
  return [
    ['ui', 'api', `POST /api/demos/${id}`],
    ['api', 'main', 'PUT /api/v1/workflows/{id} (only if it changed) + publish'],
    ['api', 'main', `${method} /webhook/${path}`],
    ['main', 'redis', 'enqueue the execution job'],
    ['redis', 'worker', 'a worker picks the job up'],
    ...(runner ? [['worker', 'runner', 'run the Code node in the sandbox']] : []),
    ...(ext ? [['worker', 'ext', ext]] : []),
    ...extra,
    ['worker', 'db', 'save the execution and its item data'],
    ['worker', 'main', 'job done'],
    ['main', 'api', 'webhook response'],
    ['api', 'main', 'GET /api/v1/executions/{id}?includeData=true'],
    ['api', 'ui', 'DemoResult: commands, data, checks'],
  ];
}

/** A demo that only talks to the Public API. */
export function apiFlow(id, calls) {
  return [
    ['ui', 'api', `POST /api/demos/${id}`],
    ...calls.map((c) => (typeof c === 'string' ? ['api', 'main', c] : c)),
    ['main', 'db', 'read / write'],
    ['api', 'ui', 'DemoResult: commands, data, checks'],
  ];
}

export const run = (id, label = 'Run it', params = () => ({})) => ({ id: 'run', label, method: 'POST', path: `/api/demos/${id}`, params, tone: 'accent' });
export const wrong = (id, label = 'Do it wrong', params = () => ({})) => ({
  id: 'mistake', label, method: 'POST', path: `/api/demos/${id}`, params: (i) => ({ ...params(i), mistake: true }), tone: 'ghost',
});
