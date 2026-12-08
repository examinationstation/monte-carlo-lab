# Wave 14 builder brief: appeal revamp (colour, motion, depth, interactivity)

Spec: `docs/plans/ui_wave14_spec.md`. Review and top 10 fixes: `docs/appeal-review.md` (reviewer detail in `docs/review/wave14-appeal-r1.md` to `r4.md`). Plan and ownership: `docs/plans/wave14.json`. Design system: `docs/design-system.md` (Wave 13 "Plain Ledger"; Wave 14 amends sections 1, 3 and 4, see below). Lessons: `docs/LESSONS.md` (read the Wave 12 and Wave 13 entries). Format and style of earlier waves: `docs/plans/ui_wave13_brief.md`.

The job is not to rebuild the product. Reviewers already rate our colour, simplicity and credibility highly. Close the gaps in polish, motion and first impression, and do not lose the calm.

## Rules (all tasks)

1. **UI only. The backend must not change.** Do not edit `backend/**`, `frontend/src/api/**` or `frontend/src/snapshot/replay.ts`. For identical inputs, `useSimStore.getState().toRequest()` must return byte-identical JSON before and after Wave 14. The same-seed regression must still pass: `node scripts/wave13/regression.mjs --compare ../docs/verify/wave13-baseline.json`. All new state is UI only (view mode, selection, presets, scenarios, zoom, palette, URL sync) and never reaches the request except through the existing store actions a user could already trigger.
2. **Ownership is law.** Edit only the files your task owns. Need a change elsewhere? Say so in your report and do not make it. A new file counts as owned only if it matches one of your `owns` entries.
3. **No installs, no git.** Do not edit `package.json` or the lockfile, run `npm install`, commit, or push. `framer-motion` (v14) and `lucide-react` are already installed. Prefer CSS transitions and `requestAnimationFrame`. Use framer-motion only inside `components/motion/**`.
4. **Tokens only.**
   - No colour literals (hex, `rgb()`, `hsl()`, named colours) in `.ts` or `.tsx`.
   - In `theme.css`, colour literals live only inside the token blocks (the two base blocks and, until the prune task, the palette blocks).
   - Chart code uses `readThemeTokens()` or `useThemeTokens()` plus `withAlpha()`.
   - **No CSS gradients** (`linear-`, `radial-` or `conic-gradient`) anywhere. The guard test enforces this.
   - The only gradient allowed is Plotly's `fillgradient` attribute on band traces in `charts/sim/fanFigure.ts`. The surface texture is an SVG noise data URI, not a gradient.
5. **Type scale.**
   - Use `text-xs` to `text-2xl` only.
   - The new display sizes are the CSS classes `.type-kpi` (32/40) and `.type-display` (40/48, 32/40 below 768 px). They are defined in `theme.css` and are not Tailwind sizes.
   - No `text-[..]`, no `text-3xl` or larger, no `font-display`.
   - Weights 400, 500 and 600 only. Numbers get `num` (tabular figures).
6. **Numbers.**
   - Format only through `lib/format.ts`.
   - Negatives use U+2212 (`MINUS`), and `MISSING` stands for absent values.
   - No `toFixed`, `toLocaleString` or `Intl.NumberFormat` outside `lib/format.ts`.
7. **No invented numbers.**
   - Every number on screen comes from a result, a fitted parameter, a user input, or a documented preset multiplier.
   - The Welcome fan is a labelled client-side illustration (`intro-illustration-note` stays).
   - The social preview image carries no prices, axes or statistics.
   - Sample data stays labelled `SAMPLE`.
8. **Words.**
   - Visible text has no underscores, and no hyphens or en/em dashes used as punctuation or between words. Write "two year", not "two-year".
   - Use `plainWords`, `MINUS` and `MISSING` from `lib/words.ts`.
   - Percentiles in words ("5th percentile", "median").
   - `Research and education tool. Not investment advice.` stays in the footer on every view.
   - The "Research only" chip stays on page headers.
9. **Accessible names are test contracts.**
   - Before renaming any label, `aria-label`, `data-testid`, role or element id (`#cb-horizon`, `#cb-seed`, `#cb-symbol` and `GLOBAL_SYMBOL_ID` must stay), grep `frontend/e2e` and `frontend/tests` for it. List every rename in your report.
   - A new `aria-label` must not contain an existing field label as a substring that a loose `getByLabel` would match. See the "About X" lesson.
10. **Accessibility.**
    - Meet WCAG AA in light and dark, and in every palette while palettes exist.
    - Hit areas are at least 44 × 44 px on touch (`pointer: coarse`) and in the top bar. Elsewhere on desktop the minimum is 32 px.
    - Everything is reachable by keyboard with a visible focus ring. Every pointer interaction on a chart has a keyboard equivalent.
    - `aria-live` announces run completion and selection changes, but never pointer hover.
