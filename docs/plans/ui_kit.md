# UI kit (Wave 8a, "Nebula")

For the 8b view builders. Everything is in `frontend/src/components` (import from `'../../components'`), theme in `src/theme.css`, Plotly theme in `src/charts/plotTheme.ts`, terrain maths in `src/charts/terrain/`. Icons: `import { Gauge } from 'lucide-react'` (tree-shaken) and render with `<Icon icon={Gauge} />` (aria-hidden, 18 px).

## Page anatomy

```tsx
<div className="grid min-w-0 gap-5" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
  <PageHeader view="forecast" />                       {/* icon + h1 + question + advice chip from src/views/meta.ts */}
  <ControlCard title="Settings" icon={SlidersHorizontal} onSubmit={run}
      actions={<Button type="submit" variant="primary" icon={Play} loading={busy}>Run forecast</Button>}>
    <FormSection title="Data" help="Where the prices come from">
      <TextField label="Start" type="date" value={s} onChange={...} />
      <SelectField label="Source" help="..." value={v} onChange={...}><option>auto</option></SelectField>
    </FormSection>
  </ControlCard>
  {busy && <JobProgress label="Forecast" pct={job.progress.pct} stage={job.progress.stage} estSeconds={est} cancelling={cancelling} onCancel={job.cancel} />}
  {idle && <EmptyState icon={TrendingUp} title="No forecast yet" hint="..." actions={[{ label: 'Try SPY · 1 year', onClick }]} />}
  {done && <>
    <StatGrid><StatTile label="VaR 95%" value={x} format={pct} icon={ShieldAlert} tone="down" help="Loss that 95 of 100 paths stay above." countUp testId="stat-card" /></StatGrid>
    <ChartCard title="Path fan" subtitle="..." info="how to read" mode={mode} onModeChange={setMode} modeLabels={{ '2d': '2D fan', '3d': '3D cloud' }} cameraRef={ref} isSample={d.is_sample}>
      {({ height }) => <MyChart height={height} />}
    </ChartCard>
  </>}
</div>
```
Keep `min-w-0` / `minmax(0,1fr)` on every grid or flex parent of a table or chart. Keep the existing `data-testid`s your tests and e2e use (StatTile `testId`, EmptyState `testId`).

## Components

