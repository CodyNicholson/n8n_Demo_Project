// Turns an n8n execution (Public API, includeData=true) into what the UI draws: the workflow
// graph, and for every node run its order, timing, item counts per output and a few items.

const MAX_ITEMS = 6;
const MAX_STRING = 160;

/** Shrink item JSON so responses stay small: cut long strings, deep objects and long arrays. */
export function trimJson(value, depth = 0) {
  if (value === null || typeof value !== 'object') {
    return typeof value === 'string' && value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  }
  if (depth > 3) return Array.isArray(value) ? `[${value.length} items]` : '{…}';
  if (Array.isArray(value)) {
    const out = value.slice(0, 8).map((v) => trimJson(v, depth + 1));
    if (value.length > 8) out.push(`…${value.length - 8} more`);
    return out;
  }
  const out = {};
  for (const [k, v] of Object.entries(value).slice(0, 14)) out[k] = trimJson(v, depth + 1);
  return out;
}

const shortType = (type) => type.replace(/^n8n-nodes-base\./, '').replace(/^@n8n\/n8n-nodes-langchain\./, 'lc.');

export function graphOf(wf) {
  const nodes = (wf.nodes ?? []).map((n) => ({
    name: n.name,
    type: shortType(n.type),
    position: n.position,
    disabled: Boolean(n.disabled),
    settings: {
      ...(n.retryOnFail ? { retryOnFail: true, maxTries: n.maxTries ?? 3 } : {}),
      ...(n.onError ? { onError: n.onError } : {}),
      ...(n.executeOnce ? { executeOnce: true } : {}),
      ...(n.alwaysOutputData ? { alwaysOutputData: true } : {}),
    },
  }));
  const edges = [];
  for (const [from, byType] of Object.entries(wf.connections ?? {})) {
    for (const [type, outputs] of Object.entries(byType)) {
      outputs.forEach((targets, out) => {
        for (const t of targets ?? []) edges.push({ from, to: t.node, out, input: t.index ?? 0, type });
      });
    }
  }
  return { nodes, edges };
}

/** Summarise an execution for the UI. */
export function summarize(exec) {
  const runData = exec?.data?.resultData?.runData ?? {};
  const graph = graphOf(exec.workflowData ?? {});
  const t0 = Math.min(...Object.values(runData).flat().map((r) => r.startTime ?? Infinity), Infinity);
  const runs = [];
  for (const [nodeName, nodeRuns] of Object.entries(runData)) {
    nodeRuns.forEach((r, runIndex) => {
      const outputs = Object.values(r.data ?? {})[0] ?? [];
      runs.push({
        node: nodeName,
        run: runIndex,
        order: r.executionIndex ?? 0,
        startMs: Number.isFinite(t0) ? (r.startTime ?? t0) - t0 : 0,
        timeMs: r.executionTime ?? 0,
        status: r.executionStatus ?? (r.error ? 'error' : 'success'),
        itemsOut: outputs.map((o) => (o ? o.length : 0)),
        items: outputs.map((o) => (o ?? []).slice(0, MAX_ITEMS).map((it) => trimJson(it.json))),
        paired: outputs.map((o) => (o ?? []).slice(0, MAX_ITEMS).map((it) => pairedIndex(it.pairedItem))),
        source: (r.source ?? []).filter(Boolean).map((s) => s.previousNode),
        error: r.error ? errorText(r.error) : null,
      });
    });
  }
  // executionIndex restarts when a waiting execution resumes, so order by start time first
  runs.sort((a, b) => a.startMs - b.startMs || a.order - b.order);
  const err = exec?.data?.resultData?.error;
  return {
    id: exec.id,
    workflowId: exec.workflowId,
    status: exec.status,
    mode: exec.mode,
    finished: exec.finished,
    retryOf: exec.retryOf ?? null,
    startedAt: exec.startedAt,
    stoppedAt: exec.stoppedAt,
    waitTill: exec.waitTill ?? null,
    durationMs: exec.stoppedAt ? new Date(exec.stoppedAt) - new Date(exec.startedAt) : null,
    lastNode: exec?.data?.resultData?.lastNodeExecuted ?? null,
    error: err ? errorText(err) : null,
    ...graph,
    runs,
  };
}

const pairedIndex = (p) => (p == null ? null : Array.isArray(p) ? p.map((x) => x?.item ?? x) : typeof p === 'object' ? p.item ?? null : p);

export function errorText(e) {
  if (!e) return null;
  const base = e.message ?? String(e);
  const desc = e.description && e.description !== base ? ` (${String(e.description).slice(0, 200)})` : '';
  return `${base}${desc}`.slice(0, 400);
}

/** Output items of a node's last run (all outputs, or one). */
export function outputOf(exec, nodeName, output = 0) {
  const runs = exec?.data?.resultData?.runData?.[nodeName];
  if (!runs?.length) return [];
  const last = runs[runs.length - 1];
  return ((Object.values(last.data ?? {})[0] ?? [])[output] ?? []).map((i) => i.json);
}

export const runCount = (exec, nodeName) => exec?.data?.resultData?.runData?.[nodeName]?.length ?? 0;
