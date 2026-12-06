import React from 'react';
import Canvas, { ItemTable } from './Canvas.jsx';
import { Block, Compare, ErrorNote } from './parts.jsx';
import { Empty } from '../components/common.jsx';

export function PairedVisual({ result }) {
  if (!result) return <Empty>Press “Run both versions” to run the broken and the fixed dedupe side by side.</Empty>;
  const { signups, wrong, right, welcomed } = result.data;
  return (
    <div className="vstack">
      <Block title="Signups in (ana signed up twice)"><ItemTable items={signups} /></Block>
      <Compare
        leftTitle="No pairedItem"
        left={<><Canvas execution={wrong} compact /><ErrorNote>{wrong.error}</ErrorNote></>}
        rightTitle="pairedItem: { item: index }"
        right={<><Canvas execution={right} compact /><ItemTable items={welcomed} /></>}
      />
    </div>
  );
}

function Outbox({ calls, bodies, tone }) {
  return (
    <div className="outbox">
      {bodies.map((b, i) => (
        <div key={i} className={`envelope envelope-${tone} pop-in`} style={{ animationDelay: `${i * 140}ms` }}>
          <b>POST /notify</b>
          <span>{b.text}</span>
        </div>
      ))}
      <p className="outbox-count"><b>{calls}</b> {calls === 1 ? 'message' : 'messages'} sent</p>
    </div>
  );
}

export function OncePerItemVisual({ result }) {
  if (!result) return <Empty>Press “Send the alerts” to post the same alerts with and without Aggregate.</Empty>;
  const { wrong, right } = result.data;
  return (
    <Compare
      leftTitle="Split Out → Post to Slack"
      left={<><Outbox calls={wrong.calls} bodies={wrong.bodies} tone="bad" /><Canvas execution={wrong.execution} compact /></>}
      rightTitle="Split Out → Aggregate → Post to Slack"
      right={<><Outbox calls={right.calls} bodies={right.bodies} tone="ok" /><Canvas execution={right.execution} compact /></>}
    />
  );
}