| Component | Props (all optional unless marked *) |
|---|---|
| `PageHeader` | `view` (ViewId: fills icon/title/question), `title`, `question`, `icon`, `actions`, `chips`, `advice` (default true; keep). Renders the h1. |
| `ControlCard` | `title`, `icon`, `description`, `children*`, `actions` (footer row), `onSubmit` (makes it a `<form>`: Enter submits), `ariaLabel`, `testId` |
| `FormSection` | `title*`, `icon`, `help`, `min` (column px, 170), `children*`. A labelled `role=group`; fields auto-wrap. |
| `Field` | `label*`, `help`, `hint`, `error`, `children*` (node, or `(p) => <input {...p} />` to get id/aria props) |
| `TextField` / `SelectField` | `Field` props + native input/select props (`type`, `value`, `onChange`, ...) |
| `NumberField` | `label*, value* (number\|null), onChange*, min, max, step, hint, help`. Range error is `role=alert`. |
| `CheckField` | `label*, checked*, onChange*, help, disabled, title` |
| `Segmented` | `label*, options* ({value,label,disabled,icon}), value*, onChange*, size` (radiogroup, arrows move) |
| `Button` | `variant` primary\|secondary\|ghost\|danger, `size` md\|sm, `icon`, `loading`, native props. `type` defaults to button. |
| `IconButton` | `icon*, label*` (aria-label AND tooltip), `tip`, `variant`, `size` |
| `StatTile` | `label*, value*` (number\|string\|node\|null), `unit`, `icon`, `help` (plain-English tooltip: write one for EVERY metric), `tone` neutral\|accent\|up\|down\|warn\|info, `hint`, `format(n)`, `countUp` (only for numbers from the API), `testId` (default `stat-tile`). null/NaN shows `—` with `title="undefined"`, never 0. |
| `StatGrid` | `min` (170), children. Responsive row of tiles. |
| `ChartCard` | `title*, subtitle, info, icon, ariaLabel, summary` (sr-only key numbers), `toolbar` (slot), `mode`+`onModeChange`+`modeLabels` (2D/3D radios), `disable3d` (true or reason), `cameraRef` (plot element ref; shows Reset camera in 3D), `cameraPresets` (Iso/Top/Side), `onResetCamera`, `isSample`, `height` (420), `fullscreenable`, `footer`, `testId`, `children*` (node or `({height, fullscreen, mode}) => node`). Region named by the title. Fullscreen: button, Esc exits, child gets a larger `height`. |
| `CameraControls` | `plotRef, presets, onReset`. Standalone camera buttons. |
| `EmptyState` | `title*, hint, icon, actions` ([{label,onClick,icon,variant}]), `action` (legacy node), `testId` (`empty-state`) |
| `ErrorState` | `title, detail*` (API text verbatim), `onRetry` |
| `JobProgress` | `pct*` (0..100 or null), `stage`, `label`, `estSeconds`, `onCancel`, `cancelling`. Shows elapsed time (starts on mount), estimate, "Cancelling…". `ProgressBar` is the same component under the old name. |
| `Notice` | `children*, icon, testId, role` for "Cancelled" style panels |
| `Skeleton` | `lines, height, label` |
| `Tooltip` | `content*, side, children*` (ONE focusable element) |
| `InfoTip` | `text*, label ("More information"; keep generic: e2e `getByLabel` is substring), `side`. Focus/hover shows it; linked by `aria-describedby`. |
| `Badge` | `tone, icon, title, children*`. `SampleBadge` (the SAMPLE marker: render it wherever `data.is_sample`), `AdviceChip`. |
| `Chip` | `children*, selected, onClick, icon, onRemove, removeLabel, mono, disabled, title` |
| `SymbolPicker` | `value*, onChange*, id, label ("Ticker"), showChips`. Top-bar one writes `useSimStore.symbol`. For a form field pass your own id/label (avoid "Symbol" duplicates in a view that already has one). |
| `ThemeToggle`, `TopBar`, `CommandPalette`, `ShortcutHelp`, `Dialog`, `Brand` | shell pieces (used by App; `Dialog` is reusable: `onClose*, label\|labelledBy, width, align`). |
| `WarningList`, `MetricCard` | legacy, restyled, props unchanged (`MetricCard` = StatTile with testid `metric-card`). |

Hooks: `useIsMobile`, `useMediaQuery`, `useReducedMotion`, `useCountUp`, `useElapsedSeconds`, `useEscape`, `formatDuration`. Icons: `Icon`, `KIND_ICON` (run kind), `STATUS_ICON` (run status). Registry data: `VIEWS`, `VIEW_BY_ID` (`src/views/meta.ts`: label, title, icon, group, blurb, question).

## Theme tokens

CSS variables (`src/theme.css`), dark default, `[data-theme="light"]` overrides; AA-tested in `tests/shell/tokens.test.ts`.

| Variable | Tailwind class | Use |
|---|---|---|
| `--bg --surface --elevated` | `bg-bg bg-surface bg-elevated` | page / card / raised |
| `--glass`, `--panel` | `.glass` (class), `.panel` (solid) | panels (radius 16, blur, shadow) |
| `--border`, `--border-strong`, `--control-border` | `border-line`, `border-line-strong` | hairlines / inputs |
| `--text`, `--text-dim` | `text-ink`, `text-muted` | body / secondary (both AA) |
| `--accent` (text-safe cyan), `--accent-1` cyan, `--accent-2` violet | `text-accent`, `bg-cyan`, `text-violet` | links, icons; gradient `--grad`, `.grad-text` |
| `--up --down --warn --info` | `text-up bg-up/15 border-up/35` etc. | semantic (text-safe in both themes) |
| `--hover` | `bg-hover` | hover wash |
| `--c1..--c8` | `var(--c3)` | Okabe-Ito categorical (colour-blind safe) |

Classes: `.glass .panel .lift` (hover lift) `.btn .btn-primary .btn-ghost .btn-danger .btn-sm .btn-icon` `.field` (inputs/selects) `.kbd` `.num` (mono tabular numbers; use on every metric) `.view-enter`. Fonts: `font-sans` (Inter), `font-display` (Space Grotesk, headings), `font-mono` (JetBrains Mono). Radii: `rounded-panel` (16), `rounded-control` (10). Shadows: `shadow-panel`, `shadow-lift`. Focus ring is global (`:focus-visible`). Reduced motion disables all CSS animation; `useReducedMotion()` for JS.

Text on tinted/gradient backgrounds: use the Badge tones or `text-white` on `.btn-primary`; do not put `--accent-1` text on light surfaces (use `text-accent`).

## Plotly theme (`src/charts/plotTheme.ts`)

- `readThemeTokens()` (live CSS vars, includes `mode`, `surface`, `elevated`, `accent2`, `up/down/warn/info`, fonts). `useThemeVersion()` / `useThemeTokens()` re-run on theme toggle: put `useThemeVersion()` in your `usePlotly` deps as today.
- `plotBaseLayout(t)` now also returns a themed `scene` (gl3d), hover label, modebar and Inter font. When you build your own scene, start from `sceneLayout(t)` and override: `scene: { ...sceneLayout(t), xaxis: { ...s.xaxis, title: {...s.xaxis.title, text: 'Day'} }, ... }`.
- `sequentialScale(t)` (densities/surfaces), `divergingScale(t)` (orange to blue), `t.c` for categories.
- Cameras: `CAMERA_PRESETS.iso/top/side`, `setSceneCamera(el, camera)` (from `usePlotly`). `ChartCard` `cameraRef` wires the buttons for you: pass the `ref` returned by `usePlotly`.
- 3D charts: give the plot element an `aria-label`/`ChartCard summary` with the key numbers; fall back to 2D when `webgl` is false (`usePlotly` returns it).

## Terrain maths (`src/charts/terrain/`)

`buildTerrain(paths, {priceBins=90, maxTimeBins=90, startStep=1 (number, or 'auto' = max(1, round(lastStep/12)) to skip the early-day needle), range:'trim'|'minmax', trim=.005, bandwidth=1, maxPaths=2000}) -> Terrain|null`: per-day Gaussian KDE (Silverman bandwidth) of price on a shared grid; `z[priceBin][column]` is probability density per price unit (each column integrates to the in-window share, checked in `tests/terrain`); also `steps, prices, edges, binWidth, zMax, inWindow, ridge{p05,p50,p95,z50}`. `terrainFigure(terrain, tokens?, {webgl, ridge, showScale, priceTitle, currency})` returns a `PlotSpec` (surface + median ridge + percentile floor lines; heatmap when no WebGL). `<TerrainChart terrain height cameraRef showScale ... />` is the ready component; `terrainSummary(t)` makes the aria text. Helpers: `sampleSteps`, `quantileSorted`, `silvermanBandwidth`, `columnMass`, `peakBin`. Path Fan: `buildTerrain(result.display_paths, { startStep: 1 })` and drop `TerrainChart` into a `ChartCard` 3D mode.

## Shell behaviour you can rely on

- Default route is `home`; every old `#/<id>` works. Hidden views stay mounted (hidden + inert). `ViewSlot` fades the active view in (180 ms).
- Global ticker (top bar, label "Ticker") writes `useSimStore.symbol`; it is the only shared symbol. Recents are in `uiStore.recentSymbols`.
- Shortcuts: Ctrl+K palette, Alt+1..9,0 = Path Fan..Console (Home has none), `?` help, Ctrl+Enter runs Path Fan (CommandBar).
- `tests/setup.ts` starts every test at `#/simulate` unless the hash is already set; a test that wants Home sets `window.location.hash = ''` in its own `beforeEach`. Wave 8b tests that render `<App />` should set their hash explicitly and may then rely on that or drop it.
- Top-bar and palette accessible names avoid "Symbol", "Source", "Engine", "Start", "End", "Run" so Playwright's substring `getByLabel` in view specs stays unambiguous.

