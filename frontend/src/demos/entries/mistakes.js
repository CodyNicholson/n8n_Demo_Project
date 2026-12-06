import { webhookFlow, run } from './shared.js';

const C = 'Common mistakes';

export const MISTAKES = [
  {
    id: 'paired-items',
    category: C,
    title: 'Paired items lost in a Code node',
    tagline: 'Why $("Node").item suddenly cannot find its item',
    description: [
      'n8n remembers which input item each output item came from (pairedItem). That link is what lets an expression like $("Split Out").item.json.plan reach back past several nodes to the matching item.',
      'Built-in nodes keep the link for you. A Code node that builds brand-new items does not, unless you set pairedItem yourself. Here a Code node removes duplicate emails; the next node reaches back for each signup\'s plan.',
      'The broken version fails with the real n8n error. The fixed version sets pairedItem: { item: index } and every welcome gets the right plan.',
    ],
    keyApis: ['pairedItem', '$("Node").item', '.first() / .all()', 'Code node'],
    useCases: ['Any workflow that reaches back past a Code node'],
    snippet: {
      lang: 'js', name: 'Dedupe emails (fixed)',
      code: `const seen = new Set();
const out = [];
$input.all().forEach((item, index) => {
  if (seen.has(item.json.email)) return;
  seen.add(item.json.email);
  out.push({ json: { email: item.json.email }, pairedItem: { item: index } });
});
return out;`,
    },
    inputs: [],
    flow: webhookFlow('paired-items', 'lab-paired-{wrong|right}', { runner: true }),
    actions: [run('paired-items', 'Run both versions')],
    pitfalls: [
      {
        mistake: 'Building new items in a Code node without pairedItem',
        symptom: "Paired item data for item from node 'Dedupe emails' is unavailable. Ensure 'Dedupe emails' is providing the required output.",
        why: 'The new items have no link to their inputs, so .item cannot find the matching item further back.',
        fix: 'Return pairedItem: { item: <input index> } with every output item.',
        avoid: 'Spread the input item ({ ...item }) or set pairedItem whenever a Code node creates items.',
        lang: 'js',
        wrongCode: 'out.push({ json: { email: item.json.email } });',
        rightCode: 'out.push({ json: { email: item.json.email }, pairedItem: { item: index } });',
        reproduce: 'run',
      },
    ],
    visual: 'paired-items',
  },
  {
    id: 'once-per-item',
    category: C,
    title: 'One message per item',
    tagline: 'Six alerts became six Slack posts. One Aggregate makes it one.',
    description: [
      'Nodes run once per item. That is what you want for "send each customer an email" and exactly wrong for "post a summary". After Split Out, the HTTP Request node below runs for every alert.',
      'Both workflows post to a mock Slack endpoint that counts the calls. The broken one sends one POST per alert. The fixed one puts Aggregate in front, so the HTTP node receives one item holding every alert and posts once.',
    ],
    keyApis: ['Aggregate', 'Summarize', 'Execute Once (node setting)', 'Split Out'],
    useCases: ['Daily digests', 'One alert for many errors', 'Batch API calls'],
    snippet: {
      lang: 'json', name: 'the fix',
      code: `Webhook → Split Out → Aggregate → Post to Slack

// Aggregate
{ "aggregate": "aggregateAllItemData", "destinationFieldName": "alerts" }
// Post to Slack body
"={{ JSON.stringify({ text: $json.alerts.length + ' alerts', alerts: $json.alerts }) }}"`,
    },
    inputs: [{ name: 'alerts', label: 'Alerts (2–12)', type: 'number', min: 2, max: 12, default: 6 }],
    flow: webhookFlow('once-per-item', 'lab-fanout-{wrong|fixed}', { ext: 'POST /api/mock/notify (×N, then ×1)' }),
    actions: [run('once-per-item', 'Send the alerts', (i) => ({ alerts: i.alerts }))],
    pitfalls: [
      {
        mistake: 'An action node after a node that produced many items',
        symptom: 'One message, email or API call per item instead of one in total',
        why: 'Every node runs its operation once per input item.',
        fix: 'Aggregate or Summarize the items first, or turn on "Execute Once" in the node settings.',
        avoid: 'Before every action node, read the item count on the incoming wire.',
        reproduce: 'run',
      },
    ],
    visual: 'once-per-item',
  },
];
