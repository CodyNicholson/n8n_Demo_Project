import React from 'react';
import { Block, ErrorNote } from './parts.jsx';
import CodeBlock from '../components/CodeBlock.jsx';
import { Empty, Stat } from '../components/common.jsx';

export function PublicApiVisual({ result }) {
  if (!result) return <Empty>Press “Use a read-only key” to page through workflows with a scoped API key.</Empty>;
  const { label, scopes, discovered, pages, total, errors } = result.data;
  return (
    <div className="vstack">
      <Block title={`Key "${label}" (deleted after the run)`}>
        <div className="field-chips">
          {scopes.map((s) => <span key={s} className={`chip ${discovered.includes(s) ? 'chip-hit' : 'chip-soft'}`}>{s}</span>)}
          <span className="chip chip-miss">workflow:create missing</span>
        </div>
      </Block>
      <Block title={`Cursor pagination: ${pages.length} pages, ${total} workflows`}>
        <ol className="pages">
          {pages.map((p, i) => (
            <li key={p.page} className="page pop-in" style={{ animationDelay: `${i * 140}ms` }} title={p.names.join('\n')}>
              <b>page {p.page}</b>
              <span>{p.count} workflows</span>
              <code>{p.hasNext ? 'nextCursor: …' : 'nextCursor: null'}</code>
            </li>
          ))}
        </ol>
      </Block>
      <div className="compare">
        <Block title="Create with the read-only key"><ErrorNote>{errors.create}</ErrorNote></Block>
        <Block title="List with no key"><ErrorNote>{errors.noKey}</ErrorNote></Block>
      </div>
    </div>
  );
}

export function TagsVisual({ result }) {
  if (!result) return <Empty>Press “Tag and filter” to tag three workflows and filter them by tag.</Empty>;
  const { assigned, filterTag, filtered, licensed } = result.data;
  return (
    <div className="vstack">
      <Block title={`GET /workflows?tags=${filterTag}`}>
        <ul className="tag-rows">
          {assigned.map((w, i) => {
            const hit = filtered.includes(w.name);
            return (
              <li key={w.id} className={`tag-row slide-in ${hit ? 'tag-hit' : 'tag-miss'}`} style={{ animationDelay: `${i * 120}ms` }}>
                <b>{w.name}</b>
                <span className="field-chips">{w.tags.map((t) => <span key={t} className={`chip ${t === filterTag ? 'chip-hit' : 'chip-soft'}`}>{t}</span>)}</span>
                <span className={hit ? 'ok' : 'muted'}>{hit ? 'returned' : 'filtered out'}</span>
              </li>
            );
          })}
        </ul>
      </Block>
      <Block title="Licensed features on Community Edition">
        {licensed.map((l) => <ErrorNote key={l.feature} title={l.feature}>{l.error?.replace(/^N8nError: [^:]+: /, '')}</ErrorNote>)}
      </Block>
    </div>
  );
}

export function ImportExportVisual({ result }) {
  if (!result) return <Empty>Press “Export and import” to copy a workflow as JSON and run the copy.</Empty>;
  const { sourceId, copyId, json, nodeCount, dupError, answer } = result.data;
  const steps = [
    ['Export', `GET /workflows/${sourceId}: ${nodeCount} nodes`, 'ok'],
    ['Import a copy with the same path', 'publish refused', 'bad'],
    ['Import a copy with a new path', `new id ${copyId}`, 'ok'],
    ['Publish and call it', `answered from "${answer?.from}"`, 'ok'],
    ['Archive, then delete', 'removed', 'ok'],
  ];
  return (
    <div className="vstack">
      <Block title="The round trip">
        <ol className="timeline">
          {steps.map(([label, detail, tone], i) => (
            <li key={label} className={`timeline-step slide-in ${tone === 'ok' ? 'timeline-live' : 'timeline-off'}`} style={{ animationDelay: `${i * 160}ms` }}>
              <span className="timeline-dot" aria-hidden="true" />
              <span className="timeline-label">{label}</span>
              <span className="muted">{detail}</span>
            </li>
          ))}
        </ol>
        <ErrorNote>{dupError}</ErrorNote>
      </Block>
      <div className="stat-row"><Stat label="exported JSON" value={`${json.length} bytes`} /></div>
      <Block title="The exported workflow"><CodeBlock code={json} lang="json" name="workflow.json" /></Block>
    </div>
  );
}