## gl3d safety (usePlotly)

`usePlotly` defers a WebGL figure while its box is hidden or 0x0 (an inactive view) and draws it when the resize observer sees a real size; it disarms Plotly's own context-loss recovery loop (the cause of the `reading 'gl'` page error) and purges through `safePurge`. Use `usePlotly` for every gl figure; do not call `Plotly.react/relayout/purge` yourself.

## Wave 9 additions ("Hyperreal")

Everything below is already wired into the shared kit, so **every view gets it for free**: `PageHeader` (hero artwork band, scrim, reveal), `ControlCard` and `ChartCard` (reveal, sheen), `StatTile` (tilt, sheen, tone glow, hover-dwell tooltip) inside `StatGrid` (staggered reveal), `EmptyState` (reveal, 2.5 degree tilt), every `Button`/`IconButton` (click ripple) and primary `Button` (magnetic, 6 px). The shell adds the animated backdrop, scroll-progress bar, compact glass top bar, sliding sidebar pill and the 240 ms view transition. Import from `src/components` (the barrel re-exports `motion/` and `backdrop/`).

### What the 9b view builders should do

1. **Wrap each major block in `<Section id title>`** (inputs, results, diagnostics...). With 3 or more sections in a view the "on this page" rail appears by itself (the view host already mounts the scope).
2. **Move secondary fields into `<Advanced persistKey="<view>-<form>">`.** Defaults and the submitted request must not change: the children stay mounted while closed.
3. **Apply `surfaceLighting(t)` to every 3D `surface` / `mesh3d` trace** (spread it into the trace).
4. **Shorten copy**: the PageHeader question is one line (about 60 characters, from `meta.ts`, already shortened); long help text goes into `InfoTip`s; empty states are one line plus quick-start buttons. Never remove a disclaimer, SAMPLE badge, error or metric.
5. Do not wrap `ChartCard`, `ControlCard`, `StatGrid`, `PageHeader` or `EmptyState` in `Reveal` (they already reveal). Use `Reveal`/`RevealGroup` only for your own bare blocks.
6. Keep every existing testid and accessible name. Content is visible in jsdom: the motion components render plain content when `IntersectionObserver` is missing (jsdom) or reduced motion is on, so tests need no stubs. A control inside a closed `<Advanced>` is in the DOM but `hidden`: tests must open it first (`fireEvent.click(getByRole('button', { name: /Advanced/ }))`) or the view passes `defaultOpen`.

### `<Section>` and `<SectionRail>`

```tsx
<Section id="results" title="Results" className="grid gap-4">   // title = rail dot label (aria-label + tooltip)
  <StatGrid>...</StatGrid>
  <ChartCard ... />
</Section>
```
Props: `id: string` (unique in the view; becomes the element id), `title: string`, `className?`, `reveal?: boolean` (default true: the content fades and rises on scroll; pass `false` when the children reveal themselves). Renders a plain `<section tabIndex=-1>` with `scroll-mt-24` and no visible chrome. It registers with the nearest `SectionScope` (`ViewSlot` in `registry.tsx` mounts one per view, `active` only for the visible view); outside a scope it is just a section. `SectionRail` (`nav` "On this page", right edge, hidden below 1024 px) lists the sections in DOM order once there are 3 or more, highlights the one in view (IntersectionObserver, a band around 40-45% of the viewport) and on click (or Enter/Space on the dot button) calls `scrollIntoView({ behavior: 'smooth' })` (`'auto'` under reduced motion) and focuses the section. Each dot has `aria-label={title}` and `aria-current="location"` when active.

