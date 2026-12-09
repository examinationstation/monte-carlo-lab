# Wave 14 spec (user's request, 2026-12-08), condensed

Hard constraint: do NOT change the simulation math or outputs. Same-seed regression must match (`frontend/scripts/wave13/regression.mjs --compare docs/verify/wave13-baseline.json`). No file under `backend/` changes. UI only.

Phase 2 must fix the top 10 in `docs/appeal-review.md` plus all of the following.

## Colours (more customer-appealing)
- Refine the palette to feel warm, calm, trustworthy, not sterile or harsh. Test 2 to 3 palette options on reviewers, keep the winner.
- Keep meaning-based colours (gain/loss, percentile bands, risk) consistent.
- Everything in tokens, AA contrast in light and dark.

## Simplicity
- A new user runs their first simulation in under 10 seconds with no instructions.
- Smart defaults and presets (Conservative / Balanced / Aggressive).
- Progressive disclosure: advanced inputs hidden until opened.
- Remove or merge any element the review says is unclear or unused.

## Transitions and motion (much more)
- Smooth page/section transitions; staggered fade/slide-in on load.
- Paths draw in progressively; the fan chart morphs smoothly when inputs change.
- Charts transition between views (paths, fan, histogram) instead of jumping.
- Stat numbers count up/down to new values.
- Hover and press micro-interactions on every control, card and button.
- Skeleton loaders instead of spinners.
- Timing 150 to 400 ms, ease-out or spring, nothing bouncy or slow.
- `prefers-reduced-motion`: fully usable reduced version.

## Hyperrealism / polish
- Depth via subtle layered shadows, soft borders, light surface texture. Realistic; no glass, no neon.
- Charts: crisp anti-aliased lines, soft gradient fills under bands, refined grid and axis.
- One high-quality icon set (we use lucide), plus a favicon and social preview image.
- Pixel-level consistency: alignment, spacing, sizes on the grid.

## Interactivity (much more)
- Live re-simulation as sliders move (debounced), chart updates in place.
- Hover a path to highlight it and dim others, tooltip with value and percentile.
- Click a histogram bar to highlight the paths that ended in that range.
- Drag on the chart to zoom a time range; double-click resets.
- Compare mode: save a scenario and overlay it against the current one.
- Shareable URL storing the inputs; export results (CSV/PNG).
- Keyboard shortcuts for run, reset, toggle view; full keyboard access.

## Phase 3 testing
- Same-seed regression unchanged.
- Unit/component and e2e tests for every new interaction, with edge cases (0, 1, 10,000+ paths; 0 volatility; invalid input).
- Performance: smooth animation (aim 60 fps), no frozen tab at large path counts.
- Visual check light/dark, desktop/mobile vs before screenshots.
- Zero console errors; build and lint pass in a clean environment.
- Re-review with the same blind personas: new beats old in every category, and matches or beats the competitor average on appeal (first impression, colour), simplicity and interactivity. Editors (design, a11y, code cleanup) that did not build the code.

## Deliverables
`docs/appeal-review.md` with before and after scorecards; revamped UI on `wave14-appeal-revamp`; before/after screenshots and a short screen recording of key interactions; a short report (`docs/verify/wave14.md`).
