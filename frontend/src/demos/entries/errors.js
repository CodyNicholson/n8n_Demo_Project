import { webhookFlow, run, wrong } from './shared.js';

const C = 'Errors and reliability';

export const ERRORS = [
  {
    id: 'error-handling',
    category: C,
    title: 'Node error handling',
    tagline: 'Stop, continue with an error output, or pass the error on',
    description: [
      'Every node has an "On Error" setting. "Stop Workflow" (the default) fails the whole execution at the first bad item. "Continue (using error output)" adds a second, red output: good items go one way, failed items the other. "Continue" passes the error on as a normal item with an error field.',
      'The same five payments run through all three settings. Payment p2 has a negative amount, so the Code node throws for it. In the third workflow a Stop and Error node also fails on purpose for payments over 500.',
      'Compare the three canvases: one stops red, one splits, one keeps going.',
    ],
    keyApis: ['onError: stopWorkflow', 'onError: continueErrorOutput', 'onError: continueRegularOutput', 'Stop and Error node'],
    useCases: ['Skip bad records without losing good ones', 'Send failures to a review queue', 'Fail loudly on business rules'],
    snippet: {
      lang: 'js', name: 'Charge payment (Code, once for each item)',
      code: `// node settings: "onError": "continueErrorOutput"
if ($json.amount < 0) {
  throw new Error(\`Invalid amount \${$json.amount} for payment \${$json.id}\`);
}
return { ...$json, charged: true };

// error output → Send to review:  reason = {{ $json.error }}`,
    },
    inputs: [],
    flow: webhookFlow('error-handling', 'lab-errors-{stop|errorOutput|regular}', { runner: true }),
    actions: [run('error-handling', 'Run all three settings')],
    pitfalls: [
      {
        mistake: 'Leaving the default "Stop Workflow" on batch jobs',
        symptom: 'Invalid amount -5 for payment p2 [line 3], and none of the other payments were charged',
        why: 'With the default setting, one bad item fails the node and stops the execution.',
        fix: 'Use "Continue (using error output)" and handle the failed items on the error branch.',
        avoid: 'Decide per node what a bad item should do before going live.',
        reproduce: 'run',
      },
      {
        mistake: 'Using "Continue" and never checking for the error field',
        symptom: 'Failed items flow on as if they were fine, and later nodes write empty or wrong data',
        why: '"Continue (regular output)" turns the error into a normal item with an error field.',
        fix: 'Switch to the error output, or add an IF on {{ $json.error }} right after the node.',
        avoid: 'Prefer the error output: it makes failures visible on the canvas.',
      },
    ],
    visual: 'error-handling',
  },
  {
    id: 'error-workflow',
    category: C,
    title: 'Error workflows',
    tagline: 'One workflow that hears about every failure and alerts someone',
    description: [
      'In a workflow\'s settings you can name an error workflow. When an execution fails, n8n starts that workflow\'s Error Trigger with the failed workflow\'s name, the execution id, the last node and the error message.',
      'Here a "nightly import" fails on purpose at a Stop and Error node. Its error workflow builds an alert and posts it to a mock on-call endpoint. You see both executions: the failure and the alert it caused.',
      '"Do it wrong" points the import at an error workflow that is saved but not published, and n8n skips it.',
    ],
    keyApis: ['settings.errorWorkflow', 'Error Trigger', '$json.execution.error.message', '$json.execution.lastNodeExecuted'],
    useCases: ['Slack or email alerts on failures', 'Open a ticket per failed run', 'Central failure log'],
    snippet: {
      lang: 'json', name: 'the failing workflow and its alert',
      code: `// failing workflow
"settings": { "errorWorkflow": "3tBlSL5owI5VeX8w" }

// error workflow: Error Trigger → Build alert
"workflow":   "={{ $json.workflow.name }}",
"executionId":"={{ $json.execution.id }}",
"failedNode": "={{ $json.execution.lastNodeExecuted }}",
"message":    "={{ $json.execution.error.message }}"`,
    },
    inputs: [{ name: 'rows', label: 'Rows that fail validation', type: 'number', min: 1, max: 99, default: 3 }],
    flow: webhookFlow('error-workflow', 'lab-nightly-import', {
      extra: [['worker', 'worker', 'execution fails → start the error workflow'], ['worker', 'ext', 'POST /api/mock/alerts']],
    }),
    actions: [
      run('error-workflow', 'Fail the import', (i) => ({ rows: i.rows })),
      wrong('error-workflow', 'Use an unpublished error workflow', (i) => ({ rows: i.rows })),
    ],
    pitfalls: [
      {
        mistake: 'An error workflow that is not published',
        symptom: 'No alert arrives. The worker log says: Calling Error Workflow for "…". Workflow "…" is not active and cannot be executed',
        why: 'n8n runs only the published version of an error workflow. A draft is skipped without an execution.',
        fix: 'Publish the error workflow.',
        avoid: 'After you set up alerting, fail a test workflow on purpose and check that the alert arrives.',
        reproduce: 'mistake',
      },
      {
        mistake: 'Expecting the error workflow to run for manual test runs',
        symptom: 'Failures while testing in the editor never trigger an alert',
        why: 'Error workflows run for production executions (triggers, webhooks, schedules), not for manual runs in the editor.',
        fix: 'Test alerting with a published workflow and a real trigger.',
        avoid: 'Keep one shared error workflow and set it on every production workflow.',
      },
    ],
    visual: 'error-workflow',
  },
  {
    id: 'executions-api',
    category: C,
    title: 'Executions and retries',
    tagline: 'Find failed runs and retry them from the node that failed',
    description: [
      'Every production run is saved as an execution (depending on the save settings and pruning). The Public API lists them by workflow and status, returns their full item data, and can retry a failed one.',
      'A retry is a new execution with retryOf pointing at the original, and the original gets retrySuccessId. It starts at the node that failed and reuses the saved output of the nodes before it.',
      'In the demo, the partner API answers 503 the first time. The lab lists the failed run, retries it with loadWorkflow: false (the saved workflow version), and the retry succeeds.',
    ],
    keyApis: ['GET /executions?status=error', 'GET /executions/{id}?includeData=true', 'POST /executions/{id}/retry', 'retryOf / retrySuccessId'],
    useCases: ['Replay runs after an outage', 'Dashboards of failed runs', 'Debug with real input data'],
    snippet: {
      lang: 'bash', name: 'Public API',
      code: `GET  /api/v1/executions?workflowId=…&status=error&limit=5
GET  /api/v1/executions/124?includeData=true
POST /api/v1/executions/124/retry   {"loadWorkflow": false}
# → execution 125, mode "retry", retryOf "124"; 124 now has retrySuccessId "125"`,
    },
    inputs: [],
    flow: [
      ['ui', 'api', 'POST /api/demos/executions-api'],
      ['api', 'main', 'POST /webhook/lab-sync'],
      ['main', 'redis', 'enqueue'],
      ['redis', 'worker', 'run'],
      ['worker', 'ext', 'GET /flaky → 503'],
      ['worker', 'db', 'save execution: error'],
      ['api', 'main', 'GET /api/v1/executions?status=error'],
      ['api', 'main', 'POST /api/v1/executions/{id}/retry'],
      ['main', 'redis', 'enqueue the retry'],
      ['redis', 'worker', 'run from the failed node'],
      ['worker', 'ext', 'GET /flaky → 200'],
      ['worker', 'db', 'save retry: success, link retryOf'],
      ['api', 'ui', 'DemoResult'],
    ],
    actions: [run('executions-api', 'Fail, then retry')],
    pitfalls: [
      {
        mistake: 'Retrying a run that has no saved data',
        symptom: 'The retry fails at once, or nothing shows in the execution list to retry',
        why: 'With EXECUTIONS_DATA_SAVE_ON_ERROR=none (or after pruning) the item data is gone, so n8n has nothing to restart from.',
        fix: 'Re-run the workflow from its trigger instead.',
        avoid: 'Keep failed executions (EXECUTIONS_DATA_SAVE_ON_ERROR=all, the default) and set pruning to cover the time you need to react.',
      },
      {
        mistake: 'Expecting retry to use the workflow you just fixed',
        symptom: 'The retry fails with the same error after you fixed the node',
        why: 'loadWorkflow: false retries with the workflow as it was saved in the execution.',
        fix: 'Retry with loadWorkflow: true ("Retry with currently saved workflow" in the editor).',
        avoid: 'Choose the retry mode on purpose.',
      },
    ],
    visual: 'executions-api',
  },
  {
    id: 'schedule-trigger',
    category: C,
    title: 'Schedule Trigger',
    tagline: 'Run a workflow on a timer, but only once it is published',
    description: [
      'Schedule Trigger starts a workflow every N seconds, minutes or hours, at set times, or on a cron expression. In queue mode the main instance owns the timers and queues each run for a worker.',
      'The lab publishes a heartbeat that fires every 2 seconds, collects the runs, then unpublishes it and checks that no more runs appear. Runs show mode "trigger" in the execution list.',
      '"Do it wrong" saves the same workflow without publishing it, waits, and counts zero runs.',
    ],
    keyApis: ['Schedule Trigger (seconds, minutes, cron)', 'GENERIC_TIMEZONE', 'mode: trigger', 'publish / unpublish'],
    useCases: ['Nightly reports', 'Polling an API', 'Clean-up jobs'],
    snippet: {
      lang: 'json', name: 'Schedule Trigger',
      code: `{ "type": "n8n-nodes-base.scheduleTrigger",
  "parameters": { "rule": { "interval": [{ "field": "seconds", "secondsInterval": 2 }] } } }

// or a cron expression, read in GENERIC_TIMEZONE
{ "rule": { "interval": [{ "field": "cronExpression", "expression": "0 7 * * 1-5" }] } }`,
    },
    inputs: [
      { name: 'seconds', label: 'Every N seconds (2–5)', type: 'number', min: 2, max: 5, default: 2 },
      { name: 'ticks', label: 'Runs to collect (2–4)', type: 'number', min: 2, max: 4, default: 3 },
    ],
    flow: [
      ['ui', 'api', 'POST /api/demos/schedule-trigger'],
      ['api', 'main', 'PUT workflow + POST /publish'],
      ['main', 'main', 'timer fires every N s'],
      ['main', 'redis', 'enqueue a "trigger" execution'],
      ['redis', 'worker', 'run Tick + Report'],
      ['worker', 'db', 'save execution'],
      ['api', 'main', 'GET /executions (poll)'],
      ['api', 'main', 'POST /unpublish, then wait'],
      ['api', 'ui', 'DemoResult'],
    ],
    actions: [
      run('schedule-trigger', 'Publish the schedule', (i) => ({ seconds: i.seconds, ticks: i.ticks })),
      wrong('schedule-trigger', 'Save it without publishing', (i) => ({ seconds: i.seconds, ticks: i.ticks })),
    ],
    pitfalls: [
      {
        mistake: 'Saving a scheduled workflow and waiting for it to run',
        symptom: 'The workflow never runs and there is no error anywhere',
        why: 'Triggers run only for published workflows.',
        fix: 'Publish the workflow.',
        avoid: 'Check the Published badge, and the executions list after the first expected run.',
        reproduce: 'mistake',
      },
      {
        mistake: 'Schedules that fire at the wrong hour',
        symptom: 'A job set for 07:00 runs hours away from 07:00 local time',
        why: 'Schedules use the workflow\'s timezone setting, or GENERIC_TIMEZONE, which defaults to America/New_York; in Docker the container clock is usually UTC.',
        fix: 'Set GENERIC_TIMEZONE (and TZ) on n8n, or set the timezone in the workflow settings.',
        avoid: 'Set the timezone when you install n8n.',
      },
    ],
    visual: 'schedule-trigger',
  },
];
