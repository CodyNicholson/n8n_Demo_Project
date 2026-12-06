import React from 'react';

// One drawn icon set for the whole lab: 24-unit grid, round 1.75 strokes, no fills, so node
// glyphs, status marks and button icons share one weight. Paths are authored for this lab.
export const ICON_PATHS = {
  // node types
  webhook: 'M12 4a3 3 0 1 1 0 6a3 3 0 1 1 0-6 M10.3 9.5 7.2 14.6 M13.7 9.5l3.1 5.1 M6 14.5a3 3 0 1 1 0 6a3 3 0 1 1 0-6 M18 14.5a3 3 0 1 1 0 6a3 3 0 1 1 0-6',
  respond: 'M9 14 4 9l5-5 M4 9h10a6 6 0 0 1 0 12h-3',
  edit: 'M4 20h4L19 9l-4-4L4 16z M13 7l4 4',
  branch: 'M12 3l9 9-9 9-9-9z M12 8v4 M12 15.5v.5',
  switch: 'M3 12h5 M8 12c3 0 3-6 7-6h5 M8 12h12 M8 12c3 0 3 6 7 6h5',
  merge: 'M3 6h4c5 0 5 6 9 6h5 M3 18h4c5 0 5-6 9-6',
  loop: 'M20 12a8 8 0 1 1-2.3-5.6 M20 4v5h-5',
  splitOut: 'M3 12h6 M9 12l10-6 M9 12h10 M9 12l10 6',
  aggregate: 'M4 6l9 6 M4 12h9 M4 18l9-6 M13 12h7',
  sigma: 'M18 5H6l6 7-6 7h12',
  filter: 'M4 5h16l-6 8v6l-4-2v-4z',
  sort: 'M7 4v16 M4 17l3 3 3-3 M17 20V4 M14 7l3-3 3 3',
  limit: 'M5 7h14 M5 12h14 M5 17h8',
  dedupe: 'M8 8h11v11H8z M5 15V5h10',
  code: 'M9 7l-5 5 5 5 M15 7l5 5-5 5',
  globe: 'M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18 M3 12h18 M12 3c3.5 3.5 3.5 14.5 0 18 M12 3c-3.5 3.5-3.5 14.5 0 18',
  pause: 'M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18 M10 9v6 M14 9v6',
  subIn: 'M6 4l13 8-13 8z',
  subCall: 'M8 4h12v12H8z M4 8v12h12',
  alert: 'M12 3l10 18H2z M12 10v4 M12 17.5v.5',
  stop: 'M8 3h8l5 5v8l-5 5H8l-5-5V8z M9 9l6 6 M15 9l-6 6',
  clock: 'M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18 M12 7v5l3 2',
  table: 'M4 5h16v14H4z M4 10h16 M4 15h16 M10 5v14',
  pointer: 'M6 3l13 8-6 2-2 7z',
  agent: 'M6 8h12v11H6z M12 4v4 M9.5 13v1 M14.5 13v1 M3 12v3 M21 12v3',
  chat: 'M4 5h16v11H9l-5 4z',
  calculator: 'M6 3h12v18H6z M9 7h6 M9 12v.5 M12 12v.5 M15 12v.5 M9 16v.5 M12 16v.5 M15 16v.5',
  database: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3z M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6 M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  plug: 'M9 3v5 M15 3v5 M7 8h10v4a5 5 0 0 1-10 0z M12 17v4',
  terminal: 'M4 5h16v14H4z M7 10l3 2-3 2 M12 15h5',
  dot: 'M12 9a3 3 0 1 1 0 6a3 3 0 1 1 0-6',
  // interface
  check: 'M5 12.5l4.5 4.5L19 7.5',
  cross: 'M6 6l12 12 M18 6 6 18',
  replay: 'M4 12a8 8 0 1 0 2.3-5.6 M4 4v5h5',
  play: 'M7 4.5l12 7.5-12 7.5z',
  book: 'M4 5c3-1.3 5.5-1.3 8 0v15c-2.5-1.3-5-1.3-8 0z M12 5c2.5-1.3 5-1.3 8 0v15c-3-1.3-5.5-1.3-8 0',
  copy: 'M9 9h11v11H9z M5 15V4h11',
};

/** Inline SVG icon; decorative unless a label is given. */
export function Icon({ name, size = 16, label, className = '' }) {
  return (
    <svg
      className={`icon ${className}`}
      width={size}
      height={size}
      style={{ width: size, height: size }}
      viewBox="0 0 24 24"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : 'true'}
      focusable="false"
    >
      <path d={ICON_PATHS[name] ?? ICON_PATHS.dot} />
    </svg>
  );
}
