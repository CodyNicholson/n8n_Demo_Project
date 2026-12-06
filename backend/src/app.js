// n8n Visual Lab API. One endpoint per feature under /api/demos/*, each returning a DemoResult.
// The demos drive a real n8n instance (queue mode) through its Public API and webhooks.
import express from 'express';
import { n8n, N8N_URL } from './n8n/client.js';
import * as basics from './demos/basics.js';
import * as flow from './demos/flow.js';
import * as code from './demos/code.js';
import * as errors from './demos/errors.js';
import * as ai from './demos/ai.js';
import * as platform from './demos/platform.js';
import * as ops from './demos/ops.js';
import * as mistakes from './demos/mistakes.js';

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '256kb' }));

// The site is public: a simple per-IP budget for demo runs (each one starts real executions)
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = Number(process.env.DEMO_RUNS_PER_MINUTE || 90);
const hits = new Map();
app.use('/api/demos', (req, res, next) => {
  const ip = req.ip ?? 'unknown';
  const now = Date.now();
  const entry = hits.get(ip);
  if (!entry || now - entry.start > WINDOW_MS) hits.set(ip, { start: now, count: 1 });
  else if (++entry.count > MAX_PER_WINDOW) return res.status(429).json({ error: 'Too many demo runs from this address; wait a minute.' });
  if (hits.size > 5000) hits.clear();
  next();
});

app.get('/api/health', async (req, res) => {
  try {
    const ready = await fetch(`${N8N_URL}/healthz/readiness`);
    if (!ready.ok) throw new Error(`n8n readiness ${ready.status}`);
    await n8n.init();
    res.json({ status: 'ok', n8n: 'ready' });
  } catch (err) {
    res.status(503).json({ status: 'starting', error: err.message });
  }
});

const MODULES = [basics, flow, code, errors, ai, platform, ops, mistakes];
for (const m of MODULES) {
  if (m.mockRouter) app.use('/api/mock', m.mockRouter);
  app.use('/api/demos', m.router);
}

// Every demo is listed here so the test suite can run them all, like the UI's "Run all demos"
export const DEMO_ROUTES = MODULES.flatMap((m) => m.ROUTES);

app.use('/api', (req, res) => res.status(404).json({ error: `No route ${req.method} ${req.path}` }));

app.use((err, req, res, next) => {
  res.status(err.status && err.status < 500 ? err.status : 500).json({ error: err.message });
});
