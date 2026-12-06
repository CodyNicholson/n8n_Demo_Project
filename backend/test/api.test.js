// Unit tests that need no n8n: the DemoResult recorder, the workflow builder, the execution
// summariser and the mock APIs the workflows call. They run in `docker build --target test`.
// Demo endpoints against a live n8n: test/integration.test.js (set LAB_BASE_URL).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { app, DEMO_ROUTES } from '../src/app.js';
import { Demo, clamp, text } from '../src/lab.js';
import { node, workflow, hashOf } from '../src/n8n/workflows.js';
import { summarize, trimJson, outputOf } from '../src/n8n/execution.js';

const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => server.close());

test('Demo records commands, checks and timing', async () => {
  const d = new Demo('x');
  d.command('GET /a');
  d.check('ok', true, 'fine');
  const { error } = await d.attempt('boom', () => { throw new Error('nope'); });
  const r = d.result();
  assert.equal(error, 'Error: nope');
  assert.deepEqual(r.commands, ['GET /a', 'boom', '  -> Error: nope']);
  assert.equal(r.checks[0].passed, true);
  assert.ok(r.elapsedMs >= 0);
});

test('clamp and text bound visitor input', () => {
  assert.equal(clamp('999', 1, 20), 20);
  assert.equal(clamp('abc', 2, 9), 2);
  assert.equal(clamp(-5, 1, 3), 1);
  assert.equal(text('a'.repeat(500), 'x', 10).length, 10);
  assert.equal(text('   ', 'fallback'), 'fallback');
});

test('workflow() builds n8n connections and lays nodes out left to right', () => {
  const wf = workflow('T', [node('A', 'webhook', { path: 'p' }), node('B', 'set'), node('C', 'set'), node('M', '@n8n/n8n-nodes-langchain.lmChatOpenAi')],
    [['A', 'B'], ['B', 'C', 1], ['M', 'B', 0, 'ai_languageModel']]);
  assert.equal(wf.name, 'Lab · T');
  assert.deepEqual(wf.connections.A.main, [[{ node: 'B', type: 'main', index: 0 }]]);
  assert.deepEqual(wf.connections.B.main, [[], [{ node: 'C', type: 'main', index: 0 }]]);
  assert.equal(wf.connections.M.ai_languageModel[0][0].node, 'B');
  const pos = Object.fromEntries(wf.nodes.map((n) => [n.name, n.position]));
  assert.ok(pos.A[0] < pos.B[0] && pos.B[0] < pos.C[0]);
  assert.ok(pos.M[1] > pos.B[1], 'AI sub-node sits below its agent');
  assert.ok(wf.nodes[0].webhookId, 'webhook nodes get a stable webhookId');
  assert.equal(wf.settings.executionOrder, 'v1');
});

test('hashOf is stable and changes with the definition', () => {
  const a = workflow('H', [node('A', 'set', { x: 1 })], []);
  const b = workflow('H', [node('A', 'set', { x: 1 })], []);
  const c = workflow('H', [node('A', 'set', { x: 2 })], []);
  assert.equal(hashOf(a), hashOf(b));
  assert.notEqual(hashOf(a), hashOf(c));
});

test('summarize orders node runs and counts items per output', () => {
  const exec = {
    id: '7', status: 'success', mode: 'webhook', startedAt: '2026-01-01T00:00:00.000Z', stoppedAt: '2026-01-01T00:00:00.050Z',
    workflowData: { nodes: [{ name: 'W', type: 'n8n-nodes-base.webhook', position: [0, 0] }, { name: 'IF', type: 'n8n-nodes-base.if', position: [200, 0] }],
      connections: { W: { main: [[{ node: 'IF', type: 'main', index: 0 }]] } } },
    data: { resultData: { lastNodeExecuted: 'IF', runData: {
      IF: [{ startTime: 1010, executionIndex: 1, executionTime: 3, executionStatus: 'success', source: [{ previousNode: 'W' }],
        data: { main: [[{ json: { a: 1 }, pairedItem: { item: 0 } }], [{ json: { a: 2 }, pairedItem: { item: 1 } }, { json: { a: 3 }, pairedItem: { item: 2 } }]] } }],
      W: [{ startTime: 1000, executionIndex: 0, executionTime: 2, data: { main: [[{ json: { b: 1 } }]] } }],
    } } },
  };
  const s = summarize(exec);
  assert.deepEqual(s.runs.map((r) => r.node), ['W', 'IF']);
  assert.deepEqual(s.runs[1].itemsOut, [1, 2]);
  assert.equal(s.runs[1].startMs, 10);
  assert.deepEqual(s.runs[1].paired, [[0], [1, 2]]);
  assert.deepEqual(s.edges, [{ from: 'W', to: 'IF', out: 0, input: 0, type: 'main' }]);
  assert.equal(s.durationMs, 50);
  assert.deepEqual(outputOf(exec, 'IF', 1), [{ a: 2 }, { a: 3 }]);
});

test('trimJson keeps responses small', () => {
  const t = trimJson({ s: 'x'.repeat(500), arr: Array.from({ length: 20 }, (_, i) => i), deep: { a: { b: { c: { d: { e: 1 } } } } } });
  assert.ok(t.s.length < 200);
  assert.equal(t.arr.length, 9);
  assert.equal(typeof t.deep.a.b.c, 'string');
});

test('every demo route is registered once', () => {
  const paths = DEMO_ROUTES.map(([, p]) => p);
  assert.equal(new Set(paths).size, paths.length);
  assert.ok(paths.length >= 25, `${paths.length} demos`);
});

test('mock products API paginates to the end', async () => {
  let page = 1;
  let total = 0;
  for (let i = 0; i < 10 && page; i++) {
    const body = await (await fetch(`${base}/api/mock/products?page=${page}`)).json();
    total += body.items.length;
    page = body.nextPage;
  }
  assert.equal(total, 23);
});

test('mock flaky API fails failTimes times, then succeeds', async () => {
  const codes = [];
  for (let i = 0; i < 3; i++) codes.push((await fetch(`${base}/api/mock/flaky?key=t1&failTimes=2`)).status);
  assert.deepEqual(codes, [503, 503, 200]);
});

test('scripted model asks for tools, then answers from tool results', async () => {
  const tools = [{ type: 'function', function: { name: 'calculator', parameters: { properties: { input: { type: 'string' } } } } }];
  const ask = async (messages) => (await (await fetch(`${base}/api/mock/llm/v1/chat/completions`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'm', messages, tools }),
  })).json()).choices[0];
  const first = await ask([{ role: 'system', content: 'x [lab-session: t]' }, { role: 'user', content: 'What is 10% of 50?' }]);
  assert.equal(first.finish_reason, 'tool_calls');
  assert.equal(JSON.parse(first.message.tool_calls[0].function.arguments).input, '10 / 100 * 50');
  const second = await ask([{ role: 'user', content: 'What is 10% of 50?' }, first.message, { role: 'tool', tool_call_id: 'c', content: '5' }]);
  assert.equal(second.finish_reason, 'stop');
  assert.match(second.message.content, /5/);
});

test('unknown API routes answer 404 JSON', async () => {
  const res = await fetch(`${base}/api/nope`);
  assert.equal(res.status, 404);
  assert.ok((await res.json()).error);
});
