# Wave 13 builder brief: design system revamp

Spec: `docs/design-system.md` (tokens, type, components, charts, layout). Plan and ownership: `docs/plans/wave13.json`. Context: `docs/review/wave13-inventory.md` (where every colour, 3D chart and test lives), `docs/design-research.md`, `docs/LESSONS.md`.

## Rules (all tasks)

1. **UI only.** Do not edit `backend/**`, `frontend/src/api/**`, `frontend/src/snapshot/replay.ts`, or anything that changes a request body. `simStore.toRequest()` and every other request builder must return byte identical JSON for identical inputs. New UI state (selected percentile, view toggle, outcome target, auto update) lives outside the request.
2. **Ownership is law.** Edit only files your task owns. Need a change elsewhere? Say so in your report, do not edit.
3. **No colour literals** (hex, `rgb()`, `hsl()`, named colours) in `.ts/.tsx`. Use token classes (below), `var(--token)`, or `readThemeTokens()` / `useThemeTokens()` plus `withAlpha()` in chart code. No `linear-gradient` / `radial-gradient` anywhere, `theme.css` included, after 13a.
4. **No purple.** No `cyan`, `violet`, `accent-1`, `accent-2`, `grad`, `btn-grad`, `glass`, `lozenge`, `coin`, `stat-glow`, `grad-text`, `mega` class or token in code you own by the end of your task.
5. **Type scale only:** `text-xs`, `text-sm`, `text-base`, `text-lg`, `text-xl`, `text-2xl`. No `text-[..]`, `text-3xl` or larger, no `font-display`, weights 400/500/600 only (`font-normal`, `font-medium`, `font-semibold`). Numbers get `num` (tabular). Ids, seeds, code: `font-mono`.
6. **Spacing** on the 4 px grid: prefer `1 2 3 4 6 8 12 16`. Radius via `rounded-sm` (4), `rounded-md` (6), `rounded-lg` (8) only. No shadows on cards.
7. **Numbers** only through `lib/format.ts`. Delete local `fmtPct`, `price()`, `toFixed`, `toLocaleString` helpers in files you own.
8. **No 3D.** Replace every gl3d chart you own with the 2D equivalent in design-system section 5, remove its 2D/3D toggle and camera controls, and delete its 3D figure code and 3D tests (replace with tests of the 2D figure). Keep exported function names your view imports only if still used.
9. **Words:** no visible underscores, hyphens between words, en or em dashes; use `MINUS`, `MISSING`, `plainWords` from `lib/words.ts`. Percentiles in words ("5th percentile", "median"). Do not raise any word budget; if new labels push a view over, cut other words first and report the count.
10. **Motion** only with `--dur-*` / `--ease-*` tokens, gated by `useReducedMotion()`; no springs, no scale or translate on hover or press.
11. **Layout:** every grid/flex parent of a chart or table has `min-w-0` / `minmax(0,1fr)`. Check 375, 768, 1280 and 1440 px.
12. **Accessible names are test contracts.** Before renaming a label or aria-label, grep `frontend/e2e` and `frontend/tests` for it; list renames in your report.
13. **Write files with the Write/Edit tools** (no `Set-Content`, no BOM). Python is `backend\.venv\Scripts\python.exe`. No installs, no `git push`, no commits.
14. Verify with the command in your task (from `frontend/`): `npx tsc --noEmit -p tsconfig.app.json`, `npm run lint` (0 errors), `npx vitest run <your test paths>`. Report the real output counts.

15. **Every 13b task verifies with** its own vitest paths, then the full `npx vitest run` (no new failures compared with the end of 13a; list any pre existing ones), `npm run build`, and a grep over its owned files showing no hex, `rgb(`/`hsl(` or gradient literal, for example `grep -rnE "#[0-9a-fA-F]{3,8}|rgba?\(|hsla?\(|gradient" <owned paths>` (only non colour matches such as ids or anchors may remain, and must be listed).
16. **Zero console noise.** `tests/setup.ts` fails a test on any `console.error` or `console.warn` (documented allow list in that file only, each entry with a reason). Do not silence warnings by mocking console in your own tests.
17. **13c cleanup never changes a `data-testid`, accessible name, element id (for example `#cb-horizon`) or DOM role.**

## Shared contracts (built in 13a, read only for everyone else)

