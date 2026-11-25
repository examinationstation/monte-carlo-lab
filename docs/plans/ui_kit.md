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
