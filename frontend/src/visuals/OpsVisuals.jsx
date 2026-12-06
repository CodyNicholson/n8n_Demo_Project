import React from 'react';
import { Block, ErrorNote } from './parts.jsx';
import CodeBlock from '../components/CodeBlock.jsx';
import { Empty, Stat, formatNumber } from '../components/common.jsx';

/** One lane per task runner (one runner per worker); each job is a bar from when it was sent until it answered. */
export function QueueVisual({ result }) {
  if (!result) return <Empty>Press “Fire the burst” to send many jobs at once and watch two workers share them.</Empty>;
  const { results, wallMs, serialMs, workers, queueMetrics } = result.data;
  const lanes = [...new Set(results.map((r) => r.runner))].sort();
  const end = Math.max(wallMs, 1);
  const metric = (k) => queueMetrics[`n8n_scaling_mode_queue_jobs_${k}`];
  return (
    <div className="vstack">
      <Block title="Jobs over time, by the runner that ran them">
        <div className="gantt" role="img" aria-label={`${results.length} jobs on ${lanes.length} runners in ${wallMs} ms`}>
          {lanes.map((lane, li) => (
            <div key={lane} className="gantt-lane">
              <span className="gantt-name">{lane.replace('n8n-runners', 'worker')}</span>
              <div className="gantt-track">
                {results.filter((r) => r.runner === lane).map((r, i) => (
                  <span key={r.job} className={`gantt-bar gantt-bar-${li % 2} grow-x`}
                    style={{ left: `${(r.sentMs / end) * 100}%`, width: `${Math.max(2, ((r.doneMs - r.sentMs) / end) * 100)}%`, animationDelay: `${i * 80}ms` }}
                    title={`job ${r.job}: sent ${r.sentMs} ms, done ${r.doneMs} ms, work ${r.workMs} ms`}>
                    {r.job}
                  </span>
                ))}
              </div>
            </div>
          ))}
          <div className="gantt-axis"><span>0 ms</span><span>{wallMs} ms</span></div>
        </div>
      </Block>
      <div className="stat-row">
        <Stat label="wall time" value={`${formatNumber(wallMs)} ms`} tone="ok" />
        <Stat label="work done (sum)" value={`${formatNumber(serialMs)} ms`} hint="what one process doing one job at a time would need" />
        {lanes.map((l) => <Stat key={l} label={`jobs on ${l.replace('n8n-runners', 'worker')}`} value={results.filter((r) => r.runner === l).length} tone="store" />)}
      </div>
      <Block title="Workers and queue metrics">
        <div className="field-chips">
          {workers.map((w) => <span key={w.url} className={`chip ${w.status === 200 ? 'chip-hit' : 'chip-miss'}`}>{w.url} /healthz {w.status}</span>)}
          {['waiting', 'active', 'completed', 'failed'].map((k) => metric(k) != null && <span key={k} className="chip chip-soft">jobs_{k} {metric(k)}</span>)}
        </div>
      </Block>
    </div>
  );
}

export function SandboxVisual({ result }) {
  if (!result) return <Empty>Press “Probe the sandbox” to run code that tries to reach what it should not.</Empty>;
  const { results, executeCommand } = result.data;
  return (
    <div className="vstack">
      <div className="probe-grid">
        {results.map((r, i) => {
          const blocked = r.status !== 'success';
          return (
            <section key={r.key} className={`probe ${blocked ? 'probe-blocked' : 'probe-allowed'} pop-in`} style={{ animationDelay: `${i * 150}ms` }}>
              <header className="probe-head"><b>{r.label}</b><span className={`pill ${blocked ? 'pill-bad' : 'pill-ok'}`}>{blocked ? 'blocked' : 'allowed'}</span></header>
              <CodeBlock code={r.code} lang="js" />
              {blocked ? <ErrorNote>{r.error}</ErrorNote> : <code className="probe-out">{JSON.stringify(r.output)}</code>}
            </section>
          );
        })}
        <section className="probe probe-blocked pop-in">
          <header className="probe-head"><b>Publish a workflow with Execute Command</b><span className="pill pill-bad">excluded</span></header>
          <ErrorNote>{executeCommand?.replace(/^N8nError: [^:]+: /, '')}</ErrorNote>
        </section>
      </div>
    </div>
  );
}

export function AuditVisual({ result }) {
  if (!result) return <Empty>Press “Run the audit” to ask n8n for its own risk report.</Empty>;
  const { reports } = result.data;
  return (
    <div className="vstack">
      {reports.map((r, i) => (
        <Block key={r.title} title={r.title} className="slide-in">
          {r.sections.map((s) => (
            <details key={s.title} className="audit-section" open={i === 0}>
              <summary><b>{s.title}</b> <span className="pill pill-bad">{s.count}</span></summary>
              <p>{s.description}</p>
              {s.examples.length > 0 && <ul className="audit-examples">{s.examples.map((e) => <li key={e}><code>{e}</code></li>)}</ul>}
              <p className="muted">{s.recommendation}</p>
            </details>
          ))}
        </Block>
      ))}
    </div>
  );
}

export function HealthVisual({ result }) {
  if (!result) return <Empty>Press “Check health” to call every health endpoint and read the metrics.</Empty>;
  const { endpoints, metrics, sampleCount, version } = result.data;
  return (
    <div className="vstack">
      <div className="probe-grid">
        {endpoints.map((e, i) => (
          <div key={`${e.instance}${e.path}`} className={`health ${e.status === 200 ? 'health-ok' : 'health-bad'} pop-in`} style={{ animationDelay: `${i * 90}ms` }}>
            <span className="health-dot" aria-hidden="true" />
            <b>{e.instance}</b><code>{e.path}</code><span className={e.status === 200 ? 'ok' : 'bad'}>{e.status}</span>
          </div>
        ))}
      </div>
      <Block title={`/metrics: ${sampleCount} n8n_ samples`}>
        <p className="muted"><code>{version}</code></p>
        <div className="table-wrap">
          <table className="item-table">
            <tbody>
              {metrics.map((m) => <tr key={m.name}><td><code>{m.name}</code></td><td>{formatNumber(Math.round(m.value * 100) / 100)}</td></tr>)}
            </tbody>
          </table>
        </div>
      </Block>
    </div>
  );
}
