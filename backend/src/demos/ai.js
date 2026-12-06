// AI: the AI Agent node with a chat model, tools and memory; n8n as an MCP server.
// The chat model is the backend's scripted OpenAI-compatible endpoint (see mock.js), so the
// n8n side (agent loop, tool calling, memory, MCP) is real and the lab needs no paid API.
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { demo, text, flag } from '../lab.js';
import { n8n, N8N_URL } from '../n8n/client.js';
import { node, workflow, ensureWorkflow, withLock } from '../n8n/workflows.js';
import { webhookNode, runWebhook } from '../n8n/run.js';
import { outputOf } from '../n8n/execution.js';
import { llmRequestsFor } from '../mock.js';

export const router = Router();
const BACKEND = (process.env.BACKEND_INTERNAL_URL || 'http://backend:8000').replace(/\/$/, '');
const LLM_URL = `${BACKEND}/api/mock/llm/v1`;
const CRED_NAME = 'Lab scripted model (OpenAI-compatible)';
const LC = '@n8n/n8n-nodes-langchain';

let credId = null;
let redisCredId = null;
const REDIS_CRED = 'Lab Redis (chat memory, db 1)';

/** Chat memory must live outside the worker process in queue mode: Redis, database 1. */
async function ensureRedisCredential(d) {
  return withLock('redis-credential', async () => {
    if (redisCredId) return redisCredId;
    const list = await n8n.api('GET', '/credentials', undefined, { d });
    const found = (list.data ?? []).find((c) => c.name === REDIS_CRED);
    const data = { host: process.env.REDIS_HOST || 'redis', port: 6379, password: process.env.REDIS_PASSWORD || '', database: 1, ssl: false };
    redisCredId = found
      ? (await n8n.api('PATCH', `/credentials/${found.id}`, { name: REDIS_CRED, type: 'redis', data }, { d }), found.id)
      : (await n8n.api('POST', '/credentials', { name: REDIS_CRED, type: 'redis', data }, { d })).id;
    return redisCredId;
  });
}
async function ensureModelCredential(d) {
  return withLock('llm-credential', async () => {
    if (credId) return credId;
    const list = await n8n.api('GET', '/credentials', undefined, { d });
    const found = (list.data ?? []).find((c) => c.name === CRED_NAME);
    const data = { apiKey: 'not-a-real-key', url: LLM_URL, header: false };
    credId = found
      ? (await n8n.api('PATCH', `/credentials/${found.id}`, { name: CRED_NAME, type: 'openAiApi', data }, { d }), found.id)
      : (await n8n.api('POST', '/credentials', { name: CRED_NAME, type: 'openAiApi', data }, { d })).id;
    return credId;
  });
}

const ORDER_TOOL = `// The agent passes the order id it extracted as "query"
const orders = {
  'A-100': { status: 'shipped', carrier: 'DHL', eta: '2026-12-09' },
  'A-101': { status: 'packing', carrier: null, eta: '2026-12-11' },
};
const o = orders[String(query).trim()];
return o ? \`Order \${query} is \${o.status}\${o.carrier ? ' via ' + o.carrier : ''}, ETA \${o.eta}\` : \`No order \${query}\`;`;

