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
