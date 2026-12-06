import React from 'react';
import Canvas, { ItemTable } from './Canvas.jsx';
import { Block, ErrorNote } from './parts.jsx';
import CodeBlock from '../components/CodeBlock.jsx';
import { Empty, Stat, Bar } from '../components/common.jsx';

function Mistake({ mistake, lang = 'js' }) {
  if (!mistake) return null;
  return (
    <Block title="The wrong code" className="vblock-bad">
      {mistake.code && <CodeBlock code={mistake.code} lang={lang} />}
      <ErrorNote>{mistake.error}</ErrorNote>
    </Block>
  );
}

export function CodeJsVisual({ result }) {
  if (!result) return <Empty>Press “Run the code” to run two Code nodes in an external task runner.</Empty>;
  const { allItems, eachItems, mistake, execution } = result.data;
  return (
    <div className="vstack">
      <Mistake mistake={mistake} />
      <div className="compare">
        <Block title="Once for all items: share of the order total">
          {allItems.map((it) => <Bar key={it.sku} label={it.sku} value={it.share} max={100} text={`${it.share} %`} />)}
          <p className="muted">sha256 fingerprints: {allItems.map((it) => it.fingerprint).join(', ')}</p>
        </Block>
        <Block title="Once for each item: one label per run of the code">
          <ul className="label-list">
            {eachItems.map((it, i) => (
              <li key={it.sku} className="pop-in" style={{ animationDelay: `${i * 120}ms` }}>
                <span className="token">$itemIndex {it.position}</span><b>{it.label}</b>
              </li>
            ))}
          </ul>
        </Block>
      </div>
      <div className="stat-row">
        <Stat label="ran in" value={allItems[0]?.runner ?? '–'} hint="task runner container, not n8n itself" tone="store" />
      </div>
      <Canvas execution={execution} compact />
    </div>
  );
}

export function CodePythonVisual({ result }) {
  if (!result) return <Empty>Press “Run the Python” to compute z-scores with Python's statistics module.</Empty>;
  const { results, mistake, execution } = result.data;
  const max = Math.max(...results.map((r) => r.score), 1);
  return (
    <div className="vstack">
      <Mistake mistake={mistake} lang="python" />
      <Block title="Scores and z-scores (outliers over 1.5 standard deviations)">
        {results.map((r) => (
          <Bar key={r.name} label={r.name} value={r.score} max={max} tone={r.outlier ? 'bad' : 'store'} text={`${r.score} · z ${r.z}${r.outlier ? ' · outlier' : ''}`} />
        ))}
      </Block>
      <div className="stat-row">
        <Stat label="ran in" value={results[0]?.runner ?? '–'} hint="Python runner in the n8nio/runners image" tone="store" />
        <Stat label="outliers" value={results.filter((r) => r.outlier).length} tone="bad" />
      </div>
      <Canvas execution={execution} compact />
    </div>
  );
}

export function HttpVisual({ result }) {
  if (!result) return <Empty>Press “Fetch and retry” to page through an API and retry a flaky endpoint.</Empty>;
  const { pages, attempts, mistake, execution } = result.data;
  const span = Math.max(...attempts.map((a) => a.atMs), 1);
  return (
    <div className="vstack">
      {mistake && <Block title={`GET ${mistake.url}`}><ErrorNote>{mistake.error}</ErrorNote></Block>}
      <Block title="Pagination: page = $pageCount + 1 until nextPage is null">
        <ol className="pages">
          {pages.map((p, i) => (
            <li key={p.page} className="page pop-in" style={{ animationDelay: `${i * 160}ms` }}>
              <b>page {p.page}</b>
              <span>{p.count} items</span>
              <code>{p.nextPage === null ? 'nextPage: null' : `nextPage: ${p.nextPage}`}</code>
            </li>
          ))}
        </ol>
      </Block>
      <Block title="Retry on fail, 300 ms apart">
        <div className="attempts" role="img" aria-label={attempts.map((a) => `attempt ${a.attempt}: ${a.status}`).join(', ')}>
          {attempts.map((a, i) => (
            <span key={a.attempt} className={`attempt ${a.status === 200 ? 'attempt-ok' : 'attempt-bad'} pop-in`}
              style={{ left: `${(a.atMs / span) * 88}%`, animationDelay: `${i * 300}ms` }}>
              <b>{a.status}</b><small>{a.atMs} ms</small>
            </span>
          ))}
        </div>
      </Block>
      <Canvas execution={execution} compact />
    </div>
  );
}

export function CredentialsVisual({ result }) {
  if (!result) return <Empty>Press “Call with the credential” to call a protected API with a stored key.</Empty>;
  const { credential, returnedFields, schemaFields, secretPreview, response, mistake, execution } = result.data;
  return (
    <div className="vstack">
      {mistake && <Block title="Without the credential"><ErrorNote>{mistake.error}</ErrorNote></Block>}
      <div className="compare">
        <Block title="Stored in n8n (encrypted)">
          <div className="vault">
            <div className="vault-row"><span className="muted">name</span><b>{credential.name}</b></div>
            <div className="vault-row"><span className="muted">type</span><code>{credential.type}</code></div>
            <div className="vault-row"><span className="muted">secret</span><code>{secretPreview}</code></div>
          </div>
          <p className="muted">Schema fields: {schemaFields.join(', ')}</p>
        </Block>
        <Block title="What the API gives back when you read it">
          <div className="field-chips">
            {returnedFields.map((f) => <span key={f} className="chip chip-soft">{f}</span>)}
            <span className="chip chip-miss">no data, no secret</span>
          </div>
          <p className="muted">The workflow stores only <code>{`{ id: "${credential.id}" }`}</code>.</p>
        </Block>
      </div>
      <Block title={response.authenticatedAs}><ItemTable items={response.orders} /></Block>
      <Canvas execution={execution} compact />
    </div>
  );
}

export function DataTablesVisual({ result }) {
  if (!result) return <Empty>Press “Insert and upsert” to write rows with the Data Table node and upsert one over the API.</Empty>;
  const { rows, upserted, columns, execution } = result.data;
  const changed = new Set(upserted.map((u) => u.id));
  return (
    <div className="vstack">
      <Block title={`lab_signups (${columns.map((c) => `${c.name}: ${c.type}`).join(', ')})`}>
        <div className="table-wrap">
          <table className="item-table">
            <thead><tr><th>id</th><th>email</th><th>plan</th><th>seats</th><th>updated</th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id} className={`slide-in ${changed.has(r.id) ? 'row-changed' : ''}`} style={{ animationDelay: `${i * 70}ms` }}>
                  <td>{r.id}</td><td>{r.email}</td><td>{r.plan}</td><td>{r.seats}</td>
                  <td>{changed.has(r.id) ? 'upserted' : 'inserted'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Block>
      <Canvas execution={execution} compact />
    </div>
  );
}