const agentWf = (cred, redisCred = null) => workflow(redisCred ? 'AI Agent with tools and memory' : 'AI Agent without memory', [
  webhookNode(redisCred ? 'lab-agent' : 'lab-agent-nomemory'),
  node('AI Agent', `${LC}.agent`, {
    promptType: 'define',
    text: '={{ $json.body.question }}',
    options: {
      systemMessage: '=You are the order desk assistant. Use tools for maths and order status. [lab-session: {{ $json.body.sessionId }}]',
      maxIterations: 5,
      returnIntermediateSteps: true,
    },
  }, { v: 2.2 }),
  node('Chat model', `${LC}.lmChatOpenAi`, {
    model: { __rl: true, value: 'lab-scripted-model', mode: 'id' },
    options: { baseURL: LLM_URL, temperature: 0 },
  }, { v: 1.2, extra: { credentials: { openAiApi: { id: cred, name: CRED_NAME } } } }),
  node('Calculator', `${LC}.toolCalculator`, {}),
  node('order_lookup', `${LC}.toolCode`, {
    description: 'Look up the status of an order by its id, e.g. A-100. Input: the order id.',
    language: 'javaScript', jsCode: ORDER_TOOL,
  }, { v: 1.3 }),
  ...(redisCred ? [node('Redis Chat Memory', `${LC}.memoryRedisChat`, {
    sessionIdType: 'customKey', sessionKey: '={{ $json.body.sessionId }}', sessionTTL: 3600, contextWindowLength: 6,
  }, { v: 1.5, extra: { credentials: { redis: { id: redisCred, name: REDIS_CRED } } } })] : []),
], [
  ['Webhook', 'AI Agent'],
  ['Chat model', 'AI Agent', 0, 'ai_languageModel'],
  ['Calculator', 'AI Agent', 0, 'ai_tool'],
  ['order_lookup', 'AI Agent', 0, 'ai_tool'],
  ...(redisCred ? [['Redis Chat Memory', 'AI Agent', 0, 'ai_memory']] : []),
]);

router.post('/ai-agent', demo('ai-agent', async (req, d) => {
  const question = text(req.query.question, 'What is 17% of 240, and where is order A-100?', 160);
  const cred = await ensureModelCredential(d);
  const redisCred = await ensureRedisCredential(d);
  const sessionId = `s-${randomUUID().slice(0, 8)}`;
  const turns = [];
  for (const q of [question, 'What did I ask you before?']) {
    const r = await runWebhook(d, agentWf(cred, redisCred), 'lab-agent', { body: { question: q, sessionId }, timeoutMs: 30000 });
    turns.push({ question: q, answer: r.response.body?.output ?? r.response.body, steps: r.response.body?.intermediateSteps ?? [], execution: r.summary });
  }
  const calls = llmRequestsFor(sessionId);
  const toolCalls = calls.flatMap((c) => c.toolCalls);
  const toolRuns = turns[0].execution.runs.filter((r) => ['Calculator', 'order_lookup'].includes(r.node));
  d.check('The agent asked the model, which chose tools to call', toolCalls.length >= 1, toolCalls.map((t) => `${t.name}(${t.arguments})`).join(', ') || 'no tool calls');
  d.check('n8n ran the tool sub-nodes and fed results back to the model', toolRuns.length >= 1 && calls.some((c) => c.messages.some((m) => m.role === 'tool')),
    toolRuns.map((r) => r.node).join(', '));
  d.check('The final answer used the tool results', /40\.8/.test(String(turns[0].answer)) || /shipped/.test(String(turns[0].answer)), String(turns[0].answer).slice(0, 160));
  d.check('Redis Chat Memory replayed turn 1 into turn 2, whichever worker ran it', String(turns[1].answer).includes(question.slice(0, 20)), String(turns[1].answer).slice(0, 160));
  if (flag(req.query.mistake)) {
    const s2 = `s-${randomUUID().slice(0, 8)}`;
    const answers = [];
    for (const q of [question, 'What did I ask you before?']) {
      const r = await runWebhook(d, agentWf(cred, null), 'lab-agent-nomemory', { body: { question: q, sessionId: s2 }, timeoutMs: 30000 });
      answers.push(r.response.body?.output ?? r.response.body);
    }
    d.check('Wrong: without a memory node each webhook call starts a fresh conversation', !String(answers[1]).includes(question.slice(0, 20)), String(answers[1]).slice(0, 160));
    d.data.mistake = { answers };
  }
  Object.assign(d.data, {
    sessionId, turns,
    modelCalls: calls.map((c) => ({ messages: c.messages, tools: c.tools, reply: c.reply, toolCalls: c.toolCalls })),
  });
}));