11. **Motion** follows the motion spec below. Every animation is gated: CSS by the reduced motion block, JS by `useMotionPrefs()` (or `useReducedMotion()`). Under reduced motion the UI is fully usable and shows final states immediately.
12. **Layout.** Every grid or flex parent of a chart or table has `min-w-0` or `minmax(0,1fr)`. Check widths of 375, 390, 768, 1280 and 1440 px, in light and dark.
13. **Zero console noise.** `tests/setup.ts` fails any test that logs `console.error` or `console.warn`. Do not mock console in your tests to hide it. The e2e specs also fail on browser console errors.
14. **Write files with the Write and Edit tools** (no `Set-Content`, no BOM). Python is `backend\.venv\Scripts\python.exe`.
15. **Verify before reporting.** From `frontend/`, run:
    - `npx tsc --noEmit -p tsconfig.app.json`
    - `npm run lint` (0 errors)
    - `npx vitest run <your paths>`, then the full `npx vitest run`, listing any failure outside your files by cause
    - `npm run build` for any task that changes `src/`

    Report the real counts. A builder's report is not proof: the orchestrator reruns everything.
16. **Performance budget.**
    - No per-frame Plotly `react` of the whole figure. Animations restyle only the traces that change, or animate HTML/SVG/CSS overlays.
    - Hovering never redraws the figure.
    - Drawn points per path stay decimated (`PATH_DRAW_POINTS`).
    - Target 60 fps: p95 frame time of 20 ms or less, and no long task over 100 ms during a slider drag or the draw in at 10,000 paths and horizon 252. At 100,000 paths and horizon 2520 the tab never freezes (no long task over 300 ms after the response), and the Paths first paint stays under 1.5 s.

## Motion spec

### Tokens (CSS in `theme.css`, mirrored in JS by `components/motion/tokens.ts`; a test checks they match)

| Token | Value | Use |
|---|---|---|
| `--dur-fast` | 150 ms | hover, press, focus ring, colour and shadow steps, chip toggle |
| `--dur-base` | 220 ms | menus, tooltips, tab indicator, dialog in and out, view fade, chart view swap, skeleton to content |
| `--dur-slow` | 320 ms | card and section reveal, stagger items, band morph between runs, histogram bar grow |
| `--dur-draw` | 400 ms | path and band draw in, count up of numbers. Nothing runs longer than this. |
| `--ease-out` | `cubic-bezier(0.22, 1, 0.36, 1)` | entering, value changes (default) |
| `--ease-in` | `cubic-bezier(0.4, 0, 1, 1)` | exits |
| `--ease-in-out` | `cubic-bezier(0.65, 0, 0.35, 1)` | morphs between two states (fan morph, view swap) |
| `--ease-spring` | `cubic-bezier(0.34, 1.12, 0.64, 1)` | press release and chip select only (overshoot at most 2%) |
| `--stagger` | 40 ms | step between staggered items; at most 6 items stagger, the rest appear with the 6th |

JS mirror (`components/motion/tokens.ts`):

```ts
export const MOTION = { fast: 150, base: 220, slow: 320, draw: 400, stagger: 40, staggerMax: 6 } as const
export const EASE = {
  out: [0.22, 1, 0.36, 1],
  in: [0.4, 0, 1, 1],
  inOut: [0.65, 0, 0.35, 1],
  spring: [0.34, 1.12, 0.64, 1],
} as const
export const easeCss = (k: keyof typeof EASE) => `cubic-bezier(${EASE[k].join(', ')})`
```

### Rules

- Durations are 150 to 400 ms only. Use ease-out or the token spring. Nothing bounces, loops (except the skeleton shimmer), parallaxes or follows the pointer.
- **Hover:** cards with `.card-interactive` and `.hover-lift` rise 1 px (`translateY(-1px)`) and step from `--shadow-1` to `--shadow-2`.
- **Press:** buttons and chips with `.pressable` scale to 0.98 on `:active` and release with `--ease-spring`. Inputs get a border and focus ring transition only.
- **Load:** page sections stagger in: opacity 0 to 1 and `translateY(8px)` to 0, `--dur-slow`, `--stagger` between items. This plays once per view mount, never on re-render.
- **Run choreography (simulator):**
  1. Run pressed: the button shows the spinner state at once.
  2. On the first run, a skeleton fan (`SkeletonFan`) plus "Simulating 10,000 paths" (the real `n_paths`) appear within `--dur-fast`. On a rerun, the old result dims to 60% with a thin progress line.
  3. Result: the paths and bands draw in from left to right (`--dur-draw`, `--ease-out`).
  4. The KPI numbers count up after a `MOTION.slow` delay (`--dur-draw`).
  5. The verdict line and band labels fade in last (`--dur-base`).
- **Morph:** when a new result has the same number of steps as the shown one, the bands and the median tween from the old values to the new ones (`--dur-slow`, `--ease-in-out`), restyling the band traces only. Paths cross-fade. With a different number of steps there is no morph; the chart draws in.
- **View swap** (Fan, Paths, Histogram): Fan to Paths cross-fades the band and path layers inside one figure (`--dur-base`). To or from the Histogram, the chart card's body cross-fades with a 6 px slide (`ViewSwap`, `--dur-base`, `--ease-in-out`). The card height never jumps.
- **Reduced motion:** `@media (prefers-reduced-motion: reduce)` in `theme.css` and `html[data-motion="off"]` both set every `--dur-*` to 0 ms and remove transforms. JS reads `useMotionPrefs().reduced` and then skips draw in, morph, count up, stagger and view transitions, showing final states immediately. Skeleton shimmer becomes a static block. Tests run with motion off (`IS_TEST`), unless a test turns it on with `setMotionInTest(true)`.

