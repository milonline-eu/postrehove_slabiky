# AGENTS.md — postrehove_slabiky

Czech syllable/word practice PWA (iOS home screen). No dependencies, no build step:
everything is static and served by GitHub Pages under the `/postrehove_slabiky/` subpath.

## Layout

- `index.html` — the whole app: CSS, three screens (chapter grid → practice → done),
  and all data. Chapter content lives in `const CHAPTERS` (keyed `1a1`…`5-4`,
  19 chapters × 16 words); `const ORDER` controls display order.
- `postrehovaci_slabiky.md` — READ-ONLY source of the word data. Chapters are derived
  from its blank-line-separated blocks; never edit it to change app data, and keep
  chapter word order consistent with its blocks.
- `sw.js` — offline shell cache. `postrehovaci_slabiky.md`, `plan.md`, and the PDF are
  never served.
- `plan.md` — historical planning notes, not app behavior.
- Icons (`icon-*.png`) — generated with Pillow `ImageFont.load_default(size=…)`;
  no TTF assets, no network.

## Invariants

- Every deploy that changes served files MUST bump `CACHE` in `sw.js`
  (`postrehove-slabiky-vN`). The fetch handler is cache-first across ALL caches, so
  keep the activate-time cleanup that deletes caches other than the current one —
  without it, devices keep the old app forever.
- All asset URLs must stay RELATIVE (`./`, `sw.js`, icons) — absolute paths break
  the Pages subpath.
- iOS PWA touch behavior is load-bearing: click listeners only (never `touchstart`),
  event delegation on the screen div, the advance listener registered inside
  `setTimeout(..., 0)` after showing the practice screen, and
  `100dvh` + `touch-action: manipulation` + `user-select: none`. The rapid-tap guard
  in `onTap` must never swallow a round's first tap (`lastTap` starts at `-Infinity`
  and resets per round — `performance.now()` is near 0 at page load).
- Chapter grids must stay reachable on phone viewports: `.grid` is scrollable
  (`overflow-y: auto`, `flex: 1` inside a `min-height: 0` screen); `html, body` are
  `overflow: hidden`.

## Verification

- `node test.js` — dependency-free test suite (Node ≥ 18). Covers:
  19 chapters × 16 words = 304; words consecutive and in order vs `postrehovaci_slabiky.md`;
  ORDER/CHAPTERS key set; sw.js CACHE scheme + stale-cache cleanup; and the full app flow
  (the app's own `<script>` blocks run in a `vm` context over a DOM stub with a controlled
  clock): round start, first-tap-not-swallowed regression, 250 ms rapid-tap guard,
  done-screen elapsed time, title-tap back navigation.
- Manual/local check: `python3 -m http.server 8000` in this directory
  (the service worker only registers on `localhost`/https) and check in a browser
  before pushing. The service worker caches aggressively on localhost too — unregister
  it / clear caches when testing changes to `index.html` or `sw.js`.
- Live site: `https://milonline-eu.github.io/postrehove_slabiky/`. After a push, Pages
  needs ~1 min to rebuild; verify with a hard reload.
- Data sanity: 19 chapters × 16 words = 304 total; every chapter's words must appear
  consecutively in `postrehovaci_slabiky.md` in chapter order.

## Repo conventions

- Remote `git@github.com:milonline-eu/postrehove_slabiky.git`, branch `main`.
  No `gh` CLI; push with plain git using user-supplied credentials — never guess.
- One logical change per commit.