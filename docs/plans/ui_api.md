# UI API reference for Wave 5b builders (written by the orchestrator from the w5-shell report)

## Components (`import { ... } from '../../components'`)
- `Skeleton({lines, height, label})`
- `EmptyState({title, hint, action})`
- `ErrorState({title, detail, onRetry})`: role="alert", shows the API detail verbatim
- `ProgressBar({pct | null, stage, onCancel})`
- `MetricCard({label, value, help, unit})`: null/undefined/NaN shows "—" with title "undefined"; data-testid="metric-card"
- `WarningList({warnings, defaultOpen})`
- `Segmented({label, options, value, onChange})`: accessible radiogroup
- `NumberField({label, value | null, onChange, min, max, step, hint})`

## Client (`import { api, ApiError, isRunStatusBody, type ... } from '../../api/client'`)
- **Types:**
  - Requests and results: SimRequest, SimResult, ForecastRequest, Forecast, BacktestRequest, BacktestResult, OptimiseRequest, OptimiseResult.
  - Runs: RunSummary, RunDiff, RunKind, RunStatus.
  - Data: DataSeries, DataSpec.
  - Engines and jobs: EngineInfo, JobAccepted, EngineName, DataSource.
  - Status: Estimate (`{est_seconds} & Record<string, unknown>`), ProgressMsg, RunStatusBody, ConsoleInfo.
  - Need another schema type? Use `components['schemas']['X']` from `../../api/types`. Don't edit client.ts.
- **`api` functions:**
  - Simulate: `simulate(req, signal?)`, `simulateBackground(req)`.
  - Forecast: `forecast`, `forecastBackground`, `forecastEstimate`, `models()`, `origins(runId, {model?, offset?, limit?})`.
  - Backtest: `backtest`, `backtestBackground`, `backtestEstimate`, `backtestModes()`, `backtestStrategies()`, `backtestScenarios()`. The last three return `unknown`: narrow them, and read the real JSON from the routes.
  - Optimise: `optimise`, `optimiseBackground`, `optimiseEstimate`, `trials(runId, {offset?, limit?, full?})` (unknown).
  - Runs: `runs({kind?, limit?})`, `run<T>(id)` (returns `T | RunStatusBody`; check with `isRunStatusBody`), `runDiff(a, b)`, `cancelRun(id)`.
  - Data and other: `symbols(q)`, `data({symbol, start?, end?, source?})`, `engines()`, `health()`, `console()`.
- **Errors:** every call throws `ApiError(status, message)` carrying the API detail.

## Long jobs (`import { useJob } from '../../api/useJob'`)
```ts
const job = useJob<BacktestRequest, BacktestResult>({
  estimate: api.backtestEstimate, run: api.backtest, runBackground: api.backtestBackground,
  fetchResult: (id) => api.run<BacktestResult>(id) as Promise<BacktestResult>, label: 'Backtest',
})
job.start(req); job.cancel(); job.reset()
job.status // 'idle'|'estimating'|'running'|'done'|'error'|'cancelled'
job.progress // {pct, stage};  job.result;  job.error (ApiError|null);  job.runId
```
Background happens automatically when the estimate is over 20 s.

## Shared state
- `useResultStore` from `../../state/resultStore` holds `lastSim` (the last SimResult from the Simulate view, or null), `lastRunIds` by kind, and `activeJob`.
- The views that need a simulation (distribution, regime, convergence) read `lastSim`. When it's null they show an EmptyState with a button that sets `location.hash = '#/simulate'`.
- They may also run their OWN /simulate calls (e.g. convergence seed sweeps, engine compare), each with its own useJob or direct `api.simulate` call.
- **Routing:** hash `#/<view id>`. Your view is `src/views/<id>/index.tsx`, with a default export. It's lazy-loaded.

## Charts
- Use `usePlotly` (`../../charts/usePlotly`), `PlotFrame` and the helpers (`../../charts/common`), and `plotBaseLayout`/`useThemeVersion`/`withAlpha` (`../../charts/plotTheme`). Copy the patterns from `charts/VolFan.tsx` and `charts/CorrelationHeatmap.tsx`.
- Put chart components in `src/charts/<your area>/`. Export pure figure builders (`xxxFigure(props, theme) -> {data, layout}`) so they can be unit-tested without Plotly.
- Tests run in jsdom; mock Plotly the way `tests/charts2.test.tsx` does.
