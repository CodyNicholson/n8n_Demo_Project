// Small HTTP APIs that the lab's n8n workflows call (from the workers, over backend-net), so the
// HTTP Request, credential, retry and AI demos have a real server on the other end.
// Every counter is bounded and expires, because these routes are reachable from the public site.
import { Router } from 'express';
import { randomBytes } from 'node:crypto';

export const mockRouter = Router();

const PRODUCTS = Array.from({ length: 23 }, (_, i) => ({
  id: i + 1,
  name: ['Kettle', 'Mug', 'Teapot', 'Filter', 'Grinder', 'Scale', 'Beans', 'Tray'][i % 8] + ` #${i + 1}`,
  price: 5 + ((i * 13) % 40),
}));

// Paginated catalogue: ?page=1..n, 5 per page; nextPage is null on the last page
mockRouter.get('/products', (req, res) => {
  const size = 5;
  const page = Math.max(1, Math.min(10, Number(req.query.page) || 1));
  const items = PRODUCTS.slice((page - 1) * size, page * size);
  const last = page * size >= PRODUCTS.length;
  res.json({ page, items, nextPage: last ? null : page + 1, total: PRODUCTS.length });
});

// Calls seen per key, for the flaky / notify endpoints (bounded, 10 min TTL)
const calls = new Map();
const bump = (key, body) => {
  const now = Date.now();
  if (calls.size > 2000) {
    for (const [k, v] of calls) if (now - v.first > 600_000) calls.delete(k);
    if (calls.size > 2000) calls.clear();
  }
  const entry = calls.get(key) ?? { count: 0, first: now, times: [], bodies: [] };
  entry.count++;
  if (entry.times.length < 50) entry.times.push(now);
  if (body !== undefined && entry.bodies.length < 20) entry.bodies.push(JSON.parse(JSON.stringify(body).slice(0, 4000) || 'null'));
  calls.set(key, entry);
  return entry;
};
export const callsFor = (key) => calls.get(key) ?? { count: 0, times: [], bodies: [] };

// Fails with 503 for the first `failTimes` calls per key, then answers 200
mockRouter.get('/flaky', (req, res) => {
  const key = String(req.query.key ?? 'default').slice(0, 64);
  const failTimes = Math.max(0, Math.min(5, Number(req.query.failTimes) || 0));
  const entry = bump(`flaky:${key}`);
  if (entry.count <= failTimes) return res.status(503).json({ error: 'Service temporarily unavailable', attempt: entry.count });
  res.json({ ok: true, attempt: entry.count });
});

// Counts calls (the "runs once per item" mistake sends one notification per item)
mockRouter.post('/notify', (req, res) => {
  const key = String(req.query.key ?? 'default').slice(0, 64);
  const entry = bump(`notify:${key}`, req.body ?? null);
  res.json({ delivered: true, call: entry.count });
});

// Where the lab's error workflow posts its alerts
mockRouter.post('/alerts', (req, res) => {
  const key = String(req.query.key ?? 'default').slice(0, 64);
  bump(`alerts:${key}`, req.body ?? null);
  res.json({ received: true });
});

// An API protected by a header the n8n credential supplies. The secret is generated per backend
// process and pushed into the n8n credential; it never leaves the server.
export const API_SECRET = randomBytes(18).toString('hex');
mockRouter.get('/secure/orders', (req, res) => {
  if (req.get('x-api-key') !== API_SECRET) return res.status(401).json({ message: 'Missing or invalid X-Api-Key' });
  res.json({ orders: [{ id: 'A-100', total: 42 }, { id: 'A-101', total: 17 }], authenticatedAs: 'n8n credential "Lab mock API key"' });
});

// ---------------------------------------------------------------------------------------------
// A scripted, OpenAI-compatible chat model. n8n's real AI Agent, tools and memory nodes talk to
// it exactly as they would to api.openai.com (Chat Completions with tool calling), so the agent
// loop is genuine; only the "model" is a deterministic script, so the lab needs no paid API key.
// Every request it receives is kept (bounded) so the UI can show what n8n sent.
// ---------------------------------------------------------------------------------------------
const llmLog = [];
export const llmRequestsFor = (session) => llmLog.filter((r) => r.session === session);

const textOf = (content) => (Array.isArray(content) ? content.map((p) => p.text ?? '').join(' ') : String(content ?? ''));

