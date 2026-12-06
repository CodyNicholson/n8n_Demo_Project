// Common mistakes, reproduced for real next to their fixes: broken item linking (paired items)
// and an action node that fires once per item when it should fire once.
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { demo, clamp } from '../lab.js';
import { node, workflow } from '../n8n/workflows.js';
import { webhookNode, codeNode, setNode, runWebhook } from '../n8n/run.js';
import { outputOf } from '../n8n/execution.js';
import { callsFor } from '../mock.js';

export const router = Router();
const BACKEND = (process.env.BACKEND_INTERNAL_URL || 'http://backend:8000').replace(/\/$/, '');

// ---------------------------------------------------------------- paired items
const DEDUPE_WRONG = `// Wrong: builds brand-new items and drops the link to the input items
const seen = new Set();
const out = [];
for (const item of $input.all()) {
  if (seen.has(item.json.email)) continue;
  seen.add(item.json.email);
  out.push({ json: { email: item.json.email } });
}
return out;`;

const DEDUPE_RIGHT = `// Right: say which input item each output came from
const seen = new Set();
const out = [];
$input.all().forEach((item, index) => {
  if (seen.has(item.json.email)) return;
  seen.add(item.json.email);
  out.push({ json: { email: item.json.email }, pairedItem: { item: index } });
});
return out;`;

const pairedWf = (right) => workflow(right ? 'Paired items (fixed)' : 'Paired items (broken)', [
  webhookNode(right ? 'lab-paired-right' : 'lab-paired-wrong', { responseData: 'allEntries' }),
  node('Split Out', 'splitOut', { fieldToSplitOut: 'body.signups', options: {} }),
  codeNode('Dedupe emails', right ? DEDUPE_RIGHT : DEDUPE_WRONG),
  setNode('Welcome', {
    email: '={{ $json.email }}',
    // Reaches back past the Code node to the matching Split Out item
    plan: '={{ $("Split Out").item.json.plan }}',
  }),
], [['Webhook', 'Split Out'], ['Split Out', 'Dedupe emails'], ['Dedupe emails', 'Welcome']]);

router.post('/paired-items', demo('paired-items', async (req, d) => {
  const signups = [
    { email: 'ana@example.com', plan: 'pro' }, { email: 'bo@example.com', plan: 'free' },
    { email: 'ana@example.com', plan: 'pro' }, { email: 'cy@example.com', plan: 'team' },
  ];
  const wrong = await runWebhook(d, pairedWf(false), 'lab-paired-wrong', { body: { signups } });
  const right = await runWebhook(d, pairedWf(true), 'lab-paired-right', { body: { signups } });
  const welcomed = outputOf(right.exec, 'Welcome');
  d.check('Wrong: $("Split Out").item cannot find the matching item, so the run fails', wrong.summary.status === 'error', wrong.summary.error);
  d.check('Right: with pairedItem set, the expression resolves for every item', right.summary.status === 'success' && welcomed.length === 3, `${welcomed.length} welcomes`);
  d.check('Each output got the plan of the input item it came from', welcomed.map((w) => w.plan).join(',') === 'pro,free,team', welcomed.map((w) => `${w.email.split('@')[0]}:${w.plan}`).join(' '));
  Object.assign(d.data, { signups, code: { wrong: DEDUPE_WRONG, right: DEDUPE_RIGHT }, wrong: wrong.summary, right: right.summary, welcomed });
}));

// ---------------------------------------------------------------- runs once per item
const fanWf = (fixed) => workflow(fixed ? 'Notify once (Aggregate first)' : 'Notify per item (mistake)', [
  webhookNode(fixed ? 'lab-fanout-fixed' : 'lab-fanout-wrong', { mode: 'onReceived' }),
  node('Split Out', 'splitOut', { fieldToSplitOut: 'body.alerts', options: {} }),
  ...(fixed ? [node('Aggregate', 'aggregate', { aggregate: 'aggregateAllItemData', destinationFieldName: 'alerts', options: {} })] : []),
  node('Post to Slack', 'httpRequest', {
    method: 'POST', url: `=${BACKEND}/api/mock/notify?key={{ $("Webhook").first().json.body.key }}`,
    sendBody: true, specifyBody: 'json',
    jsonBody: fixed ? '={{ JSON.stringify({ text: $json.alerts.length + " alerts", alerts: $json.alerts }) }}' : '={{ JSON.stringify({ text: $json.message }) }}',
    options: {},
  }, { v: 4.2 }),
], fixed
  ? [['Webhook', 'Split Out'], ['Split Out', 'Aggregate'], ['Aggregate', 'Post to Slack']]
  : [['Webhook', 'Split Out'], ['Split Out', 'Post to Slack']]);

router.post('/once-per-item', demo('once-per-item', async (req, d) => {
  const n = clamp(req.query.alerts ?? 6, 2, 12);
  const alerts = Array.from({ length: n }, (_, i) => ({ message: `Disk ${70 + i * 3}% on db-${i + 1}` }));
  const kWrong = randomUUID();
  const kRight = randomUUID();
  const wrong = await runWebhook(d, fanWf(false), 'lab-fanout-wrong', { body: { alerts, key: kWrong } });
  const right = await runWebhook(d, fanWf(true), 'lab-fanout-fixed', { body: { alerts, key: kRight } });
  const wrongCalls = callsFor(`notify:${kWrong}`);
  const rightCalls = callsFor(`notify:${kRight}`);
  d.check(`Wrong: the HTTP Request node ran once per item and sent ${n} messages`, wrongCalls.count === n, `${wrongCalls.count} POSTs`);
  d.check('Right: Aggregate folded the items into one, so one message went out', rightCalls.count === 1, `${rightCalls.count} POST`);
  d.check('The single message still carried every alert', rightCalls.bodies[0]?.alerts?.length === n, rightCalls.bodies[0]?.text);
  Object.assign(d.data, {
    alerts, wrong: { calls: wrongCalls.count, bodies: wrongCalls.bodies.slice(0, 12), execution: wrong.summary },
    right: { calls: rightCalls.count, bodies: rightCalls.bodies.slice(0, 1), execution: right.summary },
  });
}));

export const ROUTES = [
  ['POST', '/api/demos/paired-items'],
  ['POST', '/api/demos/once-per-item'],
];