13a runs as two parallel tasks. `w13-tokens-format` builds tokens, Tailwind aliases, fonts, `lib/format.ts`, the chart theme and `tests/setup.ts`. `w13-kit-shell` builds the components and shell. Both build against the names below, which are fixed: neither may rename or add a token or class the other relies on without the orchestrator.

### Tokens (CSS variables, `theme.css`)
`--bg --surface --surface-2 --border --border-strong --control-border --text-1 --text-2 --text-3 --accent --accent-hover --on-accent --accent-soft --focus-ring --gain --loss --warning --gain-soft --loss-soft --warning-soft --c1..--c8 --grid --band-tail-alpha --band-outer-alpha --band-inner-alpha --path-alpha --shadow-pop --scrim --radius-sm --radius --radius-lg --dur-fast --dur-base --dur-slow --ease-out --ease-in --font-sans --font-mono`.
Legacy aliases kept during 13a/13b only (13c deletes): `--text`=`--text-1`, `--text-dim`=`--text-2`, `--up`=`--gain`, `--down`=`--loss`, `--warn`=`--warning`, `--info`=`--accent`, `--elevated`=`--surface`, `--accent-1`=`--accent`, `--accent-2`=`--c2`, `--panel`=`--surface`, `--panel-border`=`--border`, `--font-display`=`--font-sans`.

### Tailwind aliases (`@theme inline`)
Colours: `bg`, `surface`, `surface-2`, `line` (border), `line-strong`, `control` (control border), `ink` (text-1), `ink-2` (text-2), `muted` (text-3), `accent`, `accent-hover`, `on-accent`, `accent-soft`, `gain`, `loss`, `warning`, `gain-soft`, `loss-soft`, `warning-soft`. So: `bg-surface`, `text-muted`, `border-line`, `bg-accent text-on-accent`, `text-gain`, `bg-loss-soft`.
Legacy, removed in 13c: `up`, `down`, `warn`, `info`, `cyan`, `violet`, `hover`, `elevated` (all mapped to the new tokens).
Font sizes: the six above (`--text-*: initial` first). Radius: `rounded-sm` 4, `rounded-md` 6, `rounded-lg` 8.

### Base classes (`theme.css`)
`.num` (tabular lining figures), `.card` (surface, border, radius 8, padding 16), `.card-interactive` (adds hover border and focus ring), `.field` (input look), `.skeleton`, `.sr-only` (Tailwind), `.view-enter` (200 ms fade). `.lift`, `.press`, `.stagger`, `.glass`, `.lozenge`, `.plate-*` become no-op or plain-card styles in 13a and are deleted in 13c; do not add new uses.

### `lib/format.ts`
```ts
export type SignMode = 'auto' | 'always' | 'never'
export interface NumOpts { dp?: number; sign?: SignMode; compact?: boolean }
export function fmtNumber(n: number | null | undefined, o?: NumOpts): string   // dp default 2
export function fmtInt(n: number | null | undefined): string                     // 100,000
export function fmtPrice(n: number | null | undefined, o?: NumOpts & { currency?: string }): string // $1,234.50, −$12.30, compact ≥ 1e6
export function fmtCompact(n: number | null | undefined, o?: { currency?: boolean; dp?: number }): string // $12.3k, 4.5B
export function fmtPct(fraction: number | null | undefined, o?: NumOpts): string // dp default 1
export function fmtProb(p: number | null | undefined, o?: { dp?: number; exact?: boolean }): string // <0.1%, >99.9%; exact: 0 -> 0.0%, 1 -> 100.0%
export function fmtRatio(n: number | null | undefined, dp?: number): string     // 1.20
export function fmtDays(days: number | null | undefined, periodsPerYear?: number): string // 252: '504 trading days (2.0 years)'; 365 (crypto): '730 days (2.0 years)'
export function fmtSeed(n: number | null | undefined): string                     // no separators
export function fmtPercentile(p: number): string                                  // 5th percentile, median
export function annualDrift(muDaily: number, ppy: number): number                 // mu*ppy
export function dailyDrift(muAnnual: number, ppy: number): number
export function annualVol(sigmaDaily: number, ppy: number): number                // sigma*sqrt(ppy)
export function dailyVol(sigmaAnnual: number, ppy: number): number
export { MINUS, MISSING } from './words'
```
Every function returns `MISSING` for null/NaN/±Infinity, uses U+2212 for negatives, never emits a hyphen. Known answer tests for every example in design-system section 6, plus round trip `dailyDrift(annualDrift(x)) === x` within 1e-15 relative.