## Depth and colour (Wave 14 amendments to design-system sections 1 and 3)

- **Depth tokens**, present in every palette and theme block:

  | Token | Use |
  |---|---|
  | `--shadow-1` | resting card: two layers, a 1 px contact shadow plus a soft 8 px ambient shadow |
  | `--shadow-2` | hover or raised: two layers |
  | `--shadow-3` | popovers, dialogs, sticky bars (replaces `--shadow-pop`, which stays as an alias) |
  | `--border-soft` | card border, about half the contrast of `--border` |
  | `--surface-raised` | KPI cards and the hero chart panel |
  | `--surface-texture` | an SVG `feTurbulence` noise data URI at opacity 0.04 or less, used as `background-image` on `body` only; `none` under `forced-colors` |
  | `--texture-opacity` | |

  Dark shadows are darker and tighter, light shadows are softer and wider. No glass, no blur backdrop, no glow, no neon.
- **Palettes.** There are three candidates, switched by `data-palette` on `<html>`:

  | Palette | Character |
  |---|---|
  | `ledger` | The current palette refined. Lives in the two base blocks, so it is the default with no attribute. |
  | `linen` | Warm stone neutrals with a deep slate blue accent. |
  | `harbor` | Warm sand neutrals with a deep sea teal accent. |

  - The accent hue must stay clearly apart from gain green, loss red and warning amber.
  - Gain, loss, warning, band, path and histogram tokens keep their hue families in every palette. Only their lightness may move to keep AA.
  - Never use purple, violet, indigo or cyan, either as names or as hues.
  - Every palette block defines exactly the same set of tokens as the base block (a test asserts this).
- Selection order:
  1. `?palette=<id>` in the query string or in the hash query
  2. localStorage `omega-palette`
  3. `ledger`

  The override persists. `html[data-palette]` is absent for `ledger`.
- The palette blocks are temporary. After the orchestrator records the winner in `docs/DECISIONS.md`, the `w14-palette-prune` task folds it into the base blocks and deletes the rest.

## Interface contracts (fixed: parallel tasks build against these names)

### `theme.css` classes (w14-tokens builds them; everyone uses them)

| Class | Effect |
|---|---|
| `.card` | Now `--surface`, a 1 px `--border-soft` border and `--shadow-1`; radius and padding unchanged |
| `.card-raised` | `--surface-raised` and `--shadow-2` |
| `.card-interactive` | Hover lift as in the motion rules; the focus ring is unchanged |
| `.hover-lift` | The lift without card styles |
| `.pressable` | Press scale and spring release |
| `.reveal-item` | Initial hidden state for staggered items; the JS kit sets `--reveal-delay` |
| `.skeleton` | Shimmer: an animated `background-position` over a token tint step, not a gradient. Two token tints with a `background-color` keyframe are fine. |
| `.type-kpi` | 32/40, weight 600, tabular |
| `.type-display` | 40/48, or 32/40 below 768 px, weight 600, letter spacing −0.01em |
| `.chart-bleed` | Below 768 px, negative inline margins equal to the page padding, full bleed, no radius |
| `.sticky-summary` | Sticky to the bottom below 768 px, `--shadow-3`, `--surface` |
| `.texture` | `background-image: var(--surface-texture)` |

`.view-enter` and the existing classes stay.

### `lib/palette.ts` (w14-tokens)

```ts
export const PALETTES = ['ledger', 'linen', 'harbor'] as const
export type PaletteId = (typeof PALETTES)[number]
export const DEFAULT_PALETTE: PaletteId = 'ledger'
export const PALETTE_KEY = 'omega-palette'
export function isPaletteId(v: unknown): v is PaletteId
export function readPalette(loc?: { search: string; hash: string }): PaletteId // query > hash query > storage > default
export function applyPalette(id: PaletteId): void   // sets or removes html[data-palette], persists
export function initPalette(): PaletteId            // main.tsx calls this before createRoot().render
```

`charts/plotTheme.ts`: `useThemeVersion()` also observes `data-palette`. Add `bandFill(t, level: 'tail' | 'outer' | 'inner')`, which returns `{ fillcolor: string; fillgradient?: { type: 'vertical'; colorscale: [number, string][] } }`. It returns the flat fill only if `supportsFillGradient()` (also exported) is false. The fan figure uses it.

### `components/motion` (w14-motion builds it; `components/index.ts` re-exports everything below)