### `<Advanced>`

```tsx
<Advanced persistKey="forecast-form" title="Advanced" hint="6 more settings">
  <NumberField label="Samples" ... />
</Advanced>
```
Props: `persistKey?: string` (open state saved in `sessionStorage['omega-adv:<key>']`, wrapped in try/catch; omit for no memory), `title?` (default "Advanced"), `hint?: ReactNode`, `defaultOpen?` (default false), `className?`, `children`. A native `<button aria-expanded aria-controls>` toggles a `hidden` panel; the children are **always rendered**, so field state persists and submits are identical. Put it inside a `ControlCard`, as a sibling of the `FormSection`s.

### `<Reveal>` and `<RevealGroup>`

```tsx
<Reveal delay={0.1}><MyBlock /></Reveal>
<RevealGroup role="list" itemRole="listitem" className="grid gap-3 md:grid-cols-3">
  {items.map((i) => <Card key={i.id} ... />)}     // each child is wrapped in a staggered, min-w-0 item
</RevealGroup>
```
`Reveal` props: `children, className?, style?, delay? (s), y? (px, default 18), id?, role?, data-testid?`. Fade, rise and de-blur once, 420 ms, when 12% of it enters the viewport (`whileInView`, `once`). `RevealGroup` props: `children, className?, style?, stagger? (s, default 0.07), id?, role?, itemRole?, data-testid?`; put the grid/flex classes on it. Children that are already `<Reveal>` join the stagger unwrapped. Both render a plain `div` (visible content, no opacity 0) without IntersectionObserver or under reduced motion. After the animation the element gets `filter: none`, so `position: fixed` descendants (chart fullscreen) are not trapped.

### `<Tilt>` and `<Magnetic>` / `useMagnetic`

```tsx
<Tilt className="glass lift p-4" max={6}>...</Tilt>        // a div; tilts <= 6 degrees toward a mouse, with perspective
<Magnetic><a className="btn btn-primary" href="#/x">Go</a></Magnetic>   // pulls <= 6 px toward the mouse
useMagnetic(ref, enabled)                                  // hook form (Button uses it for variant="primary")
```
`Tilt` props: all `div` props plus `max?: number` (clamped to 6). `Magnetic` props: `children, max?, className?`. Both are pointer-only (`(hover: hover) and (pointer: fine)`), ignore touch, are inert under reduced motion (and in jsdom), never move focus targets, and write straight to `style.transform` / `style.translate` inside an animation frame. Use Tilt on small cards only, never around forms or charts.

### Glass, sheen, backdrop, hero art

- `.glass` is now hyperreal: blur 20 px plus saturate, inner highlight, layered shadows, film grain (inline SVG, opacity 0.05), a masked 1 px specular top edge (`::before`) and a pointer sheen (`::after`, a radial highlight at `--mx/--my`). The ONE shared pointer handler is `<PointerSheen />` (mounted in `App`); never add per-card listeners. Both pseudo-elements sit under the content, so text contrast is unchanged. New tokens: `--glass-edge-hi/-lo`, `--glass-inner`, `--sheen`, `--art-max`, `--scrim-min`; the light theme is milky glass. `.glass-bar` is the stronger top-bar glass, `.stat-glow` with `--tone` the tile glow, `.text-on-art` a soft shadow for text on artwork.
- `<Backdrop group />` (mounted once in `App`, `group = VIEW_BY_ID[view].group`): one fixed 2D canvas (aurora, parallax starfield, noise isolines), a hue per nav group (`GROUP_PALETTE`) eased on change, 30 fps max, DPR 1.5 max, paused when the tab is hidden, one static frame under reduced motion, no throw without a 2D context. `.app-bg` stays underneath as the gradient fallback.
- `<HeroArt seed />` (inside `PageHeader`): seeded SVG ridges, contours and dots (`heroArtSpec(seed)` is deterministic), `aria-hidden`, scroll parallax via `--art-y`, under `.hero-scrim` (the text region keeps WCAG AA, tested in `tests/shell/tokens.test.ts`).
- `useScrolled(24)` and `subscribeScroll(fn)` share one scroll listener; `<ScrollProgress />` is the gradient bar.

### `surfaceLighting(t)` (`src/charts/plotTheme.ts`)

```ts
import { surfaceLighting, readThemeTokens, sequentialScale } from '../plotTheme'
const t = readThemeTokens()
const trace = { type: 'surface', x, y, z, colorscale: sequentialScale(t), ...surfaceLighting(t),
  contours: { z: { show: true, usecolormap: true, project: { z: true }, width: 1 } } }   // floor contour projection
```
Returns `{ lighting: { ambient: 0.55, diffuse: 0.7, specular: 0.35, roughness: 0.5, fresnel: 0.2 }, lightposition: { x: -2200, y: 1800, z: 3600 } }`. `t` is optional (the light is the same in both themes). Spread it into `mesh3d` traces too. The Home terrain already uses it.