### Kit components (`components/index.ts`)
- `SliderField` (new, `components/Slider.tsx`):
```ts
interface SliderFieldProps {
  label: string; value: number | null
  onChange: (v: number) => void          // live while dragging or typing (cheap previews only)
  onCommit?: (v: number) => void         // pointer release, key step, Enter, blur
  min: number; max: number; step: number
  scale?: 'linear' | 'log'               // log: slider position maps to log10(value)
  unit?: string                          // suffix in the field, e.g. '%', 'days'
  format?: (v: number) => string         // readout text for aria-valuetext
  help?: string; error?: string; disabled?: boolean
  marks?: { value: number; label: string }[]   // quick chips under the track (1Y 3Y 5Y 10Y)
  testId?: string                        // data-testid on the wrapper; inner range gets `${testId}-range`, field `${testId}-field`
  id?: string                            // id of the number field (the horizon keeps id="cb-horizon")
  toPosition?: (v: number) => number     // custom slider mapping; the paths slider passes SimForm nToPos
  fromPosition?: (p: number) => number   //   and posToN so 10000 maps back to exactly 10000
  sliderMin?: number; sliderMax?: number // visual slider range when narrower than min..max (the field validates min..max)
}
```
  `onCommit` is never called when the committed value equals the value at the start of the interaction; empty or NaN input never commits and shows `error`.
  Both the range (`role=slider`) and the number field (`role=spinbutton`) are named by the same visible label. Tests query `getByRole('slider', { name })` / `getByRole('spinbutton', { name })`; `getByLabel(name)` is ambiguous and must not be used for these.
- `StatCard` (new name; `StatTile` stays as an alias export until 13c, same props):
```ts
interface StatCardProps {
  label: string; value: number | ReactNode | null | undefined
  format?: (n: number) => string; unit?: string
  tone?: 'neutral' | 'gain' | 'loss' | 'warning' | 'accent'   // legacy 'up' | 'down' | 'warn' | 'info' accepted until 13c
  delta?: number | null; deltaFormat?: (n: number) => string  // signed change line with arrow icon
  hint?: ReactNode; help?: string; icon?: LucideIcon
  size?: 'md' | 'lg'
  countUp?: boolean   // default true: tween previous to new over 300 ms; off under reduced motion and in tests
  testId?: string     // default 'stat-tile'
}
```
  `StatGrid({ children, min = 180 })` auto fits.
- `Switch({ label, checked, onChange, testId, disabled? })`: `role="switch"`.
- `useCountUp(target, enabled, ms = 300)`: tweens from the previously shown value on every change; first value shows immediately.
- `ChartTooltip({ x, y, header, rows: { label, value, swatch?, tone? }[], visible, containerRef })`, `data-testid="chart-tooltip"`.
- `Card({ title?, subtitle?, actions?, children, interactive?, testId?, as? })`, `Panel` (= Card with sections), `ChartCard` (same props as today; `mode`, `onModeChange`, `modeLabels`, `cameraRef` become ignored no-ops in 13a and are removed in 13c), `TableCard`, `Segmented`, `Tabs`, `Button` (`primary | secondary | ghost | danger`, sizes `sm | md | lg`), `NumberField`, `TextField`, `SelectField`, `CheckField`, `Switch` (new), `Badge`, `SampleBadge`, `Tooltip`, `InfoTip`, `Dialog`, `EmptyState`, `ErrorState`, `Notice`, `Skeleton`, `JobProgress`, `ProgressBar`, `PageHeader`, `ControlCard`, `FormSection`. Props of existing components do not change except where noted.
- `Plate`, `GroupArt`, `Tilt`, `Magnetic`, `PointerSheen`, `HeroArt`, `Backdrop`: still exported after 13a as inert shims (Plate = Card, the rest render children or null). 13b views stop importing them; 13c deletes them.

