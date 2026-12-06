import React, { useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { MotionPathPlugin } from 'gsap/MotionPathPlugin';
import { useGSAP } from '@gsap/react';
import { Icon, ICON_PATHS } from '../components/Icon.jsx';

gsap.registerPlugin(useGSAP, MotionPathPlugin);

// The lab's signature visual: a real n8n execution redrawn as the editor shows it. Nodes sit
// where n8n stored them, wires connect outputs to inputs, and the run replays in execution
// order: each node pulses while it runs, then shows its item count (or its error), and the
// wires carry the number of items that went along them. AI sub-nodes are circles under their
// agent, as in n8n. Click a node to inspect the items it produced.

const NODE = 64;
const PAD_X = 70;
const PAD_TOP = 40;
const PAD_BOTTOM = 70;
const STEP = 0.55; // seconds per node run in the replay
const TRAVEL = 0.32; // seconds an item packet takes along a wire
const DONE = Number.MAX_SAFE_INTEGER;

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** The icon drawn inside each node, by n8n node type. */
const GLYPHS = [
  [/respondToWebhook/, 'respond'], [/mcpTrigger/, 'plug'], [/webhook$/, 'webhook'], [/^set$/, 'edit'], [/^if$/, 'branch'],
  [/switch/, 'switch'], [/merge/, 'merge'], [/splitInBatches/, 'loop'], [/splitOut/, 'splitOut'], [/aggregate/, 'aggregate'],
  [/summarize/, 'sigma'], [/filter/, 'filter'], [/sort/, 'sort'], [/limit/, 'limit'], [/removeDuplicates/, 'dedupe'],
  [/toolCode/, 'code'], [/code$/, 'code'], [/httpRequest/, 'globe'], [/wait/, 'pause'], [/executeWorkflowTrigger/, 'subIn'],
  [/executeWorkflow$/, 'subCall'], [/errorTrigger/, 'alert'], [/stopAndError/, 'stop'], [/scheduleTrigger/, 'clock'],
  [/dataTable/, 'table'], [/manualTrigger/, 'pointer'], [/agent$/, 'agent'], [/lmChat/, 'chat'], [/toolCalculator/, 'calculator'],
  [/memory/, 'database'], [/executeCommand/, 'terminal'],
];
export const glyphFor = (type = '') => (GLYPHS.find(([re]) => re.test(type)) ?? [null, 'dot'])[1];
const isTrigger = (type = '') => /webhook$|Trigger$|trigger$/i.test(type) && !/respond/i.test(type);
const isSubNode = (type = '') => /^lc\.(lmChat|tool|memory)/.test(type);

function layoutOf(nodes) {
  const xs = nodes.map((n) => n.position?.[0] ?? 0);
  const ys = nodes.map((n) => n.position?.[1] ?? 0);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const pos = Object.fromEntries(nodes.map((n) => [n.name, { x: (n.position?.[0] ?? 0) - minX + PAD_X, y: (n.position?.[1] ?? 0) - minY + PAD_TOP }]));
  const width = Math.max(...xs) - minX + PAD_X * 2 + NODE;
  const height = Math.max(...ys) - minY + PAD_TOP + PAD_BOTTOM + NODE;
  return { pos, width: Math.max(width, 320), height };
}

function wirePath(a, b, type, out, outputs) {
  if (type !== 'main') {
    // sub-node (below) to its parent's bottom edge
    const x1 = a.x + NODE / 2;
    const y1 = a.y;
    const x2 = b.x + NODE / 2;
    const y2 = b.y + NODE;
    return `M ${x1} ${y1} C ${x1} ${y1 - 50}, ${x2} ${y2 + 50}, ${x2} ${y2}`;
  }
  const spread = outputs > 1 ? (out - (outputs - 1) / 2) * 16 : 0;
  const x1 = a.x + NODE;
  const y1 = a.y + NODE / 2 + spread;
  const x2 = b.x;
  const y2 = b.y + NODE / 2;
  if (x2 <= x1 + 10) {
    // a loop back to an earlier node: go round underneath
    const dip = Math.max(y1, y2) + NODE;
    return `M ${x1} ${y1} C ${x1 + 70} ${y1}, ${x1 + 70} ${dip}, ${(x1 + x2) / 2} ${dip} S ${x2 - 70} ${y2}, ${x2} ${y2}`;
  }
  const c = Math.max(40, (x2 - x1) / 2);
  return `M ${x1} ${y1} C ${x1 + c} ${y1}, ${x2 - c} ${y2}, ${x2} ${y2}`;
}

function midPoint(a, b, type, out, outputs) {
  if (type !== 'main') return { x: (a.x + b.x) / 2 + NODE / 2, y: (a.y + b.y + NODE) / 2 };
  const spread = outputs > 1 ? (out - (outputs - 1) / 2) * 16 : 0;
  if (b.x <= a.x + NODE + 10) return { x: (a.x + b.x + NODE) / 2, y: Math.max(a.y, b.y) + NODE * 1.5 };
  return { x: (a.x + NODE + b.x) / 2, y: (a.y + b.y + NODE) / 2 + spread / 2 };
}

/**
 * <Canvas execution={summary} />. `execution` is the backend's summarize() output:
 * { nodes, edges, runs, status, error }.
 */
export default function Canvas({ execution, title, compact = false, initialNode }) {
  const nodes = execution?.nodes ?? [];
  const edges = execution?.edges ?? [];
  const runs = execution?.runs ?? [];
  const { pos, width, height } = useMemo(() => layoutOf(nodes.length ? nodes : [{ name: '-', position: [0, 0] }]), [nodes]);
  const order = useMemo(() => [...new Set(runs.map((r) => r.node))], [runs]);
  const root = useRef(null);
  const [step, setStep] = useState(reducedMotion() ? DONE : 0);
  const [selected, setSelected] = useState(initialNode ?? null);
  const [replay, setReplay] = useState(0);

  // The replay is one GSAP timeline: for each node run, item packets travel along the wires into
  // the node, then the node lights up. Under reduced motion the finished state shows at once.
  useGSAP(() => {
    const mm = gsap.matchMedia();
    mm.add({ motion: '(prefers-reduced-motion: no-preference)', still: '(prefers-reduced-motion: reduce)' }, (ctx) => {
      if (ctx.conditions.still || !runs.length) {
        setStep(DONE);
        return;
      }
      setStep(0);
      const tl = gsap.timeline();
      runs.forEach((r, i) => {
        const at = i * STEP;
        const before = new Set(runs.slice(0, i).map((x) => x.node));
        edges.forEach((e, k) => {
          if (e.type !== 'main' || e.to !== r.node || !before.has(e.from)) return;
          const path = root.current?.querySelector(`[data-wire="${k}"]`);
          const dot = root.current?.querySelector(`[data-packet="${k}"]`);
          if (!path || !dot) return;
          tl.fromTo(dot, { autoAlpha: 1 }, {
            immediateRender: false,
            motionPath: { path, align: path, alignOrigin: [0.5, 0.5] }, duration: TRAVEL, ease: 'power1.inOut',
          }, Math.max(0, at - TRAVEL)).set(dot, { autoAlpha: 0 }, at);
        });
        tl.call(() => setStep(i), null, at);
      });
      tl.call(() => setStep(runs.length), null, runs.length * STEP);
    });
    return () => mm.revert();
  }, { scope: root, dependencies: [execution?.id, runs.length, replay], revertOnUpdate: true });

  if (!execution || !nodes.length) return null;

  // State per node at the current replay step
  const seen = runs.slice(0, step);
  const current = step < runs.length ? runs[step] : null;
  const runsOf = (name) => seen.filter((r) => r.node === name);
  const outputsOf = (name) => Math.max(1, ...edges.filter((e) => e.from === name && e.type === 'main').map((e) => e.out + 1));
  const inspect = selected ?? initialNode ?? execution.lastNode ?? order.at(-1);
  const inspectRuns = runs.filter((r) => r.node === inspect);
  const finished = step >= runs.length;

  return (
    <figure ref={root} className={`canvas ${compact ? 'canvas-compact' : ''}`}>
      {title && <figcaption className="canvas-title">{title}</figcaption>}
      <div className="canvas-scroll">
        <svg viewBox={`0 0 ${width} ${height}`} style={{ minWidth: Math.min(width, 900) * (compact ? 0.6 : 0.72), maxWidth: compact ? width * 0.9 : width * 1.15 }} role="img"
          aria-label={`Workflow execution ${execution.id ?? ''}: ${runs.length} node runs, status ${execution.status}`}>
          {edges.map((e, k) => {
            const a = pos[e.from];
            const b = pos[e.to];
            if (!a || !b) return null;
            const outputs = outputsOf(e.from);
            const fromRuns = runsOf(e.from);
            const toRan = runsOf(e.to).length > 0 || (current?.node === e.to);
            const items = fromRuns.reduce((s, r) => s + (r.itemsOut?.[e.out] ?? 0), 0);
            const live = e.type === 'main' ? fromRuns.length > 0 && toRan : runsOf(e.from).length > 0 || runsOf(e.to).length > 0;
            const m = midPoint(a, b, e.type, e.out, outputs);
            return (
              <g key={`${e.from}-${e.out}-${e.to}-${e.type}`} className={`wire wire-${e.type === 'main' ? 'main' : 'sub'} ${live ? 'wire-live' : ''}`}>
                <path data-wire={k} d={wirePath(a, b, e.type, e.out, outputs)} />
                {e.type === 'main' && live && (
                  <g transform={`translate(${m.x}, ${m.y})`}>
                    <g className="wire-pill pop-in">
                      <rect x="-27" y="-11" width="54" height="22" rx="11" />
                      <text textAnchor="middle" y="4">{items} item{items === 1 ? '' : 's'}</text>
                    </g>
                  </g>
                )}
              </g>
            );
          })}
          {edges.map((e, k) => (e.type === 'main' && pos[e.from] && pos[e.to]
            ? <circle key={`packet-${k}`} data-packet={k} className="packet" r="6" cx="0" cy="0" /> : null))}
          {nodes.map((n) => {
            const p = pos[n.name];
            const mine = runsOf(n.name);
            const running = current?.node === n.name;
            const failed = mine.some((r) => r.status === 'error' || r.error);
            const state = running ? 'running' : failed ? 'error' : mine.length ? 'done' : finished ? 'idle' : 'pending';
            const sub = isSubNode(n.type);
            const out = mine.reduce((s, r) => s + (r.itemsOut ?? []).reduce((x, y) => x + y, 0), 0);
            return (
              <g key={n.name} className={`cnode cnode-${state} ${sub ? 'cnode-sub' : ''} ${inspect === n.name ? 'cnode-selected' : ''}`}
                transform={`translate(${p.x}, ${p.y})`} onClick={() => setSelected(n.name)} role="button" tabIndex={0}
                aria-label={`${n.name}: ${state}${mine.length ? `, ${out} items` : ''}`}
                onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setSelected(n.name); } }}>
                {running && <rect className="cnode-pulse" x="-6" y="-6" width={NODE + 12} height={NODE + 12} rx={sub ? NODE : 16} />}
                {sub
                  ? <circle className="cnode-box" cx={NODE / 2} cy={NODE / 2} r={NODE / 2} />
                  : <path className="cnode-box" d={isTrigger(n.type)
                    ? `M ${NODE / 2} 0 H ${NODE - 10} Q ${NODE} 0 ${NODE} 10 V ${NODE - 10} Q ${NODE} ${NODE} ${NODE - 10} ${NODE} H ${NODE / 2} A ${NODE / 2} ${NODE / 2} 0 0 1 ${NODE / 2} 0 Z`
                    : `M 10 0 H ${NODE - 10} Q ${NODE} 0 ${NODE} 10 V ${NODE - 10} Q ${NODE} ${NODE} ${NODE - 10} ${NODE} H 10 Q 0 ${NODE} 0 ${NODE - 10} V 10 Q 0 0 10 0 Z`} />}
                <path className="cnode-glyph" d={ICON_PATHS[glyphFor(n.type)]} transform={`translate(${NODE / 2 - 13}, ${NODE / 2 - 13}) scale(${26 / 24})`} />
                <text className="cnode-label" x={NODE / 2} y={NODE + 17} textAnchor="middle">{n.name.length > 22 ? `${n.name.slice(0, 21)}…` : n.name}</text>
                {state === 'done' && (
                  <g transform={`translate(${NODE - 6}, -6)`}>
                    <g className="cnode-badge pop-in"><circle r="10" />{mine.length > 1
                      ? <text textAnchor="middle" y="4">{`${mine.length}×`}</text>
                      : <path className="cnode-badge-mark" d={ICON_PATHS.check} transform="translate(-7, -7) scale(0.58)" />}</g>
                  </g>
                )}
                {state === 'error' && (
                  <g transform={`translate(${NODE - 6}, -6)`}>
                    <g className="cnode-badge cnode-badge-bad pop-in"><circle r="10" /><path className="cnode-badge-mark" d="M0 -5v5 M0 4v.5" /></g>
                  </g>
                )}
                {n.disabled && <text className="cnode-label" x={NODE / 2} y={-8} textAnchor="middle">disabled</text>}
              </g>
            );
          })}
        </svg>
      </div>
      <div className="canvas-foot">
        <span className={`pill ${execution.status === 'success' ? 'pill-ok' : execution.status === 'error' ? 'pill-bad' : ''}`}>
          {execution.status === 'success' ? <Icon name="check" size={13} /> : execution.status === 'error' ? <Icon name="cross" size={13} /> : '…'} {execution.status}
        </span>
        <span className="pill">execution {execution.id}</span>
        {execution.mode && <span className="pill">mode: {execution.mode}</span>}
        {execution.durationMs != null && <span className="pill">{execution.durationMs} ms</span>}
        <span className="muted canvas-status" aria-live="polite">{finished ? 'Click a node to see its items.' : `Replaying run ${Math.min(step + 1, runs.length)} of ${runs.length}…`}</span>
        {finished && runs.length > 1 && <button type="button" className="btn btn-ghost btn-small" onClick={() => setReplay((n) => n + 1)}><Icon name="replay" size={14} /> Replay</button>}
      </div>
      {execution.error && <div className="canvas-error" role="note"><Icon name="cross" size={14} /> {execution.error}</div>}
      {!compact && inspect && finished && <Inspector name={inspect} runs={inspectRuns} />}
    </figure>
  );
}

