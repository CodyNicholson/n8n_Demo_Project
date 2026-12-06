import React from 'react';
import Canvas from './Canvas.jsx';
import { Block, ErrorNote, HttpCard, ItemDots } from './parts.jsx';
import { Empty, Stat } from '../components/common.jsx';

export function WebhookVisual({ result }) {
  if (!result) return <Empty>Press “Call the webhook” to post your name to a real n8n webhook and see what it answers.</Empty>;
  const { request, response, execution, mistakes } = result.data;
  return (
    <div className="vstack">
      {mistakes && (
        <Block title="The wrong URLs">
          <div className="http-grid">
            {mistakes.map((m) => <HttpCard key={m.url} method={m.url.split(' ')[0]} url={m.url.split(' ')[1]} status={m.status} body={m.body?.message ?? m.body} />)}
          </div>
        </Block>
      )}
      <Block title="The production call">
        <div className="http-grid">
          <HttpCard method={request.method} url={request.url} body={request.body} tone="http-req" />
          <HttpCard status={response.status} headers={response.headers} body={response.body} />
        </div>
      </Block>
      <Canvas execution={execution} title="The execution behind that response" />
    </div>
  );
}

export function ItemsVisual({ result }) {
  if (!result) return <Empty>Press “Send the orders” to watch one request become many items, then one again.</Empty>;
  const { counts, response, execution } = result.data;
  return (
    <div className="vstack">
      <Block title="Items after each node">
        <ol className="item-flow">
          {Object.entries(counts).map(([name, n], i) => (
            <li key={name} className="slide-in" style={{ animationDelay: `${i * 120}ms` }}>
              <span className="item-flow-name">{name}</span>
              <ItemDots items={n} />
              <b className="item-flow-count">{n}</b>
            </li>
          ))}
        </ol>
      </Block>
      <div className="stat-row">
        <Stat label="orders in" value={response?.[0]?.orderCount ?? '–'} />
        <Stat label="grand total" value={response?.[0]?.grandTotal ?? '–'} tone="accent" />
      </div>
      <Canvas execution={execution} initialNode="Price each order" />
    </div>
  );
}

export function ExpressionsVisual({ result }) {
  if (!result) return <Empty>Press “Evaluate” to run ten expressions against one posted user.</Empty>;
  const { results, mistake, input } = result.data;
  return (
    <div className="vstack">
      {mistake && (
        <Block title="Reference to a node that does not exist">
          <code className="expr">{mistake.expression}</code>
          <ErrorNote>{mistake.error}</ErrorNote>
        </Block>
      )}
      <Block title={`Evaluated for ${input?.user?.name ?? 'the user'}`}>
        <ul className="expr-list">
          {results.map((r, i) => (
            <li key={r.label} className="slide-in" style={{ animationDelay: `${i * 70}ms` }}>
              <span className="expr-label">{r.label}</span>
              <code className="expr">{r.expr}</code>
              <span className="expr-value">{typeof r.value === 'object' ? JSON.stringify(r.value) : String(r.value)}</span>
            </li>
          ))}
        </ul>
      </Block>
    </div>
  );
}

export function PublishVisual({ result }) {
  if (!result) return <Empty>Press “Walk through the versions” to save, publish, draft and unpublish one workflow.</Empty>;
  const { steps, versions } = result.data;
  return (
    <div className="vstack">
      <Block title="What the production URL served after each step">
        <ol className="timeline">
          {steps.map((s, i) => (
            <li key={s.label} className={`timeline-step slide-in ${s.served ? 'timeline-live' : 'timeline-off'}`} style={{ animationDelay: `${i * 160}ms` }}>
              <span className="timeline-dot" aria-hidden="true" />
              <span className="timeline-label">{s.label}</span>
              {s.served
                ? <span className="version-badge">serves {s.served}</span>
                : <span className="pill pill-bad">HTTP {s.status}</span>}
              {s.message && <code className="timeline-note">{s.message}</code>}
            </li>
          ))}
        </ol>
      </Block>
      <Block title="Workflow history">
        <div className="tiles">
          {versions.map((v, i) => (
            <div key={v.versionId} className="tile pop-in" style={{ animationDelay: `${i * 90}ms` }}>
              <span className="tile-key">version {versions.length - i}</span>
              <code className="tile-value">{v.versionId.slice(0, 8)}</code>
              <span className="muted">{new Date(v.createdAt).toLocaleTimeString()} · {v.authors}</span>
            </div>
          ))}
        </div>
      </Block>
    </div>
  );
}