### Chart theme (`charts/plotTheme.ts`)
- `ThemeTokens` gains `surface2, border, borderStrong, text3, gain, loss, warning, accentSoft, bandAlpha: { tail, outer, inner }, pathAlpha`; `up/down/warn/info/accent2/textDim/panel/elevated` stay as aliases until 13c.
- `plotBaseLayout(t)` implements design-system 5.1 (y grid only, no axis lines, 12 px fonts, modebar off).
- `crosshairX(t)` returns x axis spike settings (5.2). `hoverLabel(t)` returns the themed Plotly hoverlabel.
- `fanColors(t)` returns `{ tail, outer, inner, median, mean, start, target, stop, path, pathHover, history }` as rgba strings.
- `histColors(t)` returns `{ bar, below, above, percentile, start, target }`.
- `sequentialScale(t)`, `divergingScale(t)` per 5.5; `categorical(t, i)` = `t.c[i % 8]`; `dashFor(i)`.
- `sceneLayout`, `surfaceLighting`, `CAMERA_PRESETS` stay until 13c (deprecated), then go.
- `charts/index.ts` (owned by w13-sim in 13b) drops no export that a file outside w13-sim uses until 13c.
- `usePlotly` config: `displaylogo: false`, `displayModeBar: 'hover'`, modebar buttons limited to PNG, reset axes, fullscreen.

## Data testids

Keep (tests and e2e depend on them): `stat-card`, `stat-tile`, `metric-card`, `panel-fan`, `panel-volfan`, `panel-regime`, `panel-assets`, `panel-correlation`, `panel-distribution`, `sim-empty`, `sim-cancelled`, `cancelled`, `sample-banner`, `meta-line`, `model-details`, `engine-params`, `estimate-text`, `size-hint`, `conf-readout`, `error-state`, `top-bar`, `mega-menu`, `mobile-sheet`, `section-tab`, `page-eyebrow`, `home-stat`, `home-stat-pending`, `intro-illustration-note`, `gallery-*`, `bt-results`, `backtest-view`, `sec-*`, `forecast-results`, `leaderboard`, `quantile-fan`, `optimise-results`, `trials-table`, `plateau-verdict`, `run-detail`, `run-diff`, `run-row`, `regime-view`, `regime-chart`, `asset-fans`, `asset-mini`, `diagnostics-table`, `calibration-card`, `wave-progress`, `tail-table`, `tail-row`, `state-row`, `strategy-params`, `mode-params`, `split-warning`, `split-result-warning`, `api-reference`, `diff-count`, `cell-count`, `verdict-label`, `headline-period`, `mini-timeline`, `metric-grid`, `pbo-gauge`.
Retire (3D or decoration; remove from code and tests together): `home-terrain`, `hero-art`, `header-wash`, `mega-art`, `terrain-chart`, `path-cloud`, `path-cloud-frame`, `regime-cloud`, `panel-density-surface` (becomes `panel-density-heatmap`), `surface-plot` / `surface-chart` (become `surface-heatmap`).
New (simulator): `sim-inputs`, `s0-readout`, `slider-drift`, `slider-vol`, `slider-horizon`, `slider-paths`, `seed-field`, `auto-update`, `stale-chip`, `sim-chart`, `view-toggle`, `chart-readout`, `chart-tooltip`, `outcome-histogram`, `percentile-select`, `outcome-target`, `prob-below-start`, `prob-below-target`, `percentile-table`.

## Simulator specifics (w13-sim)

- Request body safety (all tested):
  - (a) SliderField never calls onCommit when the value is unchanged;
  - (b) drift and volatility write an override only if the committed DAILY value differs from the fitted one (compare the converted daily value, not the annual display);
  - (c) the paths slider reuses SimForm `nToPos` / `posToN`, so 10000 maps back exactly;
  - (d) store field types are unchanged (`seed` and `horizon` keep their current types); `display_paths` stays 300 and has no UI;
  - (e) horizon accepts 1 to 2520 in the field; the slider range is visual only; the field keeps `id="cb-horizon"`;
  - (f) a test mounts the simulator, focuses and blurs every field, then asserts `toRequest()` deep equals the `ui.requests[0].request_body` literal of `docs/verify/wave13-baseline.json` (copied into the test).