```ts
export { MOTION, EASE, easeCss } from './tokens'
export function useMotionPrefs(): { reduced: boolean; enabled: boolean }  // enabled = !reduced && !(IS_TEST && !motionInTest) && html[data-motion] !== 'off'
export function setMotionInTest(on: boolean): void
export function CountUp(props: { value: number | null | undefined; format: (n: number) => string; durationMs?: number; delayMs?: number; className?: string; testId?: string }): JSX.Element
  // tweens from the previously shown value (first value shows at once); shows MISSING for null/NaN; final text equals format(value) exactly
export function useAnimatedNumber(value: number | null | undefined, opts?: { durationMs?: number; delayMs?: number }): number | null
export function Stagger(props: { children: ReactNode; as?: 'div' | 'ul' | 'section'; className?: string; step?: number; once?: boolean; testId?: string }): JSX.Element
export function StaggerItem(props: { children: ReactNode; as?: 'div' | 'li'; className?: string }): JSX.Element
export function SkeletonFan(props: { height: number; label?: string }): JSX.Element     // data-testid="skeleton-fan", role="status", aria-label = label ?? 'Loading chart'
export function SkeletonStat(props: { count?: number }): JSX.Element                    // data-testid="skeleton-stat"
export function SkeletonText(props: { lines?: number; width?: string }): JSX.Element
export function ViewSwap(props: { viewKey: string; children: ReactNode; height?: number; className?: string }): JSX.Element // cross-fade plus 6 px slide on key change, keeps height
export function withViewTransition(update: () => void, opts?: { name?: string }): void  // View Transitions API when available and motion enabled, else plain update (same guards as views/Nav.tsx transitionView)
export function usePressable(): { className: string }  // returns 'pressable' (hook so it can be disabled later)
```

The existing `Reveal`, `RevealGroup`, `Section`, `SectionScope`, `useSections`, `Advanced` and `useRevealEnabled` keep their exports and behaviour.

### `state/*` (w14-state builds it)

**`state/simStore.ts`:**
- Request fields, their defaults and `toRequest()` are unchanged.
- UI only additions:

```ts
export type ViewMode = 'fan' | 'paths' | 'hist'        // 'hist' added
export interface SelectedRange { lo: number; hi: number; bin: number; last: boolean } // price bin [lo, hi), or [lo, hi] when last
// SimUiState gains:
selectedRange: SelectedRange | null     // default null
compareOn: boolean                      // default false: overlay the scenario chosen in the scenario store
// SimActions gain:
setSelectedRange: (r: SelectedRange | null) => void
setCompareOn: (v: boolean) => void
resetInputs: () => void   // keeps symbol, engine, source, dates, copula settings and seed; clears overrides, target and stop; horizon 252, n_paths 10000, antithetic and qmc false
```

`reset()` still restores `initialSimState`. A test asserts that `toRequest()` for the initial state deep-equals the Wave 13 baseline request literal.

**`state/presets.ts`:**

```ts
export type PresetId = 'conservative' | 'balanced' | 'aggressive'
export interface Preset { id: PresetId; label: string; line: string; driftMult: number; volMult: number; horizon: number }
export const PRESETS: readonly Preset[] = [
  { id: 'conservative', label: 'Conservative', line: 'Half the fitted drift, a quarter more volatility', driftMult: 0.5, volMult: 1.25, horizon: 252 },
  { id: 'balanced',     label: 'Balanced',     line: 'The fitted drift and volatility',                  driftMult: 1,   volMult: 1,    horizon: 252 },
  { id: 'aggressive',   label: 'Aggressive',   line: 'One and a half times the fitted drift',            driftMult: 1.5, volMult: 1,    horizon: 252 },
]
export function presetAvailable(paramKeys: string[] | undefined, fit: Record<string, unknown> | undefined): { ok: boolean; reason?: string }
  // needs 'mu' and 'sigma' in param_keys and finite fitted values; reasons: 'Run once to fit the model' | 'This model has no drift or volatility setting'
export function applyPreset(id: PresetId, fit: { mu: number; sigma: number }): void
  // balanced: resetOverride mu and sigma; others: setOverride('mu', fit.mu * driftMult) and, only when volMult !== 1, setOverride('sigma', fit.sigma * volMult)
  // (volMult 1: resetOverride('sigma')); then setHorizon(horizon). Daily units. Never touches seed, paths or symbol.
export function activePreset(state: { overrides: Record<string, number>; horizon: number }, fit: { mu: number; sigma: number } | undefined): PresetId | null
```

Presets are UI shortcuts that set inputs. They never change engine maths. The default state is `balanced`.

**`state/urlState.ts`** (hash routing: `#/simulate?<query>`; `views/Nav.tsx` `parseHash` already ignores the query):

