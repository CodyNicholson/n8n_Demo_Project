import React, { useState } from 'react';
import Canvas, { ItemTable } from './Canvas.jsx';
import { Block, ErrorNote, Compare } from './parts.jsx';
import { Empty, Stat, Bar } from '../components/common.jsx';

const itemsOf = (execution, node, out = 0) => execution?.runs?.filter((r) => r.node === node).flatMap((r) => r.items?.[out] ?? []) ?? [];

function Lanes({ lanes }) {
  return (
    <div className="lanes">
      {lanes.map(([name, items, tone], i) => (
        <div key={name} className={`lane lane-${tone}`}>
          <div className="lane-head"><b>{name}</b><span className="muted">{items.length}</span></div>
          <div className="lane-items">
            {items.map((it, k) => (
              <span key={`${it.id}-${k}`} className="token pop-in" style={{ animationDelay: `${(i * 4 + k) * 60}ms` }}>{it.id}</span>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function IfSwitchVisual({ result }) {
  if (!result) return <Empty>Press “Route the orders” to send each order down the branch that fits it.</Empty>;
  const { orders, limit, execution } = result.data;
  const byId = Object.fromEntries(orders.map((o) => [o.id, o]));
  const decorate = (node) => itemsOf(execution, node).map((x) => ({ ...byId[x.id], ...x }));
  return (
    <div className="vstack">
      <div className="compare">
        <Block title={`IF: amount over ${limit}?`}>
          <Lanes lanes={[['true: Needs approval', decorate('Needs approval'), 'warn'], ['false: Auto-approve', decorate('Auto-approve'), 'ok']]} />
        </Block>
        <Block title="Switch: route by region">
          <Lanes lanes={[['EU desk', decorate('EU desk'), 'main'], ['US desk', decorate('US desk'), 'runner'], ['Rest of world (fallback)', decorate('Global desk'), 'ext']]} />
        </Block>
      </div>
      <Canvas execution={execution} initialNode="Amount over limit?" />
    </div>
  );
}

const MERGE_MODES = ['Append', 'Match on customer id', 'Enrich customers', 'By position', 'SQL query'];

export function MergeVisual({ result }) {
  const [mode, setMode] = useState('Match on customer id');
  if (!result) return <Empty>Press “Merge five ways” to join 4 customers and 4 orders with every Merge mode.</Empty>;
  const { customers, orders, results, mistake, execution } = result.data;
  return (
    <div className="vstack">
      {mistake && (
        <Block title="SQL with a reserved word">
          <ErrorNote>{mistake.error}</ErrorNote>
        </Block>
      )}
      <div className="merge-io">
        <Block title="Input 1: customers"><ItemTable items={customers} /></Block>
        <Block title="Input 2: orders"><ItemTable items={orders} /></Block>
      </div>
      <div className="segmented" role="tablist" aria-label="Merge mode">
        {MERGE_MODES.map((m) => (
          <button key={m} type="button" role="tab" aria-selected={mode === m} className={`segment ${mode === m ? 'segment-on' : ''}`} onClick={() => setMode(m)}>
            {m} <span className="segment-count">{results[m]?.length ?? 0}</span>
          </button>
        ))}
      </div>
      <Block title={`Output of "${mode}"`}>
        <ItemTable key={mode} items={results[mode]} />
      </Block>
      <Canvas execution={execution} compact />
    </div>
  );
}

export function LoopVisual({ result }) {
  if (!result) return <Empty>Press “Loop in batches” to watch Loop Over Items hand out one batch per round.</Empty>;
  const { batches, rows, batchSize, mistake, execution } = result.data;
  return (
    <div className="vstack">
      <Block title={`${rows} rows, ${batchSize} per batch`}>
        <ol className="batches">
          {batches.map((b, i) => (
            <li key={i} className="batch slide-in" style={{ animationDelay: `${i * 260}ms` }}>
              <span className="batch-name">Round {i + 1}</span>
              <span className="batch-items">{b.map((row) => <span key={row} className="token">{row}</span>)}</span>
            </li>
          ))}
          <li className="batch batch-done slide-in" style={{ animationDelay: `${batches.length * 260}ms` }}>
            <span className="batch-name">done</span>
            <span className="muted">{rows} rows leave on the done output, once</span>
          </li>
        </ol>
      </Block>
      {mistake && (
        <Compare
          leftTitle="Without the wire back"
          left={<><Stat label="rows processed" value={mistake.processed} tone="bad" /><Canvas execution={mistake.execution} compact /></>}
          rightTitle="With it"
          right={<><Stat label="rows processed" value={rows} tone="ok" /><Canvas execution={execution} compact /></>}
        />
      )}
      {!mistake && <Canvas execution={execution} initialNode="Process batch" />}
    </div>
  );
}

const FUNNEL = ['Split Out', 'Filter', 'Remove Duplicates', 'Sort', 'Limit'];

export function TransformVisual({ result }) {
  if (!result) return <Empty>Press “Transform the events” to filter, dedupe, sort and summarize them.</Empty>;
  const { counts, topItems, summary, execution } = result.data;
  const max = counts['Split Out'] || 1;
  return (
    <div className="vstack">
      <Block title="Items left after each step">
        {FUNNEL.map((n) => <Bar key={n} label={n} value={counts[n] ?? 0} max={max} text={`${counts[n] ?? 0} items`} tone={n === 'Limit' ? 'accent' : 'store'} />)}
      </Block>
      <div className="compare">
        <Block title="Top scores"><ItemTable items={topItems} /></Block>
        <Block title="Summarize by country"><ItemTable items={summary} /></Block>
      </div>
      <Canvas execution={execution} compact />
    </div>
  );
}

export function WaitVisual({ result }) {
  if (!result) return <Empty>Press “Request approval” to park an execution and resume it with your decision.</Empty>;
  const { pauseMs, decision, execution, timed } = result.data;
  const total = pauseMs + 400;
  return (
    <div className="vstack">
      <Block title="One execution, paused and resumed">
        <div className="wait-track" role="img" aria-label={`Waiting ${pauseMs} ms, then resumed with ${decision}`}>
          <span className="wait-seg wait-run" style={{ flexBasis: `${(200 / total) * 100}%` }}>runs</span>
          <span className="wait-seg wait-park" style={{ flexBasis: `${(pauseMs / total) * 100}%` }}>status “waiting” · {pauseMs} ms</span>
          <span className="wait-seg wait-run" style={{ flexBasis: `${(200 / total) * 100}%` }}>resumes</span>
        </div>
        <div className="stat-row">
          <Stat label="decision received" value={decision} tone={decision === 'approved' ? 'ok' : 'bad'} />
          <Stat label="execution" value={execution.id} hint={`status ${execution.status}`} />
          <Stat label={`timed wait (${timed.seconds} s)`} value={`${timed.gapMs} ms`} hint="Webhook → next node" />
        </div>
      </Block>
      <Canvas execution={execution} initialNode="Decision" />
    </div>
  );
}

export function SubWorkflowVisual({ result }) {
  if (!result) return <Empty>Press “Call the sub-workflow” to price order lines in a child workflow.</Empty>;
  const { mode, results, childExecutions, mistake, execution } = result.data;
  return (
    <div className="vstack">
      {mistake && <Block title="Publishing a parent that calls a draft"><ErrorNote>{mistake.error}</ErrorNote></Block>}
      <div className="compare">
        <Block title="Parent">
          <Canvas execution={execution} compact />
        </Block>
        <Block title={`Child executions (mode “${mode}”)`}>
          <ul className="exec-list">
            {childExecutions.map((c, i) => (
              <li key={c.id} className="pop-in" style={{ animationDelay: `${i * 120}ms` }}>
                <span className={`pill ${c.status === 'success' ? 'pill-ok' : 'pill-bad'}`}>#{c.id}</span>
                <span>{c.status}</span>
                <span className="muted">mode {c.mode}</span>
              </li>
            ))}
          </ul>
        </Block>
      </div>
      <Block title="Items returned to the parent"><ItemTable items={results} /></Block>
    </div>
  );
}