/** The items a node produced, per output and run, like n8n's output panel (table view). */
export function Inspector({ name, runs }) {
  if (!runs.length) return <div className="inspector muted">{name} did not run in this execution.</div>;
  const last = runs[runs.length - 1];
  return (
    <div className="inspector">
      <div className="inspector-head">
        <b>{name}</b>
        <span className="muted">{runs.length > 1 ? `${runs.length} runs, showing the last` : '1 run'}</span>
        <span className="muted">{last.timeMs} ms</span>
      </div>
      {last.error && <div className="canvas-error">{last.error}</div>}
      {(last.items ?? []).map((items, out) => (
        <div key={out} className="inspector-out">
          {last.items.length > 1 && <div className="muted">Output {out} · {last.itemsOut[out]} items</div>}
          <ItemTable items={items} total={last.itemsOut[out]} />
        </div>
      ))}
    </div>
  );
}

export function ItemTable({ items, total }) {
  if (!items?.length) return <div className="muted">No items.</div>;
  const cols = [...new Set(items.flatMap((i) => (i && typeof i === 'object' ? Object.keys(i) : ['value'])))].slice(0, 7);
  const cell = (v) => (v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  return (
    <div className="table-wrap">
      <table className="item-table">
        <thead><tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={i} className="slide-in" style={{ animationDelay: `${i * 50}ms` }}>
              {cols.map((c) => <td key={c}>{cell(it && typeof it === 'object' ? it[c] : it).slice(0, 80)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {total > items.length && <div className="muted">… and {total - items.length} more</div>}
    </div>
  );
}
