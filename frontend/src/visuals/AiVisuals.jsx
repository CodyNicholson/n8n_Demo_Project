import React from 'react';
import Canvas from './Canvas.jsx';
import { Block, Compare } from './parts.jsx';
import { Empty } from '../components/common.jsx';

function Chat({ turns }) {
  return (
    <ol className="chat">
      {turns.flatMap((t, i) => [
        <li key={`q${i}`} className="chat-msg chat-user slide-in" style={{ animationDelay: `${i * 500}ms` }}>{t.question}</li>,
        <li key={`a${i}`} className="chat-msg chat-agent slide-in" style={{ animationDelay: `${i * 500 + 250}ms` }}>
          {t.answer}
          {t.steps?.length > 0 && (
            <span className="chat-tools">
              {t.steps.map((s, k) => <code key={k} className="chip chip-code">{s.action?.tool}({JSON.stringify(s.action?.toolInput?.input ?? s.action?.toolInput)})</code>)}
            </span>
          )}
        </li>,
      ])}
    </ol>
  );
}

const ROLE_LABEL = { system: 'system', user: 'user', assistant: 'model asks for tools', tool: 'tool result' };

export function AgentVisual({ result }) {
  if (!result) return <Empty>Press “Ask two questions” to watch the agent call tools, then remember the first question.</Empty>;
  const { turns, modelCalls, mistake } = result.data;
  return (
    <div className="vstack">
      {mistake ? (
        <Compare
          leftTitle="No memory node"
          left={<Chat turns={mistake.answers.map((answer, i) => ({ question: turns[i]?.question, answer }))} />}
          rightTitle="Redis Chat Memory"
          right={<Chat turns={turns} />}
        />
      ) : (
        <Block title="The conversation"><Chat turns={turns} /></Block>
      )}
      <Block title="What n8n sent the model, call by call">
        <ol className="model-calls">
          {modelCalls.map((c, i) => (
            <li key={i} className="model-call slide-in" style={{ animationDelay: `${i * 200}ms` }}>
              <div className="model-call-head"><b>Call {i + 1}</b><span className="muted">{c.messages.length} messages, tools: {c.tools.join(', ')}</span></div>
              <ul className="model-msgs">
                {c.messages.filter((m) => m.role !== 'system').map((m, k) => (
                  <li key={k} className={`model-msg model-${m.role}`}>
                    <span className="model-role">{ROLE_LABEL[m.role] ?? m.role}</span>
                    <span>{m.toolCalls?.length ? m.toolCalls.join(', ') : m.content}</span>
                  </li>
                ))}
              </ul>
              <div className="model-reply">
                {c.toolCalls?.length
                  ? <>model: call {c.toolCalls.map((t) => <code key={t.name} className="chip chip-code">{t.name}({t.arguments})</code>)}</>
                  : <>model: <b>{c.reply}</b></>}
              </div>
            </li>
          ))}
        </ol>
      </Block>
      <Canvas execution={turns[0].execution} title="Turn 1 on the canvas: sub-nodes hang under the agent" initialNode="AI Agent" />
    </div>
  );
}

export function McpVisual({ result }) {
  if (!result) return <Empty>Press “Connect and call tools” to talk JSON-RPC to n8n's MCP Server Trigger.</Empty>;
  const { endpoint, serverInfo, protocolVersion, tools, calls } = result.data;
  const steps = [
    ['initialize', `${serverInfo.name} ${serverInfo.version}, protocol ${protocolVersion}`],
    ['tools/list', tools.map((t) => t.name).join(', ')],
    ...calls.map((c) => [`tools/call ${c.tool}`, `${JSON.stringify(c.arguments)} → ${c.result}`]),
  ];
  return (
    <div className="vstack">
      <Block title={`POST ${endpoint}`}>
        <ol className="rpc">
          {steps.map(([method, answer], i) => (
            <li key={method} className="rpc-step slide-in" style={{ animationDelay: `${i * 260}ms` }}>
              <code className="rpc-method">{method}</code>
              <span className="rpc-answer">{answer}</span>
            </li>
          ))}
        </ol>
      </Block>
      <Block title="Tools n8n exposes">
        <div className="tiles">
          {tools.map((t) => (
            <div key={t.name} className="tile">
              <code className="tile-key">{t.name}</code>
              <span>{t.description}</span>
            </div>
          ))}
        </div>
      </Block>
    </div>
  );
}