| Key | Meaning | Valid |
|---|---|---|
| `s` | symbol | 1 to 20 characters `[A-Z0-9.^=\-]` after uppercasing |
| `e` | engine | an `EngineName` |
| `h` | horizon | integer 1 to 2520 |
| `n` | paths | integer 1000 to 100000 |
| `seed` | seed | integer 0 to `Number.MAX_SAFE_INTEGER` |
| `src` | source | a `DataSource` |
| `from`, `to` | start, end | `YYYY-MM-DD` |
| `tgt`, `stp` | target, stop | finite > 0 |
| `anti`, `qmc` | `1` | both set: `qmc` wins and `anti` is rejected |
| `cs` | copula symbols | comma list, only with `e=copula`, at most 9 |
| `cf` | copula family | `gaussian` or `student_t` |
| `p.<key>` | engine param override, DAILY units | finite number, key `[a-z_]{1,24}` |
| `v` | view (UI) | `fan`, `paths` or `hist` |
| `pct` | percentile (UI) | integer 1 to 99 |
| `run` | `1`: run once after load (UI); removed from the URL after use | |

```ts
export function encodeSimQuery(s: SimFormState & SimUiState): string // only non default values, fixed key order as in the table, numbers via String(n); '' for the default state
export function decodeSimQuery(q: string): { patch: SimUrlPatch; run: boolean; rejected: string[] } // pure; unknown keys ignored, invalid ones listed in rejected
export function applySimQuery(q: string): { applied: boolean; run: boolean; rejected: string[] }
  // applies through store actions in the order symbol, engine, source, dates, horizon, n, seed, anti/qmc, target, stop, copula, overrides, view, percentile
export function simQueryFromHash(hash?: string): string   // text after the first '?' of the hash, or ''
export function shareUrl(): string                         // origin + pathname + '#/simulate' + ('?' + query when not empty)
export function replaceSimQuery(): void                    // history.replaceState with the current query; never fires hashchange; no-op off #/simulate
```

Property test: for many valid random states, `applySimQuery(encodeSimQuery(s))` on a fresh store gives the same `toRequest()` and UI fields.

**`state/scenarios.ts`** (Compare mode):

```ts
export const MAX_SCENARIOS = 3
export const SCENARIO_KEY = 'omega-scenarios'   // localStorage, { v: 1, items: Scenario[] }
export interface Scenario {
  id: string; label: string; savedAt: string; runId: string
  symbol: string; engine: EngineName; horizon: number; nPaths: number; seed: number; S0: number
  futureDates: string[]
  quantiles: { p05: number[]; p25: number[]; p50: number[]; p75: number[]; p95: number[] }
  stats: { p_up: number; var95: number; median_terminal: number }
  query: string   // encodeSimQuery at save time, so "Load inputs" can restore them
}
export const useScenarioStore: UseBoundStore<StoreApi<{
  items: Scenario[]; compareId: string | null; persisted: boolean
  save: (r: SimResult, query: string, label?: string) => Scenario  // the oldest goes when full; data copied from the result only
  remove: (id: string) => void; rename: (id: string, label: string) => void
  setCompareId: (id: string | null) => void; clear: () => void
}>>
export function compareOverlay(sc: Scenario, current: { S0: number; symbol: string }): CompareOverlay | null
```

```ts
export interface CompareOverlay { label: string; futureDates: string[]; p05: number[]; p50: number[]; p95: number[]; scaled: boolean }
// The same symbol and S0 give prices as saved. A different S0 (same symbol) scales every value by current.S0 / sc.S0 and sets scaled = true;
// the legend says "scaled to today's start price". A different symbol gives null (the UI explains it).
```

`CompareOverlay` is exported from `state/scenarios.ts`. `fanFigure` imports the type from there.

**`state/shortcuts.ts`:**

```ts
export type ShortcutGroup = 'General' | 'Simulator'
export interface ShortcutDef { id: string; keys: string; label: string; group: ShortcutGroup; run: () => void; allowInInputs?: boolean; enabled?: () => boolean }
export function matchKeys(e: KeyboardEvent, keys: string): boolean   // 'Ctrl+Enter' matches Ctrl or Meta; 'Shift+R'; 'R'; 'V'; case-insensitive key; exact modifiers
export function isTypingTarget(t: EventTarget | null): boolean
export function registerShortcut(def: ShortcutDef): () => void       // one window keydown listener, installed lazily
export function useShortcut(def: ShortcutDef | null, deps?: unknown[]): void  // latest run via ref
export function listShortcuts(): { keys: string; label: string; group: ShortcutGroup }[] // STATIC_SHORTCUTS + registered, deduped by keys+label
export function subscribeShortcuts(cb: () => void): () => void
export const STATIC_SHORTCUTS: { keys: string; label: string; group: ShortcutGroup }[]
  // Ctrl+K search, Alt+1 to Alt+0 switch view, ? help, Esc close (handled in App.tsx as today)
```

- The listener ignores events when `e.defaultPrevented` is set, or when a modal dialog is open (`[role=dialog][aria-modal=true]`). Single-key shortcuts are also ignored while typing, unless `allowInInputs` is set.
- Simulator shortcuts, registered by `w14-sim-layout`:

  | Keys | Action | Notes |
  |---|---|---|
  | `Ctrl+Enter` | Run | `allowInInputs` |
  | `R` | Run | |
  | `Shift+R` | Reset inputs | calls `resetInputs()`, then toasts "Inputs reset" |
  | `V` | Toggle view | cycles Fan, Paths, Histogram |

  `SimForm`'s own Ctrl+Enter handler is removed, so a press runs exactly once.

