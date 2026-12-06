# n8n Visual Lab design direction

Written in the design pass (step 5b of the visual-lab skill). Every lab has its own art direction.
Keep this file current whenever `src/App.css` tokens change.

## Subject and audience
- What n8n is, and what its world looks like:
  - n8n is a self-hostable workflow automation tool. Its world is the editor canvas: a light
    grey dot grid, square white nodes with an icon and a name below, curved wires between
    output and input handles, green ticks and item counts after a run, and round AI sub-nodes
    hanging under an agent. The logo is three linked nodes on a line, in n8n's pink-red.
- Who visits: people new to n8n who want to see each feature work.
- Primary job of the UI: make each feature's behaviour visible and easy to follow. The real
  execution, replayed node by node, is the thing to look at; everything else explains it.

## Candidates considered
- The `ui-ux-pro-max` query and what it suggested:
  - `search.py "n8n workflow automation node editor developer learning lab" --design-system -p "n8n Visual Lab"`
    suggested "Swiss Modernism 2.0" with an institutional navy (#1E3A5F), blue secondary,
    amber accent, and EB Garamond / Crimson Text serifs; pattern "Portfolio Grid".
- What was kept, what was rejected and why:
  - Kept: its checklist (SVG icons instead of glyphs, visible focus, 4.5:1 contrast,
    reduced motion, 375 to 1440 px) and the rational grid.
  - Rejected: the navy and serif palette. It belongs to a university or archive, not to a
    node editor, and n8n's own pink-red is the obvious signature colour. The portfolio
    grid pattern does not fit an app with a sidebar and feature pages.
  - frontend-design review: the starter navy and cyan with a system sans is a generic default,
    so it was replaced. Also avoided: the cream-and-terracotta and black-and-acid looks, the
    SaaS card kit with one soft grey shadow, uppercase eyebrow labels and arrows in buttons.
  - design-taste-frontend: violet was dropped from the plan (AI sub-nodes moved to blue), and
    all-caps labels and "→" button suffixes were removed. Its marketing-site house rules
    (one section per screen, photographs) do not apply to a lab app.

## Direction (one sentence)
The lab is drawn as the n8n editor itself: a cool grey dot-grid canvas, flat white node panels, n8n's wire pink as the single accent, and every real execution replayed as items travelling along the wires.

## Tokens
| Role | Value | Notes |
|---|---|---|
| Background `--bg` | #ecedef with a #c5c8cf 1px dot every 22px (`--page-bg`) | the editor canvas grid |
| Panels `--panel`, `--panel-2` | #ffffff, #f5f6f7 | node panels and inset rows; `--code-bg` #23242b for code |
| Text `--text`, `--muted` | #1c1d22 (14.4:1 on bg), #555a66 (5.9:1 on bg, 6.9:1 on white) | contrast with `--bg` (>= 4.5:1) |
| Accent `--accent` | #c92e57, text variant `--accent-text` #a3213f (7.4:1 on white) | white on the accent is 5.2:1 |
| Node roles | ui #3d4250, api #8c6a12, main = accent, redis #c25a1e, worker #9b2f6b, runner #1f6f99, db #4f6a22, ext #6d6f78 | one per `NODE_META` entry; sub-nodes share runner blue |
| Status ok / bad / warn | #1e7a52 (5.3:1), #b3261e (6.5:1), #8a5a00 (5.9:1) | always paired with a drawn check, cross or alert icon, never colour alone |

## Type
- Display (`--font-display`): Bricolage Grotesque Variable, weight 720, tracking -0.02em,
  `@fontsource-variable/bricolage-grotesque` 5.3.1. Its slightly quirky grotesque matches
  n8n's friendly, technical voice. Used for h1-h3, stat values and card titles.
- Body (`--font-body`): Atkinson Hyperlegible Next Variable, 400-700,
  `@fontsource-variable/atkinson-hyperlegible-next` 5.3.1. Built for legibility, and it keeps
  dense explanation text readable at 15-16px.
- Mono (`--mono`): JetBrains Mono Variable, `@fontsource-variable/jetbrains-mono` 5.3.1,
  only for code, commands, endpoints and JSON.
- Scale: page titles (h2) clamp 1.7-2.4rem, the brand (h1) 1.25rem, card titles (h3) 1.08rem, body 1rem in explanations
  (68ch measure), 0.85-0.9rem for UI rows, 0.75rem for pills. `text-wrap: balance` on
  headings and `pretty` on paragraphs, with tabular numerals in tables and stats.

## Background and surfaces
- `--page-bg` treatment: the editor's dot grid on a cool grey, repeated inside every canvas so
  the visuals read as pieces of the n8n editor.
- Radius and shadow choices: 12px for cards, 8px for nodes and rows, 6px for small controls.
  Panels rest on the canvas with a short, soft two-layer shadow (`--shadow-node`), and lift a
  little on hover (`--shadow-lift`). Coloured states use a tinted full border plus a 6% tint
  (a `--tone` variable), never a bar down one side.

## Motion personality
- The one orchestrated moment:
  - The execution replay in `src/visuals/Canvas.jsx`. Every demo page, and the overview's
    "One run, replayed" card, redraw the real n8n execution and replay it in run order. Each
    node pulses while it runs, a packet travels along every incoming wire, then the node
    gets its check or error badge and the wire shows its item count. Waiting runs and loops
    replay in start-time order.
- Where GSAP is used, and what stays in CSS keyframes:
  - GSAP 3.15.1 with `@gsap/react` 2.1.2 (`useGSAP`, scoped, reverted on unmount) drives the
    replay timeline: `MotionPathPlugin` moves packets along the real SVG wire paths, and
    `tl.call` steps the node states. That needs sequencing and path motion that CSS cannot
    do cleanly. Small things (fade-up rows, pill pop-in, spinner, the request-flow diagram)
    stay as CSS keyframes.
- Reduced-motion behaviour:
  - `gsap.matchMedia()` skips the timeline under `prefers-reduced-motion: reduce` and shows
    the finished state at once (all badges, counts and the inspector). CSS entrances finish
    instantly; the loading spinner still turns, slowly.

## Generic defaults avoided
- The defaults this lab could have fallen into, and what it does instead:
  - Starter navy and cyan → the editor's light dot-grid canvas with n8n pink.
  - The SaaS card kit with an identical soft shadow → node-like panels whose borders and tints
    carry state (ok, bad, sub-node, runner) and canvases drawn from real executions.
  - Template chrome: no uppercase eyebrows, and the category chips that sat above every
    page title were removed. No arrows appended to buttons; mono is used only for code.
  - Unicode glyphs as icons (★ ⚠ ▶ ✓ ✗ and per-node symbols) → one drawn SVG icon set
    (`src/components/Icon.jsx`, 24-unit grid, 1.75-1.9 strokes) used for node types, status
    marks and buttons.

## Audit log
- `impeccable critique` / `typeset` / `polish` / `audit` (2026-12-06):
  - Ran `impeccable detect` on `src/App.css`. It found 6 "side-tab" and "border-accent-on-rounded"
    findings (pitfall, http-card, lane, page, model-call and probe boxes). All were replaced
    with tinted full borders through `--tone`; the same fix went to envelopes, compare boxes
    and `vblock-bad`. The detector now returns no findings.
  - Craft floor: hard 2px foot shadows replaced with soft offset shadows; Unicode icon glyphs
    replaced with a drawn icon set; eyebrow chips above h1 removed; `::selection`,
    caret, accent-color, scrollbar colour and tabular numerals themed; reduced-motion no
    longer freezes the loading spinner.
  - Typeset: explanation copy raised from 0.94rem to 1rem with a 68ch measure;
    `text-wrap: balance` on h1-h3 and `pretty` on p/li/dd.
  - Not changed: PRODUCT.md (impeccable init) was not written; this lab's product truth lives
    in the catalog and README.
- `web-design-guidelines` (2026-12-06), over `src/**/*.{jsx,css}`:
  - Added a skip link to the main content. It focuses `<main>` without changing the hash route.
  - Space and Enter on canvas nodes now call `preventDefault` (Space no longer scrolls the page).
  - Inputs got `name`, `autoComplete="off"`, `spellCheck={false}` on text and `inputMode` on numbers.
  - Search placeholder ends with "…".
  - Added `touch-action: manipulation` and an intentional tap highlight on controls.
  - Already compliant: no `transition: all`, `:focus-visible` rings everywhere, and the
    `.cnode` outline is replaced by a focus stroke. Status changes use `aria-live`, there are
    no click handlers on divs, and all labels use `htmlFor`.
  - Left as is: hash-based routing has no query-string state, and there is no
    `Intl.NumberFormat` for "ms" and "s" values. Both are acceptable for an English-only lab.
- `screenshot.sh` runs:
  - 2026-12-06, run 1: 4 phone overflows (#pitfalls, #suite, #code-js and #paired-items) from
    wide code blocks, the suite table and the flow SVG. Fixed with `min-width: 0` on grid
    children, a scrollable flow diagram, and hiding the endpoint column on phones.
  - Per-demo runs after pressing each button (custom Playwright script, desktop and phone)
    found two problems. Wire pills and node badges sat at the SVG origin because the CSS
    pop-in transform overrode the SVG `transform`; positioning moved to a wrapper `<g>`.
    The three error-handling canvases were cramped side by side, so they are stacked.
  - After the icon change, icons inherited `.canvas svg { width: 100% }` and filled the
    canvas footer. Fixed by excluding `.icon` and sizing it inline; short workflows are
    capped at about their natural width.
  - Known capture artifact: Chromium full-page captures show some animated chat rows blank;
    an element screenshot of the same state renders them, so this is not a page defect.
  - Final run: 22 screenshots, 0 problems (see the session log).