// ---------------------------------------------------------------- MCP server
const MCP_PATH = 'lab-mcp';
const mcpWf = workflow('MCP server: order tools', [
  node('MCP Server Trigger', `${LC}.mcpTrigger`, { path: MCP_PATH }, { v: 2 }),
  node('Calculator', `${LC}.toolCalculator`, {}),
  node('order_lookup', `${LC}.toolCode`, {
    description: 'Look up the status of an order by its id, e.g. A-100.',
    language: 'javaScript', jsCode: ORDER_TOOL,
  }, { v: 1.3 }),
], [['Calculator', 'MCP Server Trigger', 0, 'ai_tool'], ['order_lookup', 'MCP Server Trigger', 0, 'ai_tool']]);

/** One JSON-RPC call over MCP's Streamable HTTP transport (the reply may come as JSON or SSE). */
async function mcp(d, method, params, session, id) {
  const t0 = performance.now();
  const res = await fetch(`${N8N_URL}/mcp/${MCP_PATH}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json', accept: 'application/json, text/event-stream',
      ...(session ? { 'mcp-session-id': session } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', method, params, ...(id !== undefined ? { id } : {}) }),
  });
  const raw = await res.text();
  d.command(`POST /mcp/${MCP_PATH}  {"method":"${method}"}  -> ${res.status} (${Math.round(performance.now() - t0)} ms)`);
  let body = null;
  if (raw.trim().startsWith('{')) body = JSON.parse(raw);
  else {
    const line = raw.split('\n').find((l) => l.startsWith('data:'));
    body = line ? JSON.parse(line.slice(5)) : null;
  }
  return { status: res.status, body, session: res.headers.get('mcp-session-id') ?? session };
}

router.post('/mcp-server', demo('mcp-server', async (req, d) => {
  const orderId = /^[A-Z]-\d{3}$/.test(String(req.query.order)) ? String(req.query.order) : 'A-100';
  await ensureWorkflow(mcpWf, { d });
  // Like webhooks, the MCP endpoint goes live a moment after publishing
  let init;
  for (let i = 0; i < 80; i++) {
    init = await mcp(i === 0 ? d : { command() {} }, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'visual-lab', version: '1.0' } }, null, 1);
    if (init.status !== 404) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  const session = init.session;
  await mcp(d, 'notifications/initialized', {}, session);
  const list = await mcp(d, 'tools/list', {}, session, 2);
  const tools = list.body?.result?.tools ?? [];
  const lookupName = tools.find((t) => /order/i.test(t.name))?.name ?? 'order_lookup';
  const call1 = await mcp(d, 'tools/call', { name: lookupName, arguments: { input: orderId } }, session, 3);
  const calcName = tools.find((t) => /calc/i.test(t.name))?.name ?? 'calculator';
  const call2 = await mcp(d, 'tools/call', { name: calcName, arguments: { input: '1999 * 0.85' } }, session, 4);
  const textOf = (r) => (r.body?.result?.content ?? []).map((c) => c.text).join(' ');
  d.check('initialize negotiated a session with n8n\'s MCP Server Trigger', init.status === 200 && Boolean(init.body?.result?.serverInfo), `${init.body?.result?.serverInfo?.name ?? '?'} · protocol ${init.body?.result?.protocolVersion ?? '?'}`);
  d.check('tools/list exposed the tool sub-nodes as MCP tools', tools.length === 2, tools.map((t) => t.name).join(', '));
  d.check('tools/call ran the Code tool inside n8n', /shipped|packing|No order/.test(textOf(call1)), textOf(call1).slice(0, 140));
  d.check('tools/call ran the Calculator tool', Math.abs(Number(textOf(call2)) - 1699.15) < 1e-6, textOf(call2));
  Object.assign(d.data, {
    endpoint: `/mcp/${MCP_PATH}`, session: session ? `${session.slice(0, 8)}…` : null,
    serverInfo: init.body?.result?.serverInfo ?? null, protocolVersion: init.body?.result?.protocolVersion ?? null,
    tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })),
    calls: [{ tool: lookupName, arguments: { input: orderId }, result: textOf(call1) }, { tool: calcName, arguments: { input: '1999 * 0.85' }, result: textOf(call2) }],
  });
}));

export const ROUTES = [
  ['POST', '/api/demos/ai-agent'],
  ['POST', '/api/demos/mcp-server'],
];
export { outputOf };