### Simulator chart props (14b)

**`charts/sim/fanFigure.ts`** (w14-fan-figure). `FanInput` gains:

```ts
compare?: CompareOverlay | null          // dashed median plus outline of p05 to p95 in categorical(t, 1); legend label
selected?: number[] | null               // display path indices to highlight (accent, 1.5 px); the others dim to path alpha × 0.35
historyBars?: number                     // default min(len, max(252, 2 × horizon)); all of the returned history (at most 500) can be shown
```

`FanOptions` gains:

```ts
xRange?: [number, number] | null         // zoom, ms; y autoscales to what is visible
compact?: boolean                        // mobile: ≤ 5 horizontal short date ticks, band labels median and 5th/95th only
bandLabels?: boolean                     // default true: labels at the right margin ("95th $1,050", "Median $825", "5th $600")
```

`FanGeometry` gains:

```ts
bandTraces: { key: 'p01' | 'p05' | 'p25' | 'p50' | 'p75' | 'p95' | 'p99'; trace: number }[]
medianTrace: number
selectedTrace: number                    // −1 when absent
compareTraces: number[]
margin: { l: number; r: number; t: number; b: number } // FAN_MARGIN stays exported for the default
```

- New pure helpers: `dateTicks(ms: Float64Array | number[], widthPx: number, compact: boolean): { tickvals: number[]; ticktext: string[] }` in `charts/sim/axis.ts`, and `bandLabelAnnotations(...)` in `charts/sim/bandLabels.ts`.
- Band fills use `bandFill()` (gradient where supported).
- The grid is y only at `--grid`. Axis text is `text-3`, 12 px (11 px when compact). The median is 2 px. Lines use `shape: 'linear'` and paths keep `scattergl`.

**`charts/sim/selection.ts`** (w14-histogram):

```ts
export function pathsEndingIn(paths: number[][], r: SelectedRange): number[]  // indices whose last finite value is in [lo, hi) ([lo, hi] when r.last)
export function rangeShare(hist: Hist, r: SelectedRange): number              // share of ALL simulated paths in the bin (counts / total)
export function rangeFromBin(hist: Hist, bin: number): SelectedRange
```

**`OutcomeHistogram`** (w14-histogram). The props gain:

```ts
variant?: 'panel' | 'compact' | 'main'   // compact: small margins, 4 ticks, no axis title; main: chart card size
selectedBin?: number | null
onSelectBin?: (bin: number | null) => void   // click a bar; keyboard: the container is focusable, ArrowLeft/Right move the active bin, Enter or Space selects, Escape clears
testId?: string                          // default 'outcome-histogram'
```

The selected bar uses the accent colour and the others dim. A visible "Clear selection" button shows while a selection exists.

`views/simulate/OutcomePanel.tsx` (w14-histogram) also exports `CompactOutcome({ r, height }: { r: SimResult; height: number })`: a card (`data-testid="hist-compact"`) with the compact histogram wired to `selectedRange`, plus the 5th, median and 95th end prices. The layout places it.

**`SimChart`** (w14-fan-chart). The props gain:

```ts
compare?: CompareOverlay | null
selectedRange?: SelectedRange | null     // SimChart computes the indices with pathsEndingIn; highlight works in Fan and Paths
compact?: boolean
onZoomChange?: (zoomed: boolean) => void
```

- `mode` stays `'fan' | 'paths'`. The layout renders `OutcomeHistogram variant="main"` inside `ViewSwap` for `'hist'`.
- Pointer: hovering a path highlights it and dims the others (already there). The tooltip adds "About the Nth percentile at this date" for a hovered path.
- Drag horizontally to zoom a time range: a selection rectangle, with a minimum of 3 steps. Double click resets. A visible "Reset zoom" button (`data-testid="reset-zoom"`) shows while zoomed. The keyboard uses `+` and `−` to zoom around the crosshair and `0` to reset.
- A hint line under the chart (`data-testid="chart-hint"`): "Hover for values, drag to zoom, double click to reset". On touch devices it reads "Tap for values". It is hidden in compact view and under 400 px.
- Morph between runs as in the motion spec.

`charts/sim/index.ts` (owned by w14-fan-chart) must export exactly:

- what it exports today, plus
- `dateTicks`, `bandLabelAnnotations`, `pathsEndingIn`, `rangeShare`, `rangeFromBin`, `tweenQuantiles`, and the types `FanGeometry` and `OutcomeHistogramProps`.

### Kit additions (w14-kit-polish, 14b)

- `StatCard` gains:
  - `meaning?: ReactNode`: a one-line plain meaning under the value, `text-sm text-ink-2`
  - `context?: ReactNode`: a muted line after a divider, for example for VaR
  - `deltaChip?: boolean`: renders the delta as a muted chip
  - `size='lg'`: the value uses `.type-kpi`
  - `delayMs?: number`: passed to CountUp

  The count up uses the motion `CountUp`.