function plan(messages, tools) {
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  const question = textOf(lastUser?.content);
  const afterUser = messages.slice(messages.lastIndexOf(lastUser) + 1);
  const toolResults = afterUser.filter((m) => m.role === 'tool');
  const names = tools.map((t) => t.function?.name ?? t.name);
  const argName = (name) => {
    const t = tools.find((x) => (x.function?.name ?? x.name) === name);
    return Object.keys(t?.function?.parameters?.properties ?? { input: 1 })[0] ?? 'input';
  };
  if (toolResults.length) {
    const parts = toolResults.map((m) => textOf(m.content));
    return { content: `Here is what I found: ${parts.join(' | ')}.` };
  }
  const calls = [];
  const pct = question.match(/(\d+(?:\.\d+)?)\s*%\s*of\s*(\d+(?:\.\d+)?)/i);
  const expr = question.match(/(\d+(?:\.\d+)?\s*[-+*/x]\s*\d+(?:\.\d+)?(?:\s*[-+*/x]\s*\d+(?:\.\d+)?)*)/);
  const calc = names.find((n) => /calc/i.test(n));
  if (calc && (pct || expr)) {
    const input = pct ? `${pct[1]} / 100 * ${pct[2]}` : expr[1].replace(/x/g, '*');
    calls.push({ name: calc, args: { [argName(calc)]: input } });
  }
  const order = question.match(/\b([A-Z]-\d{3})\b/);
  const lookup = names.find((n) => /order/i.test(n));
  if (lookup && order) calls.push({ name: lookup, args: { [argName(lookup)]: order[1] } });
  if (calls.length) return { calls };
  const earlier = messages.filter((m) => m.role === 'user' && m !== lastUser).map((m) => textOf(m.content));
  if (/before|earlier|previous|last time/i.test(question) && earlier.length) {
    return { content: `Earlier you asked: "${earlier.at(-1)}".` };
  }
  return { content: earlier.length ? `I remember ${earlier.length} earlier message(s) in this chat. How can I help with "${question}"?` : `No tool needed for "${question}".` };
}

mockRouter.get('/llm/v1/models', (req, res) => res.json({ object: 'list', data: [{ id: 'lab-scripted-model', object: 'model', owned_by: 'visual-lab' }] }));

mockRouter.post('/llm/v1/chat/completions', (req, res) => {
  const body = req.body ?? {};
  const messages = Array.isArray(body.messages) ? body.messages.slice(-40) : [];
  const tools = Array.isArray(body.tools) ? body.tools.slice(0, 20) : [];
  const system = textOf(messages.find((m) => m.role === 'system')?.content);
  const session = system.match(/\[lab-session: ([\w-]{1,64})\]/)?.[1] ?? 'none';
  const decision = plan(messages, tools);
  const id = `chatcmpl-lab-${randomBytes(6).toString('hex')}`;
  const toolCalls = (decision.calls ?? []).map((c, i) => ({
    id: `call_${randomBytes(5).toString('hex')}_${i}`, type: 'function',
    function: { name: c.name, arguments: JSON.stringify(c.args) },
  }));
  llmLog.push({
    session, at: Date.now(), model: body.model, stream: Boolean(body.stream),
    messages: messages.map((m) => ({ role: m.role, content: textOf(m.content).slice(0, 300), toolCalls: (m.tool_calls ?? []).map((t) => t.function?.name) })),
    tools: tools.map((t) => t.function?.name ?? t.name),
    reply: decision.content ?? null, toolCalls: toolCalls.map((t) => ({ name: t.function.name, arguments: t.function.arguments })),
  });
  if (llmLog.length > 200) llmLog.splice(0, llmLog.length - 200);
  const message = { role: 'assistant', content: decision.content ?? null, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) };
  const finish = toolCalls.length ? 'tool_calls' : 'stop';
  const usage = { prompt_tokens: JSON.stringify(messages).length >> 2, completion_tokens: 12, total_tokens: (JSON.stringify(messages).length >> 2) + 12 };
  if (!body.stream) {
    return res.json({ id, object: 'chat.completion', created: Math.floor(Date.now() / 1000), model: body.model ?? 'lab-scripted-model', choices: [{ index: 0, message, finish_reason: finish }], usage });
  }
  res.setHeader('content-type', 'text/event-stream');
  const chunk = (delta, finishReason = null, extra = {}) =>
    res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model: body.model ?? 'lab-scripted-model', choices: [{ index: 0, delta, finish_reason: finishReason }], ...extra })}\n\n`);
  chunk({ role: 'assistant', content: decision.content ?? '' });
  if (toolCalls.length) chunk({ tool_calls: toolCalls.map((t, index) => ({ index, ...t })) });
  chunk({}, finish);
  if (body.stream_options?.include_usage) res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', choices: [], usage })}\n\n`);
  res.write('data: [DONE]\n\n');
  res.end();
});