### Home auto-orbit

`useAutoOrbit(plotRef, enabled)` (`src/charts/terrain/useOrbit.ts`) turns a gl3d camera at 8 deg/s and 10 fps through `setSceneCamera` (usePlotly's guarded relayout; no new WebGL context). It pauses on hover, pointer down/drag, a hidden tab or view, and reduced motion. It returns `{ playing, toggle, handlers, reduced }` for a Pause/Play `IconButton` and the wrapper's pointer handlers. Only the Home hero uses it by default.

### Shell notes

Top bar: `data-compact` flips after 24 px of scroll (h-16 to h-14, stronger glass). Sidebar: one `motion.span layoutId="nav-active-pill"` slides between items; each link's `title` shows the view's one-line question. `ViewSlot` runs `omega-view-in` (240 ms fade, rise, de-blur); `html { scroll-behavior: smooth }` is switched off by the global reduced-motion rule. The e2e specs emulate `reducedMotion: 'reduce'` in `openView` / `openAt` for deterministic layout.

## Wave 10 "Atrium" (read this section first; it replaces the Wave 8 and 9 look and nav notes above)

Everything is in `frontend/src/components` (import from `'../../components'`), words in `src/lib/words.ts`, theme in `src/theme.css`. **There is no sidebar and no side drawer any more.** Navigation is the floating glass top bar (`TopBar`: brand, Home, Simulate, Predict, Strategy and Workspace mega menus, Gallery, ticker, palette, health, theme, help); below 900 px a menu button opens a full screen sheet that slides down from the top. `useIsMobile` (767) still exists; `useIsCompactNav` (899) drives the bar.

### Do and do not

- **Do not draw plain boxes.** A titled block is a `Plate`; a page block is a `Section` (label tab on a shelf); stats are `StatTile` lozenges; tables are `TableCard` or `LedgerTable`; charts are `ChartCard` (bezel and screen). Never write `border border-line rounded-lg p-4` for a panel. If you need a small surface, use `className="glass"` (asymmetric radius, bevel, grain) and no more than that.
- **Every id shown to a person goes through `src/lib/words.ts`** (`engineName`, `modelName`, `strategyName`, `modeName`, `metricName`, `paramName`, `runKindName`, `runStatusName`, `sourceName`, ...). Delete local label maps. Never render a raw API id, `snake_case` or `kebab-case`.
- **Never type an underscore, a hyphen between letters or digits, an en or em dash, or a spaced hyphen in any visible string**: JSX text, `<option>`, `placeholder`, `aria-label`, `title`, Plotly titles, axis titles, trace names, hover templates, tooltips, toasts, gallery titles. (`e2e/words.spec.ts` scans all of them on all 12 views.) Tickers as the user typed them (`BRK-B`, `BTC-USD`) are the only exception. Write "for example SPY, Apple or Bitcoin" in placeholders.
- **Dates are long** ("25 November 2026"; "25 Nov 2026" in tight spots): `fmtDate(x, 'long' | 'short')`, `fmtRange(a, b)` ("a to b"), `fmtDateTime`. Never `2026-11-25` or an ISO timestamp. Ranges of money read "$618.12 to $951.96" (`fmtMoneyRange`).
- **Negative numbers use the true minus sign U+2212**: `minus(formatted)`. Plotly already does this for tick labels; for text you format yourself call `minus()`.
- **A missing value reads `n/a`** (`MISSING` from words.ts), never an em dash. `StatTile` and `MetricCard` do this for you (still `title="undefined"`). Tests that looked for the em dash now look for `n/a`.
- Spell out jargon on labels: Value at Risk, Expected Shortfall, out of sample, Deflated Sharpe Ratio, Probability of Backtest Overfitting, Chance of a gain, Quasi Monte Carlo (`ABBREVIATIONS` in words.ts). Proper model names (GARCH, Heston, Merton, ARIMA, LSTM) may stay.
- Wrap each major block in `<Section id title>`; the page header lists them in its "Jump to" dropdown automatically. Section and Plate titles are written on tabs, so keep them short, full words, and **different from each other** (do not name a Section "Settings" and the ControlCard inside it "Settings").
- Do not wrap `ChartCard`, `ControlCard`, `TableCard`, `StatGrid`, `PageHeader` or `EmptyState` in `Reveal` (they reveal themselves).
- Overlays (menus, dropdowns, lightboxes, toasts) render through a portal on `body`. Never leave `transform` or `filter` on an ancestor after an animation (`animation-fill-mode: backwards`, never `both` or `forwards`).
- Under reduced motion and in jsdom, content must appear without waiting for an animation (the motion components already do this).

### `Plate`

```tsx
<Plate label="Settings" icon={SlidersHorizontal} level={2} tone="accent" as="section" ariaLabel testId className bodyClassName reveal flat tabExtras={<InfoTip text="..." />}>...</Plate>
```
The shape of the app: a thick glass plate with a raised label tab on its top edge (icon coin plus the full word label, which IS the plate's heading, `level` 2 to 4, default 2), asymmetric radii, one chamfered corner (top right) with its own bevel line, a contact shadow and the pointer sheen. Props: `label?` (no label means no tab), `icon?`, `level?` (2 | 3 | 4), `tabExtras?` (right of the label: InfoTip, SampleBadge), `tone?` (accent, up, down, warn, info: the tab and glow colour), `as?` (`section` default, `div`, `form`), `onSubmit?` (with `as="form"`; Enter submits), `ariaLabel?` (defaults to the label), `testId?`, `className?` (on the root), `bodyClassName?` (on the glass face: padding and gap; tab plates get extra top padding; override with important utilities such as `!p-3`), `reveal?` (default true), `flat?` (square off the chamfer), `fullscreen?` (internal). `ControlCard`, `ChartCard`, `TableCard`, `PageHeader` (no tab) and `EmptyState` are all Plates. Exports `TONE_VAR`.

### `Section`

```tsx
<Section id="results" title="Results" icon={Gauge} tab reveal className="grid gap-4 lg:grid-cols-2">...</Section>
```
Props unchanged from Wave 9 plus `icon?` (small icon on the tab) and `tab?` (default true; false draws no tab but still registers for Jump to). Renders a `<section id tabIndex=-1>` with a **label tab on a ruled shelf** (`data-testid="section-tab"`, `aria-hidden`: the tab text is decorative because the Jump to menu and the plates below carry the names), then the content in a grid. `className` applies to the **content**, not to the tab. The title goes through `plainWords`. `SectionScope` is mounted by the view host; `useSections()` lists the entries. **The Wave 9 `SectionRail` is removed**; the page header's `JumpMenu` replaces it.

### `PageHeader`

`<PageHeader view="forecast" actions={...} chips={...} advice />` is unchanged for views. It now renders a glass plate with the group art scene (`GroupArt`), an **eyebrow above the h1** (`data-testid="page-eyebrow"`, the group name: Simulate, Predict, Strategy, Workspace), the icon coin, the h1, the one line question, the advice chip and, when the page has two or more `Section`s, a **Jump to** dropdown (`JumpMenu`: a portalled `role="menu"` listing the sections; arrows move, Esc closes, smooth scroll). Optional `group?: ViewGroup` for a page without a `view`.

### `ChartCard` (display frame) and the gallery

Existing props are unchanged. The card is a Plate (title on the tab, `level` 3, info and SAMPLE badge beside it) and the chart sits in a **bezel with a screen glow** (`data-chart-body` is the screen). New props:

| Prop | Meaning |
|---|---|
| `galleryOrigin?: { symbol?: string; runLabel?: string }` | Caption details for the gallery: the ticker as the user typed it and a short full word description, for example "Geometric Brownian Motion, 2,000 paths". The **view id comes from context** (`useCurrentViewId()`, provided by the view host). |
| `galleryTitle?: string` | Gallery title; defaults to the card `title`. Full words. |
| `collect?: boolean` | Default **true**. `false` keeps the chart out of the gallery and hides its Save button (Home terrain, previews, empty state art). |

Collection is automatic: after the inner `.js-plotly-plot` fires `plotly_afterplot` (debounced 600 ms, then idle time) the card builds a `ChartCapture` from `gd.data` and `gd.layout` (typed arrays become arrays; width and height are dropped; `is3d` is set for surface, mesh3d, scatter3d and friends) and calls `addToGallery` from `src/gallery/store.ts`. A camera only relayout (same `gd.data`) creates nothing; nothing is captured unless Plotly really drew (`gd._fullLayout`), so the jsdom mock never collects. The header has a **Save** button (`aria-label` "Save to gallery", "Saved to gallery" once pinned; disabled until the plot has drawn) that pins the item and shows a toast. Give every chart a good `title` or `galleryTitle` and a `galleryOrigin`; do nothing else.

### `TableCard` and `LedgerTable`

```tsx
<TableCard title="Forecast leaderboard" subtitle="..." info="..." columns={[{ key: 'model', label: 'Model' }, { key: 'crps', label: 'Continuous Ranked Probability Score', align: 'right' }]}
  rows={[{ model: 'Random Walk', crps: '0.0123' }]} note="Lower is better." isSample galleryOrigin={{ symbol: 'SPY', runLabel: '...' }} collect toolbar footer testId ariaLabel maxHeight emptyText icon
  renderCell={(value, row, column, rowIndex) => <Badge>{value}</Badge>}>
  {/* optional children (node or ({columns, rows}) => node) REPLACE the default ledger: rich or expandable rows */}
</TableCard>
<LedgerTable columns rows caption emptyText renderCell rowKey maxHeight testId ariaLabel />
```
`columns`, `rows`, `title`, `subtitle`, `note`, `isSample`, `galleryOrigin`, `collect` match `TableCapture` in `src/gallery/types.ts` exactly: **rows are already formatted strings (or numbers or null), exactly as shown**. The ledger prints alternating rows on glass with a sticky header and a ruler edge; `align: 'right'` right aligns numbers in mono; a leading hyphen minus is shown as U+2212 and null as `n/a` (`cellText`). The card is captured into the gallery in idle time whenever its rows change and has the same Save pin as charts. Use it for every results or prediction table (forecast leaderboard, engine compare table, backtest metrics, optimiser top trials, diagnostics, convergence table, regime table). If you need a rich body (expanding rows, bars), pass `children` and still pass `columns` and `rows` for the gallery.

### Other restyled pieces (props unchanged)

`StatTile`: a glass **lozenge** with a coin icon (no icon, no coin); missing values read `n/a`. `ControlCard`: a Plate form. `EmptyState`: a Plate with a big coin. `Notice`: coin plus text. `Advanced`: a **drawer that slides open inside the plate** (children stay mounted, closed means the panel is `hidden`). Inputs are recessed wells (`.field`), `Segmented` is a recessed track with a raised chip, `Button` primary is brushed metal with a 1 px press, `Badge` and `Chip` are glass gems, `Dialog` and `CommandPalette` are thick glass. New: `Toast` (`toast("Saved to your gallery.", 'up')` from anywhere; `ToastHost` is mounted by `App`), `GroupArt` (`<GroupArt group="Predict" />`, decorative art per group), `JumpMenu`, `useCurrentViewId`.

### `src/lib/words.ts`

`engineName`, `modelName` (also `mc:<engine>` ids), `strategyName`, `modeName`, `metricName` (backtest, forecast score and simulation statistic ids), `paramName`, `runKindName`, `runStatusName`, `sourceName`, `sizingName`, `methodName` (optimiser search), `objectiveName`, `assetClassName`, `copulaFamilyName`: id to full word name, with a Title Case fallback for unknown ids. `plainWords(textOrId)`: sanitiser (underscore and hyphen between letters or digits become a space, en or em dash and spaced hyphen become a comma or "to" between numbers, ISO dates become long dates, a hyphen minus before a number becomes U+2212, tickers and numbers are kept; a bare lower case id also gets a capital). `titleCase`. `fmtDate(d, 'long' | 'short')`, `fmtDateTime`, `fmtRange(a, b, style)`, `fmtMoneyRange`. `minus(n)`. `hasForbiddenDash(text)` (the e2e spec carries a copy of its regexes). `MISSING` ("n/a"), `MINUS`. Dictionaries are exported too (`ENGINE_NAMES`, `MODEL_NAMES`, ...) and `ABBREVIATIONS` maps VaR, CVaR, OOS, DSR, PBO, PSR, P(up), QMC, CPCV to full words. The API ids behind every enum are covered by `tests/lib/words.test.ts`.

### Shell notes

`data-testid`s: `top-bar` (`data-compact`), `nav-pill` (one sliding pill, `layoutId`), `mega-menu` (portal, `data-group`), `mega-art`, `mobile-sheet`, `page-header`, `page-eyebrow`, `section-tab`, `jump-to`, `jump-menu`, `toast`, `toast-host`, `group-art`. The bar nav is `nav[aria-label="Views"]`; a group trigger has `data-active` and `data-nav-top`; a mega menu card is `a[data-nav-card="<viewId>"]`. e2e helpers `navTo(page, id, label)` and `activeNav(page)` in `e2e/screens/_helpers.ts`. Alt digits and Ctrl+K, `?`, Esc are unchanged; Gallery has no Alt digit. Light and dark are both warm (night sky indigo with sunrise accents; porcelain with daylight): use tokens (`text-ink`, `text-muted`, `text-accent`, `--accent-1` amber, `--accent-2` coral rose, `--accent-3` violet, `--up` teal) and never hard code colours.

## Wave 11 "Minimal" (read this after Wave 10; where they disagree, this section wins)

The brief is `docs/plans/ui_wave11_brief.md`. The kit keeps every Wave 10 name, prop and test id, so views compile unchanged; only the look and the amount of text change. **Colours are "Midnight Indigo"**: dark `--bg` #0a0c12 (blue black), light #f5f6fa (cool porcelain); one indigo to violet accent (`--accent`/`--accent-1` #8b8cff dark, #4f46e5 light; `--accent-2` #b49cff / #7c3aed; `--accent-3` sky); semantic `--up` mint, `--down` rose, `--warn` amber, `--info` sky (light `--up` #047050 and `--warn` #a64a08 are the brief's values tuned a few percent darker for AA on their 15% tints). Never hard code colours; use tokens (`text-accent`, `text-up`, `--c1..c8`).

### What changed in the kit (props unchanged unless listed)

- **Plate / glass:** frosted glass (20 px blur), one 1 px specular hairline on the top edge, a faint inner highlight, one soft ambient shadow plus a tight contact shadow. One radius family: 16 px plates, 12 px controls, 999 px pills. No bevel, grain, brushed metal, chamfered corner, caustic or asymmetric radius. The label tab is a small pill straddling the top edge (icon plus 13 px medium Inter label). `Plate` `flat` is now a **no-op**. The pointer sheen shows only on interactive cards (`.glass.lift`, `[data-sheen]`), at half strength.
- **Motion:** `Tilt`, `Magnetic`/`useMagnetic` and `useRipple` are **pass-throughs/no-ops** (the exports and the pure helpers `tiltAngles`, `magneticOffset` stay). Buttons no longer ripple or pull. `Reveal` is 300 ms with an 8 px rise and no blur (`y` default 8; `RevealGroup` stagger default 0.05). The view transition is 200 ms. Press feedback (1 px down), the mega menu and the Home terrain orbit with its Pause button stay.
- **Backdrop:** one slow dim gradient glow plus about 36 stars (dark theme only). No aurora ribbons, no contour lines. `GROUP_PALETTE` hues are indigo, violet and blue variations. Static under reduced motion.
- **Page header:** `PageHeader` is the group eyebrow, a small icon, the h1 (28 to 32 px, Space Grotesk), the question, the "Research only · not investment advice" pill (kept, it is the in-view disclaimer) and `chips`, on a soft wash in the group hue (`data-testid="header-wash"`). The hero art band, `hero-scrim` and `hero-art` are gone from headers. **Pass only a `SampleBadge` as `chips`**, nothing else. `GroupArt` is now a soft wash `div` (no scene); `HeroArt` is one wash.
- **EmptyState:** one line and one button. `title` is the line. With `actions`, the `hint` moves into an InfoTip next to the title; with no actions the hint stays visible as muted text (a real notice or API message). **Pass one action.** The wrapper is a plain `div` (no tilt).
- **StatTile:** icon in a tinted tile, the big number in Space Grotesk (`.num-lg`), tabular figures, no tilt. `.num` is now Inter with tabular figures (not mono).
- **Fonts:** Inter for all UI text; Space Grotesk only for h1 and big numbers (`font-display`, `.num-lg`). h2 to h4 are Inter.
- **Chart colourway** (`plotTheme.ts`, `--c1..c8`): indigo (the accent), violet, mint, amber, sky, rose, pink, slate. **The index meaning is stable**: `c[0]` primary line, `c[1]` second series, `c[2]` good, `c[3]` caution, `c[4]` blue or positive in heatmaps, `c[5]` bad. The diverging scale is rose to sky (dark) or rose to indigo (light).
- **Shell text:** nav and menu labels are one word; `GROUP_INFO` and view `blurb` at most 6 words; `question` at most 7 words (tests enforce it); the snapshot banner is one line; the palette and help text are one line each.

### Text rules for the view builders (the brief's section 3, in numbers)

1. **Budget:** each view's visible empty state text is at most 60% of its Wave 10 words (`e2e/budget.spec.ts` holds the baselines and measures with `document.body.innerText`; tooltips and InfoTips are hidden text and do not count, so detail moves there).
2. **Labels:** page `Section` and `Plate` titles one or two words; chart titles 2 to 4 words with a short muted source line; form field labels one or two words; `FormSection` titles one or two words; buttons one to three words.
3. **Into InfoTips (`help`, `info`):** every explanation, definition, "how to read" text, model or strategy description, method detail and caveat that is not a warning. One or two sentences each. `Field`, `NumberField`, `SelectField`, `CheckField`, `FormSection`, `StatTile` (`help`) and `ChartCard` (`info`) all take it. Prefer `help` over `hint`: `hint` text is always visible, so use it only for a value that changes (a count, an estimate).
4. **Remove:** subtitles and descriptions that restate the title, intro paragraphs, "Defaults are filled in" lines, stats captions and `ControlCard` `description`.
5. **Never remove:** error messages and `ErrorState` details, API `warnings` (`WarningList`), the not investment advice pill and footer, SAMPLE markers and badges, any metric value or table column, the "Cancelled" and progress states, accessible names.
6. **Empty states:** one short line plus one primary button (`actions={[one]}`). **Advanced** stays collapsed by default.
7. **Words rule still applies** (`words.ts`, `e2e/words.spec.ts`): full words, no underscores or dashes in anything visible, in tooltips included.
8. Do not wrap `ChartCard`, `ControlCard`, `TableCard`, `StatGrid`, `PageHeader` or `EmptyState` in `Reveal`. Keep `data-testid`s and ids that tests use.

### Props that changed or became no-ops

`Plate.flat` (no-op), `Tilt` (div, `max` ignored), `Magnetic` (renders children only), `useMagnetic` and `useRipple` (no-ops), `Reveal.y` default 8, `GroupArt.seed` and `PageHeader` art (ignored), `HeroArt` (one wash). `AdviceChip` text is unchanged. New: `.num-lg`, `.header-wash`, `header-wash` test id. Removed CSS: `.hero-art`, `.hero-scrim`, `.hero-boost`, `.hero-glow`, `.text-on-art`, `--art-max`, `--scrim-min`, `--bezel`, `--glass-edge-lo`, `--glass-edge-dark`, the ripple, caustic and float keyframes. Views that carry their own CSS (the gallery's `gx-*` rules) should switch their hard coded warm colours to tokens.