- Snapshot replay: when replay is active (`src/snapshot/replay.ts` says so), Auto update is off and hidden; vitest covers it.
- Inputs: S0 read only (`result.S0`, labelled "Start price", with date of the last close; before a run "Fetched on run"). Drift and volatility sliders only when the engine's `param_keys` include `mu` / `sigma`; shown in annual % (`annualDrift`, `annualVol` with `data.periods_per_year`, 252 equities, 365 crypto), stored as DAILY values in `overrides` (the existing `engine_params` path). Untouched = no key sent; "Reset to fitted" deletes the key. Before the first result they are disabled with "Run once to fit the model". Horizon slider 21 to 2520 days with 1Y 3Y 5Y 10Y marks; paths log slider 1,000 to 100,000; seed number field plus "New seed".
- Auto update (switch, default on): after a first result, a committed change re-runs 400 ms after the last commit, cancelling any in flight run (`sim.cancel()` then `sim.run()`, same code path as the Run button). It never auto runs when the estimate would go to background (n_paths × horizon > 5e6 or estimate > 10 s); then a `stale-chip` "Inputs changed, run to update" shows. Dragging (onChange) never runs.
- Main chart (`charts/sim/`): Fan | Paths toggle; draw in; crosshair + ChartTooltip from `quantiles` and `display_paths`; hover a path highlights it; keyboard crosshair; readout line. Keep `scattergl` for paths (e2e waits for it).
- Histogram: `terminal_hist`; percentile select (5th, 25th, median, 75th, 95th from the last `quantiles` column; other values via `histQuantile`); "Chance to end at or below start" = `1 − stats.p_up` (exact, `fmtProb(x, { exact: true })`; backend `p_up` counts end > S0); P(end below target) = `histCdf(target)` labelled "from the histogram". The outcome target is UI only and defaults to the request target if set.
- Panels (w13-sim-panels, not w13-sim): VolFan, AssetFans, CorrelationHeatmap, DiagnosticsTable and RegimeChart keep their exported names and props; w13-sim only places them in the details disclosure.
- Required tests in `tests/sim/**`: 0 display paths and 1 path; sigma 0 (all quantiles equal, single bin histogram, no NaN anywhere); negative drift; empty or NaN field input (no commit, error shown); n_paths 100000 at horizon 2520 (no auto run, stale chip); Fan/Paths toggle trace sets; count up with IS_TEST overridden (tween reaches the target); `tests/sim/perf.test.ts`: building the Paths figure for 500 paths by 2521 steps takes under 50 ms (median of 5 runs after one warm up).
- Stat cards (4): median end price (with delta vs start), chance of gain, 95% VaR, chance of touching the stop (warning tone) or max drawdown median when no stop.
- Test: `toRequest()` for the default state and three edited states equals a recorded JSON literal in the test (byte identical to Wave 12).

## Tests to update (each task owns its own; full list in inventory section 7)
- 13a w13-tokens-format: `tests/shell/tokens.test.ts` (new token names and the section 1.8 pairs, IBM Plex rule), `tests/setup.ts` (console guard), `tests/lib/format.test.ts`, `tests/charts/**`. 13a w13-kit-shell: `tests/shell/backdrop.test.tsx` (delete or assert shims), `tests/shell/motion.test.tsx` (Tilt/Magnetic/PointerSheen are inert), `tests/shell/kit.test.tsx`, `tests/kit/**`, new `tests/kit/slider.test.tsx`, `tests/kit/statcard.test.tsx`.
- 13b: the `tests/<view>/**` files named in your task; 3D tests become 2D figure tests. w13-sim-panels owns `tests/charts2.test.tsx` and `tests/panels/panels.test.tsx`.
- 13c2 (w13-e2e): console `warning` collected as well as errors (allow list in the spec file with reasons); drift slider commit sends exactly one POST and the chart, stat cards and histogram readouts change; keyboard only: Tab to the chart, ArrowRight shows `chart-tooltip`; time from `/api/simulate` response to first paint of the Paths view at 100,000 paths and horizon 2520 under 1.5 s, written to `docs/verify/wave13-perf.md`; Simulate word cap raised to the measured count with the number and reason recorded in the spec.
- 13c: `e2e/**` (role based slider queries, no `3D cloud`, no `canvas` waits for removed charts, `gl3d.spec.ts` deleted or turned into a "no WebGL scene" check, `layout.spec.ts` contrast pairs, word caps), guard tests (no hex, no gradients, no out of scale text sizes, no `cyan|violet|grad` classes, no `toFixed` outside `lib/format.ts`), bundle check.