- `ChartCard` gains:
  - `bleed?: boolean` (`.chart-bleed` on mobile)
  - `hint?: ReactNode` (rendered under the chart, above the footer)
  - `subtitleExtra?: ReactNode` (second subtitle line, for the fit window)
  - `bodyKey?: string` (wraps the body in `ViewSwap`)

  It keeps every current prop and testid.
- `Button`, `Chip`, `Segmented` items and `IconButton` get `.pressable`. `Card` with `interactive` gets the hover lift. Inputs and the slider thumb get transitions. All of these change the component files, never the views.
- `Skeleton` keeps its props and renders the `.skeleton` shimmer.

### Shell (w14-shell, 14a)

- `TopBar` keeps its props plus one optional `commands?: PaletteItem[]` (App passes its palette items), and these testids: `top-bar`, `mega-menu`, `mobile-sheet`, `nav-pill`, `job-indicator`, `welcome-link`.
- New wordmark: `Brand` with the mark at 24 px and "Omega Lab" at `text-base` weight 600. The nav is `text-sm` (14 px) at weight 500. Every top bar control is at least 44 px. The stray dot goes.
- One command field (`data-testid="command-field"`) replaces the separate SYMBOL box and the Ctrl K button:
  - The input keeps `id={GLOBAL_SYMBOL_ID}`, its accessible name `Search symbol` (e2e uses it) and its combobox role.
  - Typing shows ticker matches first, then commands and views from the palette list (passed in by App).
  - Enter on free text sets the symbol. Ctrl+K focuses it.
  - The full `CommandPalette` dialog (`Search commands`) still opens from Ctrl+K when the field is not visible (mobile), and from the field's "All commands" item.
- `ApiHealth` leaves the top bar row:
  - It moves to the footer row, next to the disclaimer, keeping `data-testid="api-health"` and its states.
  - When the API is offline, a warning `Notice` shows at the top of `main` (`data-testid="api-offline"`).
- `ShortcutHelp` lists `listShortcuts()` grouped by `ShortcutGroup`, and keeps `SHORTCUTS` as an exported alias.
- `index.html`:
  - `<meta name="description">`, `og:title`, `og:description`, `og:image` (`/og-image.png`, 1200 × 630), `og:type`, `twitter:card` `summary_large_image`, `theme-color` for light and dark, `apple-touch-icon` (`/apple-touch-icon.png`, 180 px) and the SVG favicon with a 32 px PNG fallback.
  - The theme pre-paint script stays.
- `scripts/wave14/brand-assets.mjs`:
  - It renders `public/og-image.svg` and `public/favicon.svg` to PNGs with the installed Playwright (Edge channel, as in `appealshots.mjs`).
  - It is rerunnable, and its output is committed by the orchestrator.
  - The og image has the wordmark, the line "Simulate thousands of possible futures", and an abstract fan with no axes or numbers.

### Layout notes (14b)

**Simulator** (`w14-sim-layout`), from top to bottom:

1. Page header.
2. Preset row (`data-testid="preset-row"`): a `Segmented` labelled "Outlook", with Conservative, Balanced and Aggressive, each with its `line` as help. Disabled with the reason from `presetAvailable`.
3. Verdict line (`data-testid="verdict"`, `text-lg`, `aria-live` polite on run end):
   - "In 77 of 100 simulated paths SPY ends higher after 1 year. Median end price $824.99; 9 in 10 paths end between $600.12 and $1,050.40."
   - 77 is `Math.round(p_up × 100)`. Below 0.005 it reads "Fewer than 1 in 100"; above 0.995, "More than 99 in 100".
   - Horizon words: whole years read "1 year" or "3 years"; anything else uses `fmtDays`.
   - The pure function is `verdictText(r: SimResult): string` in `views/simulate/verdict.ts`.
4. Fan chart card:
   - Title "Path fan", kept for e2e.
   - Subtitle: symbol, horizon and paths.
   - `subtitleExtra`: "Fitted on 2,512 daily bars, 3 Jan 2017 to 5 Dec 2026. Drift 9.8% a year, volatility 17.1% a year." Values come from `r.data` and `r.params` `mu` and `sigma` via `annualDrift` and `annualVol`, with `periods_per_year`. It says "used in this run" when overrides were sent, and omits the parameters the engine lacks.
   - A view toggle with Fan, Paths and Histogram (`view-toggle` stays).
   - Hint, bleed on mobile, and a 320 px chart height on mobile.
   - On xl screens, a compact histogram card (`data-testid="hist-compact"`) sits at the right of the fan. Below xl it sits below the KPIs.
5. KPI cards (4, as today, `stat-card` testids). Each has a `meaning` line. VaR and drawdown get a `context` line ("In 5 of 100 paths the loss is worse than this; $X on a $S0 start").
6. Percentile table, warnings, details: as today.

Other simulator pieces:

