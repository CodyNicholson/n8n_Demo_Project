import { webhookFlow, run, wrong } from './shared.js';

const C = 'AI';

export const AI = [
  {
    id: 'ai-agent',
    category: C,
    title: 'AI Agent with tools and memory',
    tagline: 'A chat model decides which tools to call; n8n runs them and remembers the chat',
    description: [
      'The AI Agent node runs a loop: it sends the question and the tool list to a chat model, the model asks for tool calls, n8n runs those tool sub-nodes, feeds the results back, and repeats until the model answers. Sub-nodes hang below the agent: one model, any number of tools, and an optional memory.',
      'Here the tools are the built-in Calculator and a Code tool that looks up orders. Memory is Redis Chat Memory keyed by a session id, so a second question can refer to the first. In queue mode memory must live outside the worker: the next message may run on the other worker.',
      'The model is a small scripted OpenAI-compatible endpoint in the lab backend, so the demo needs no API key. Everything on the n8n side (agent loop, tool calls, memory) is real. "Do it wrong" asks the same two questions with no memory node.',
    ],
    keyApis: ['AI Agent (Tools Agent)', 'OpenAI Chat Model (baseURL)', 'Calculator tool', 'Code tool', 'Redis Chat Memory', 'sessionKey'],
    useCases: ['Support bots that look things up', 'Internal assistants over your APIs', 'Triage and routing with an LLM'],
    snippet: {
      lang: 'json', name: 'sub-node connections',
      code: `"Chat model":        { "ai_languageModel": [[{ "node": "AI Agent" }]] },
"Calculator":        { "ai_tool":          [[{ "node": "AI Agent" }]] },
"order_lookup":      { "ai_tool":          [[{ "node": "AI Agent" }]] },
"Redis Chat Memory": { "ai_memory":        [[{ "node": "AI Agent" }]] }

// Redis Chat Memory
{ "sessionIdType": "customKey", "sessionKey": "={{ $json.body.sessionId }}",
  "contextWindowLength": 6, "sessionTTL": 3600 }`,
    },
    inputs: [{ name: 'question', label: 'First question', type: 'text', default: 'What is 17% of 240, and where is order A-100?' }],
    flow: webhookFlow('ai-agent', 'lab-agent', {
      ext: 'POST /llm/v1/chat/completions (scripted model)',
      extra: [
        ['worker', 'redis', 'load chat history (db 1)'],
        ['worker', 'runner', 'order_lookup Code tool'],
        ['worker', 'ext', 'tool results → final answer'],
        ['worker', 'redis', 'save the new turn'],
      ],
    }),
    actions: [
      run('ai-agent', 'Ask two questions', (i) => ({ question: i.question })),
      wrong('ai-agent', 'Ask without memory', (i) => ({ question: i.question })),
    ],
    pitfalls: [
      {
        mistake: 'No memory, or Simple Memory in queue mode',
        symptom: 'The agent forgets the previous message ("No tool needed for \\"What did I ask you before?\\"."), and Simple Memory shows the notice "not compatible with Queue Mode"',
        why: 'Simple Memory lives in the worker\'s RAM. In queue mode the next message can run on another worker, so the history is missing.',
        fix: 'Use Redis Chat Memory or Postgres Chat Memory with a session key from the request.',
        avoid: 'Pick an external memory from the start if you might ever scale out.',
        reproduce: 'mistake',
      },
      {
        mistake: 'Vague tool descriptions',
        symptom: 'The model never calls the tool, or calls it with the wrong input',
        why: 'The model chooses tools only from their name and description.',
        fix: 'Describe what the tool does and the exact input it expects ("Input: the order id, e.g. A-100").',
        avoid: 'Write tool descriptions for the model, and test with real questions.',
      },
      {
        mistake: 'No iteration limit',
        symptom: 'Agent stopped due to max iterations.',
        why: 'A model that keeps calling tools runs until maxIterations, spending tokens on every round.',
        fix: 'Set Max Iterations to what the task needs and improve the prompt or tools.',
        avoid: 'Keep maxIterations low and log intermediate steps while testing.',
      },
    ],
    visual: 'ai-agent',
  },
  {
    id: 'mcp-server',
    category: C,
    title: 'n8n as an MCP server',
    tagline: 'Expose n8n tools to Claude, Cursor or any MCP client',
    description: [
      'The MCP Server Trigger turns a workflow into a Model Context Protocol server. Every tool sub-node attached to it becomes a tool that MCP clients can list and call. The endpoint speaks Streamable HTTP at /mcp/<path>.',
      'The lab acts as the MCP client: it sends initialize, then tools/list, then two tools/call requests as JSON-RPC. The order lookup is a Code tool that runs inside n8n; the calculator is n8n\'s built-in one.',
      'Pick an order id and watch the JSON-RPC conversation.',
    ],
    keyApis: ['MCP Server Trigger', '/mcp/<path>', 'initialize', 'tools/list', 'tools/call', 'Mcp-Session-Id'],
    useCases: ['Give an AI assistant safe access to your systems', 'Reuse n8n integrations from an IDE agent'],
    snippet: {
      lang: 'bash', name: 'JSON-RPC over Streamable HTTP',
      code: `POST /mcp/lab-mcp   Accept: application/json, text/event-stream
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18",
 "capabilities":{},"clientInfo":{"name":"lab","version":"1"}}}
# → Mcp-Session-Id: … ; then, with that header:
{"jsonrpc":"2.0","id":2,"method":"tools/list"}
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"order_lookup","arguments":{"input":"A-100"}}}`,
    },
    inputs: [{ name: 'order', label: 'Order id', type: 'select', options: ['A-100', 'A-101', 'B-200'], default: 'A-100' }],
    flow: [
      ['ui', 'api', 'POST /api/demos/mcp-server'],
      ['api', 'main', 'publish the MCP Server Trigger workflow'],
      ['api', 'main', 'POST /mcp/lab-mcp initialize'],
      ['api', 'main', 'tools/list'],
      ['api', 'main', 'tools/call order_lookup'],
      ['main', 'runner', 'run the Code tool'],
      ['api', 'main', 'tools/call Calculator'],
      ['api', 'ui', 'DemoResult'],
    ],
    actions: [run('mcp-server', 'Connect and call tools', (i) => ({ order: i.order }))],
    pitfalls: [
      {
        mistake: 'Calling the MCP endpoint right after publishing, or with the test URL',
        symptom: 'HTTP 404 on /mcp/<path> (or /mcp-test/<path> when the editor is not listening)',
        why: 'Like webhooks, the production MCP endpoint exists only for a published workflow, and registration takes a moment in queue mode.',
        fix: 'Publish the workflow, use /mcp/<path>, and retry initialize briefly after publishing.',
        avoid: 'Point clients at the production URL and add authentication on the trigger.',
      },
      {
        mistake: 'Running the MCP trigger behind a proxy that buffers responses',
        symptom: 'Clients hang waiting for the first message, then time out',
        why: 'Streamable HTTP and SSE need unbuffered responses.',
        fix: 'Turn off proxy buffering for /mcp/ (nginx: proxy_buffering off; gzip off).',
        avoid: 'Test MCP through the same proxy your clients use.',
      },
    ],
    visual: 'mcp-server',
  },
];
