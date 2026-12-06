import React from 'react';
import Canvas from './Canvas.jsx';
import { Block, ErrorNote, Compare } from './parts.jsx';
import { Empty, Stat } from '../components/common.jsx';

const MODES = [
  ['stop', 'Stop workflow (default)'],
  ['errorOutput', 'Continue (using error output)'],
  ['regular', 'Continue (regular output)'],
];

export function ErrorHandlingVisual({ result }) {
  if (!result) return <Empty>Press “Run all three settings” to send the same five payments through each On Error setting.</Empty>;
  const { modes, payments } = result.data;
  return (
    <div className="vstack">
      <Block title="The payments">
        <div className="field-chips">
          {payments.map((p) => <span key={p.id} className={`token ${p.amount < 0 ? 'token-bad' : p.amount > 500 ? 'token-warn' : ''}`}>{p.id}: {p.amount}</span>)}
        </div>
      </Block>
      <div className="mode-grid">
        {MODES.map(([key, label]) => (
          <Block key={key} title={label}>
            <span className={`pill ${modes[key].status === 'success' ? 'pill-ok' : 'pill-bad'}`}>execution {modes[key].status}</span>
            <Canvas execution={modes[key]} compact />
          </Block>
        ))}
      </div>
    </div>
  );
}

export function ErrorWorkflowVisual({ result }) {
  if (!result) return <Empty>Press “Fail the import” to make a workflow fail and watch its error workflow raise the alert.</Empty>;
  const { failing, alert, alertExecution, mistake } = result.data;
  return (
    <div className="vstack">
      {mistake && (
        <Block title="With an unpublished error workflow" className="vblock-bad">
          <Stat label="error executions started" value={mistake.errorExecutions} tone="bad" />
          <ErrorNote title="worker log">{mistake.log}</ErrorNote>
        </Block>
      )}
      <div className="handoff">
        <Block title="1. The import fails">
          <Canvas execution={failing} compact />
        </Block>
        <div className="handoff-arrow" aria-hidden="true">Error Trigger</div>
        <Block title="2. Its error workflow runs">
          <Canvas execution={alertExecution} compact />
        </Block>
      </div>
      <Block title="The alert that reached on-call">
        <div className="vault">
          {Object.entries(alert).map(([k, v]) => <div key={k} className="vault-row"><span className="muted">{k}</span><code>{String(v)}</code></div>)}
        </div>
      </Block>
    </div>
  );
}

export function ExecutionsVisual({ result }) {
  if (!result) return <Empty>Press “Fail, then retry” to fail a run against a flaky API and retry it over the API.</Empty>;
  const { failed, retry, list } = result.data;
  return (
    <div className="vstack">
      <Compare
        leftTitle={`Execution ${failed.id}: failed`}
        left={<><Canvas execution={failed} compact /><ErrorNote>{failed.error}</ErrorNote></>}
        rightTitle={`Execution ${retry?.id}: the retry`}
        right={retry ? <Canvas execution={retry} compact /> : <Empty>No retry.</Empty>}
      />
      <Block title="GET /executions for this workflow">
        <div className="table-wrap">
          <table className="item-table">
            <thead><tr><th>id</th><th>status</th><th>mode</th><th>retryOf</th><th>retrySuccessId</th></tr></thead>
            <tbody>
              {list.map((e, i) => (
                <tr key={e.id} className={`slide-in ${e.id === failed.id || e.id === retry?.id ? 'row-changed' : ''}`} style={{ animationDelay: `${i * 60}ms` }}>
                  <td>{e.id}</td>
                  <td className={e.status === 'success' ? 'ok' : 'bad'}>{e.status}</td>
                  <td>{e.mode}</td><td>{e.retryOf ?? ''}</td><td>{e.retrySuccessId ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Block>
    </div>
  );
}

export function ScheduleVisual({ result }) {
  if (!result) return <Empty>Press “Publish the schedule” to let a heartbeat fire on its own, then stop it.</Empty>;
  const { runs, seconds, unpublishedAtMs, mistake } = result.data;
  const end = Math.max(unpublishedAtMs + 1500, ...runs.map((r) => r.atMs + 500));
  const pct = (ms) => `${(ms / end) * 100}%`;
  return (
    <div className="vstack">
      {mistake && (
        <Block title="Saved, not published" className="vblock-bad">
          <Stat label={`runs in ${(mistake.waitedMs / 1000).toFixed(1)} s`} value={mistake.executions} tone="bad" />
        </Block>
      )}
      <Block title={`Published: every ${seconds} s`}>
        <div className="ticks" role="img" aria-label={`${runs.length} runs, then unpublished`}>
          <span className="ticks-axis" />
          {runs.map((r, i) => (
            <span key={r.id} className="tick pop-in" style={{ left: pct(r.atMs), animationDelay: `${i * 400}ms` }}>
              <b>#{r.id}</b><small>{(r.atMs / 1000).toFixed(1)} s</small>
            </span>
          ))}
          <span className="tick tick-stop" style={{ left: pct(unpublishedAtMs) }}><b>unpublished</b><small>{(unpublishedAtMs / 1000).toFixed(1)} s</small></span>
        </div>
        <div className="stat-row">
          <Stat label="runs while published" value={runs.length} tone="ok" />
          <Stat label="mode" value={runs[0]?.mode ?? '–'} />
        </div>
      </Block>
    </div>
  );
}