- **Compare bar** (`data-testid="compare-bar"`):
  - "Save scenario" (disabled before a result).
  - The saved scenarios as chips, with remove.
  - A "Compare" switch (`compare-toggle`) that overlays the chosen scenario.
  - "Copy link" (`share-link`, copies `shareUrl()` and toasts).
  - "Export" menu (`export-menu`): CSV of `future_dates` × quantiles plus a stats header, built in `views/simulate/exportCsv.ts` with no number formatting beyond `String()`; and PNG via Plotly `downloadImage` of the fan.
- **URL sync:**
  - `applySimQuery` runs once on mount when the hash has a query. Rejected keys show a dismissible `Notice` (`url-rejected`). `run=1` triggers one run.
  - After every committed change, `replaceSimQuery()` runs, debounced 300 ms.
- **Live update:**
  - While a slider is dragged (`onChange`), and only when `mayAutoRun()` holds and `n_paths × horizon` is at most `LIVE_CELLS = 2_520_000` (10,000 × 252), the layout writes the live value through the same commit path and schedules a run 250 ms after the last change.
  - A run in flight is replaced (sync) or cancelled (background), exactly like auto update. Larger runs keep commit-only behaviour.
  - Requests for a given state are unchanged.
- **Mobile** (below 768 px):
  - A segmented "Inputs" or "Results" switch (`data-testid="mobile-switch"`) sits under the header. Results is the default after a run.
  - A sticky result summary (`data-testid="result-summary"`, `.sticky-summary`) shows the median end price and the chance of a gain, and tapping it shows Results.
  - The inputs show inline sliders. The old "Edit inputs" button and `inputs-summary` are retired (e2e is updated in 14c).
- **Selection:**
  - Clicking a histogram bar (compact, panel or main) sets `selectedRange`. The fan and paths highlight the display paths ending in the range.
  - A status line (`data-testid="selection-status"`, `aria-live` polite) reads "12 of 300 shown paths end between $700 and $725 (4.1% of all paths)".
  - The selection clears on a new `run_id`, on Escape and on "Clear selection".

**Welcome and Home** (`w14-hero`):

- **Welcome hero:**
  - A max width of about 1100 px.
  - Headline `.type-display`.
  - A full-width live illustration fan (taller, 360 px desktop and 260 px mobile) that reacts to the drift and volatility sliders and to hover. Hover shows a crosshair with the illustration's 5th, median and 95th values, labelled as an illustration.
  - One primary CTA, "Run a first simulation" (`href="#/simulate?run=1"`, `data-testid="hero-cta"`). "Enter the lab" becomes a text link.
  - The sections stagger in.
- **Home:** the primary action is "Run a simulation" (`#/simulate?run=1`). The last simulation stat strip counts up, and cards use depth.

## Per-task notes

- **w14-tokens (14a):**
  - Refine `ledger` by adding a slightly warmer neutral ground and depth. Keep AA, using the pairs in design-system 1.8 for every palette and theme.
  - `tokens.test.ts` measures every palette × theme and checks that the palette blocks have the same keys as the base.
  - `guards.test.ts`:
    - `outsideTokenBlocks` also strips the `:root[data-palette="..."]` blocks.
    - Allow `fillgradient` (it is already allowed by the regex; add an explicit test that `charts/sim/fanFigure.ts` is the only file mentioning it).
    - Keep every other guard.
  - Update design-system sections 1, 3 and 4 with the Wave 14 values (the motion and depth tables above).
  - `scripts/wave14/paletteshots.mjs <outDir> [baseUrl]`: for each palette × light/dark × desktop/mobile, shoot Home, Welcome and Simulate after a default run, as `appealshots.mjs` does, with `?palette=`.
- **w14-motion (14a):**
  - Build against the token names before they exist.
  - Tests live in `tests/motion/**`. They cover CountUp reaching the exact final text with `setMotionInTest(true)` and fake timers, the immediate final state under reduced motion, Stagger caps, ViewSwap keeping height, withViewTransition falling back, and the tokens mirror matching `theme.css`.
  - Do not edit `hooks.ts`: `useCountUp` stays for existing callers.
- **w14-shell (14a):**
  - Keep `CommandPalette` working.
  - Grep e2e for `Search symbol`, `Search commands`, `api-health`, `Keyboard shortcuts` and `Change ticker` before changing them.
  - `tests/shell/motion.test.tsx` uses the TopBar, so you own it. Keep its Reveal, Section and Advanced assertions.
- **w14-state (14a):** pure TypeScript and stores, no components. Every function gets unit tests, including the property round trip, rejected keys, the anti and qmc conflict, copula rules, `resetInputs` and the preset maths in daily units.
- **14b tasks:**
  - Build against the 14a modules as they exist; read them first.
  - Fan figure and fan chart run in parallel on the contract above. `w14-fan-chart` may stub a missing geometry field in its tests but must not edit `fanFigure.ts`.
  - The histogram owns `OutcomePanel.tsx`. The layout owns where the panels go.
- **14c:** the e2e tasks run with the backend and the frontend up (`playwright.config.ts` starts both). The perf spec writes `docs/verify/wave14-perf.md` with the measured numbers. If a spec exposes a bug in a file it does not own, it reports the bug; it does not change the app.
