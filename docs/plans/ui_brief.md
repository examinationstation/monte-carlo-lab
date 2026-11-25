# UI builder brief (Wave 5): common part

Project: Omega Monte Carlo Lab. A local research app (FastAPI on :8000, React/Vite on :5173, which proxies `/api`). This wave builds every view in master prompt §7. **Research and education tool, not investment advice.** The UI must be honest:
- Show the statistical warnings the API returns.
- Label SAMPLE data.
- Never invent a number. Every value shown comes from an API response.

## Read first
- `agents/builder.md`, `CLAUDE.md`, `docs/plans/wave5.json` (your task and owned files)
- `frontend/src/api/types.ts`: GENERATED, never edit. Wrapper types are in `frontend/src/api/client.ts`.
- `backend/api/schemas.py`: field meanings and units are in the `Field(description=...)` text.
- Existing patterns to copy:
  - `frontend/src/charts/usePlotly.ts`: the Plotly hook, `PLOT_CONFIG` without cloud or share buttons. Keep it that way; that's a privacy rule.
  - `charts/common.tsx`: `PlotFrame` with PNG and CSV export, `downloadText`, `rowsToCsv`, `bandTraces`.
  - `charts/plotTheme.ts`: `plotBaseLayout`, `useThemeVersion`, colour tokens.
  - `views/SimulateView.tsx` and `views/useSimulate.ts`.
  - `theme.css`: the glass panels and CSS variables.
- `docs/verify/wave4.md` "Wave 5 risks". Backtest and Optimiser builders: these are requirements.

## Design rules (§7)
- Dark theme by default; light theme recolours live through `useThemeVersion`. Glass panels. One accent colour (`--accent`) plus a colour-blind-safe palette (Okabe–Ito). Never encode a meaning by red/green alone; add a sign, a label or a pattern.
- Every chart can be exported to PNG and CSV through `PlotFrame`.
- Every view has:
  - a skeleton loader while loading;
  - an empty state that says what to do;
  - an error state that shows the API's `detail` text.
- Use WebGL traces (`scattergl`) for anything over ~1k points, and send at most 500 display paths.
- Keep interactions under 100 ms. Do heavy client-side resampling in a Web Worker (`src/workers/`) only if it's measurably needed.
- Layout works at 375 px wide with no horizontal page scroll. Charts resize.
- Keyboard: the shell owns the global shortcuts. Views may add local ones; document them in the view's help text.
- Long jobs:
  - Use `useJob` from `src/api/useJob.ts`. It calls `/estimate`, picks sync or `?background=true`, streams `WS /progress/{run_id}` and supports cancel through `POST /runs/{id}/cancel`.
  - Show a progress bar and a Cancel button.
  - A cancelled run shows "Cancelled", not an error.
- Accessibility: buttons are `<button>`, inputs have labels, charts have an `aria-label` summary.

## Rules
- Edit only your owned files. Don't edit `types.ts`, `client.ts` (unless you own it), `App.tsx`, `charts/index.ts`, or other builders' folders. Import shared helpers directly from their files. If you need a change to a shared file, stop and report it.
- Windows PowerShell 5.1 (no `&&`). Before running `npm`/`npx`, refresh PATH: `$env:Path=[Environment]::GetEnvironmentVariable('Path','Machine')+';'+[Environment]::GetEnvironmentVariable('Path','User')`. Write files only with the Write/Edit tools (no BOMs). No package installs.
- Tests: vitest + Testing Library (tests live under `frontend/tests/<your area>/`, vitest includes `tests/**`) with mocked `api`/`fetch`. For every view, cover: rendering with a realistic fixture (build it from the generated types; for a backend-shaped fixture you may capture a real API response, save it as a JSON fixture in your folder, and say so), the empty state, the error state, and the key interaction. `npx vitest run <your paths>` and `npx tsc --noEmit -p .` must pass.
- Check your view in the real browser if you can: backend `cd backend; .venv\Scripts\python.exe -m uvicorn api.main:app --port 8000`, frontend `npm run dev`. If you can't, say so. The orchestrator checks every view in the browser anyway.

## Return (per builder.md)
- Result: components, files, and how the view is reached.
- Verified: real test output, tsc, the browser check (if done), perf numbers.
- Doubts.
