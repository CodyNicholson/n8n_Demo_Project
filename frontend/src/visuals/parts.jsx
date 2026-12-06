import React from 'react';

/** A labelled block inside a visual. */
export function Block({ title, children, className = '' }) {
  return (
    <section className={`vblock ${className}`}>
      {title && <h4 className="vblock-title">{title}</h4>}
      {children}
    </section>
  );
}

/** The genuine error text n8n returned, shown as n8n shows node errors. */
export function ErrorNote({ title = 'n8n said', children }) {
  if (!children) return null;
  return (
    <div className="error-note pop-in" role="note">
      <span className="error-note-title">{title}</span>
      <code>{String(children).replace(/^N8nError: /, '')}</code>
    </div>
  );
}

/** Two things side by side: the mistake and the fix. */
export function Compare({ left, right, leftTitle = 'Wrong', rightTitle = 'Right' }) {
  return (
    <div className="compare">
      <div className="compare-side compare-bad"><h4 className="vblock-title">{leftTitle}</h4>{left}</div>
      <div className="compare-side compare-good"><h4 className="vblock-title">{rightTitle}</h4>{right}</div>
    </div>
  );
}

/** One HTTP exchange as a request card and a response card. */
export function HttpCard({ method, url, status, body, headers, tone }) {
  const ok = status >= 200 && status < 300;
  return (
    <div className={`http-card ${tone ?? (ok ? 'http-ok' : 'http-bad')} pop-in`}>
      <div className="http-line">
        {method && <b className="http-method">{method}</b>}
        {url && <code className="http-url">{url}</code>}
        {status != null && <span className={`pill ${ok ? 'pill-ok' : 'pill-bad'}`}>HTTP {status}</span>}
      </div>
      {headers && Object.entries(headers).filter(([, v]) => v != null).map(([k, v]) => (
        <div key={k} className="http-header"><code>{k}: {String(v)}</code></div>
      ))}
      {body != null && <pre className="json-box">{typeof body === 'string' ? body : JSON.stringify(body, null, 2)}</pre>}
    </div>
  );
}

/** A row of item tokens, like items on a wire. */
export function ItemDots({ items, label, tone = 'accent', max = 24 }) {
  const n = Array.isArray(items) ? items.length : Number(items) || 0;
  return (
    <div className="item-dots" aria-label={`${n} items`}>
      {Array.from({ length: Math.min(n, max) }, (_, i) => (
        <span key={i} className={`item-dot item-dot-${tone} pop-in`} style={{ animationDelay: `${i * 35}ms` }}
          title={Array.isArray(items) && items[i] && typeof items[i] === 'object' ? JSON.stringify(items[i]) : undefined} />
      ))}
      {n > max && <span className="muted">+{n - max}</span>}
      {label && <span className="item-dots-label">{label}</span>}
    </div>
  );
}
