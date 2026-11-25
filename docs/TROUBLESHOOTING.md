# Troubleshooting

Omega Monte Carlo Lab is a research and education tool. Not investment advice.

Part 1 is the standing troubleshooting matrix from the project spec (every row kept). Part 2 lists problems found during the build, with the fix that worked. Each row is symptom, cause, fix.

Quick checks first:

- Run `powershell -ExecutionPolicy Bypass -File scripts\doctor.ps1`. It prints the Python and Node versions, `node_modules`, ports 8000 and 5173, `.env`, and whether `/health` answers. It changes nothing.
- Open `http://localhost:8000/health` for the backend versions and Python path.
- Logs from `scripts\dev.ps1` are in `backend\.cache\` (`dev-backend.out.log`, `dev-backend.err.log`, `dev-frontend.out.log`, `dev-frontend.err.log`).

## Debug order

For anything not listed: **read the full error, reproduce it minimally, ask what changed, form one hypothesis and a test that disproves it, change one thing, halve the pipeline, print real values, fix the cause, re-run, add a regression test.** After 3 failed variations: stop, list facts versus assumptions, and get a second opinion.

---

# Part 1. Standing matrix

## Data

| Symptom | Likely cause | Fix |
|---|---|---|
| yfinance returns empty DataFrame | Rate limit, bad ticker, or yfinance version change | Retry with backoff, validate via `/symbols`, pin version, fall back to Twelve Data |
| Sudden price cliffs | Unadjusted splits/dividends | Use adjusted close; assert no daily move > 50% without a corporate action |
| Crypto has gaps on weekends | Using equity calendar | Use 24/7 calendar for crypto symbols |
| Timezone off by hours | Mixed tz-aware/naive indexes | Convert everything to UTC at ingest |
| Twelve Data 429 | Free-tier limits | Token bucket + Parquet cache; show remaining credits |
| Stale data shown | Cache key missing end date | Include date range + source in cache key; add "refresh" button |

## Simulation

| Symptom | Likely cause | Fix |
|---|---|---|
| Paths explode to infinity | Using arithmetic not log returns; σ in % not decimal; annual vs daily mix-up | Simulate in log space; assert σ < 5 (annualised); single `dt` convention |
| Negative prices | Arithmetic Brownian motion | Use GBM/log form |
| Heston variance goes negative / NaN | Euler scheme without truncation; Feller violated | Full-truncation or QE scheme; warn when 2κθ < ξ² |
| Results change every run | No seed / seeds not passed to workers | `np.random.default_rng(seed)`; spawn child seeds per worker |
| Fan too narrow vs reality | GBM ignores fat tails / vol clustering | Compare with GARCH/bootstrap; show calibration score |
| Out of memory | Full path matrix 100k × 1000 floats64 | float32, chunked simulation, stream quantiles, downsample for UI |
| Slow sim | Python loops | Vectorise across paths; Numba for step loops |
| GARCH fit fails to converge | Returns in decimals too small | Scale returns ×100 for `arch`, rescale after |
| HMM labels flip between runs | Label switching | Sort states by mean return/vol after fit |

## Prediction models

| Symptom | Likely cause | Fix |
|---|---|---|
| Amazing accuracy | Lookahead / leakage, scaling fit on full data | Fit scalers on train only; shift test; purged CV |
| Model worse than random walk | Normal for returns — this is information | Show it honestly in leaderboard |
| Intervals too narrow (coverage 60% at 90%) | Over-confident model | Conformal prediction wrapper to recalibrate |
| LSTM loss NaN | Unscaled inputs, LR too high | Standardise, gradient clipping, lower LR |
| ARIMA order search slow | Huge grid | Cap orders, use stepwise auto-ARIMA |

## Backtesting

| Symptom | Likely cause | Fix |
|---|---|---|
| Sharpe > 3 on daily equity strategy | Lookahead, zero costs, or overfit | Next-bar fills, add costs, check Deflated Sharpe and PBO |
| Results differ vectorised vs event engine | Off-by-one in signal timing | Shared signal-alignment helper + parity test |
| Drawdown shows 0 | Equity curve computed from returns not cumulated | Compute cumulative product, then running max |
| Optimiser picks lonely spike | Overfitting | Prefer plateau; report trials count in deflation |
| Short PnL wrong sign | Position sign convention | Unit test long/short symmetry |

## Backend / API

| Symptom | Likely cause | Fix |
|---|---|---|
| CORS error in browser | FastAPI CORS not configured | Allow `http://localhost:5173` in dev only |
| Request times out | Long sim on request thread | Background task + WebSocket progress + job id |
| Pydantic validation 422 | Frontend types drifted | Regenerate TS types from OpenAPI; CI check |
| `ModuleNotFoundError` | Wrong venv | `make doctor` prints Python path, versions, env (here: `scripts\doctor.ps1`) |

## Frontend / graphics

| Symptom | Likely cause | Fix |
|---|---|---|
| Browser freezes on 10k paths | SVG traces / sending all paths | WebGL (`scattergl`), ≤ 500 display paths, workers |
| Charts blank after resize | Plotly not resizing | `useResizeHandler` / ResizeObserver |
| 3D view black | WebGL context lost or unsupported | Fallback to 2D with banner; detect via `WEBGL_lose_context` |
| Jank on slider drag | Re-running sim per tick | Debounce 300 ms, run on release |
| Dark/light colours unreadable | Hard-coded colours | Theme tokens; contrast check ≥ 4.5:1 |

## Environment / Omega process

| Symptom | Likely cause | Fix |
|---|---|---|
| Two agents edited same file | Overlapping ownership | Re-split; ownership table in PLAN.md is law |
| Builder says "done", tests fail | Report ≠ proof | Orchestrator always runs tests itself |
| Context lost after compaction | State only in chat | Write PLAN/DECISIONS before compaction at 60% |
| Obsidian vault not found | Not connected / path differs | Log it, use defaults, ask the user once to add the folder |
| Windows path issues | Backslashes / long paths | `pathlib` everywhere; test on Windows paths |
| Fresh clone fails | Hidden local state | Fresh-environment check in Wave 6 |

---

# Part 2. Found during the build

Sources: `docs/LESSONS.md`, the wave logs in `docs/PLAN.md`, `docs/DECISIONS.md` and `docs/verify/wave0.md` to `wave5.md`. Items marked (Wave 6) were still being changed when this page was written.

## Setup and tooling

| Symptom | Cause | Fix |
|---|---|---|
| `openapi-typescript` crashes: `Cannot read properties of undefined (reading 'createKeywordTypeNode')` | TypeScript 7 (native port) has no JS `ts.factory`; the codegen declares only a peer dependency | Keep `typescript ~5.9.3` in `frontend/package.json` (DECISIONS #9). An npm `overrides` entry does not fix a peer dependency. Pin the root version |
| `npm install` pulls in peers silently | `.npmrc` had `legacy-peer-deps` | It was removed (DECISIONS #9). Use `npm ci` |
| A file starts with a BOM (an invisible first character breaks a parser or a diff) | Windows PowerShell 5.1 `Set-Content` and `Out-File` write UTF-8 with a BOM or the ANSI code page | Write files with an editor or the Write tool, or use .NET `UTF8Encoding($false)`. If you must use PowerShell, pass `-Encoding ASCII` for ASCII-only text. Python `open(..., encoding="utf-8-sig")` reads a BOM file safely |
| `python` is Python 3.8 and imports fail | Machine PATH puts Python 3.8 first. The project does not edit system PATH (DECISIONS #2) | Always call `backend\.venv\Scripts\python.exe` (Python 3.12). `scripts\dev.ps1 -SetupOnly` creates it |
| `npm` or `node` not found in a PowerShell opened before the install | The shell has an old PATH | Open a new shell. `dev.ps1` and `doctor.ps1` refresh PATH from the registry themselves |
| `dev.ps1` says "Python 3.12 not found" | It looks for `%LOCALAPPDATA%\Programs\Python\Python312\python.exe`, then `py -3.12` | Install Python 3.12 (user scope) and re-run |
| `npx tsc --noEmit -p .` exits 0 for broken code | The root `tsconfig.json` only has references, so it checks nothing | Use `npx tsc --noEmit -p tsconfig.app.json`. When you first rely on a gate, break one thing on purpose to prove it can fail |
| pytest prints no "N passed" summary | `pytest.ini` has `addopts = -q`; adding `-q` on the command line makes it `-qq` | Run `.venv\Scripts\python.exe -m pytest -o addopts="" ...` to get the summary |
| `pytest` takes about 11 minutes | The full gate includes slow calibration tests and live-data tests | Fast loop from `backend\`: `.venv\Scripts\python.exe -m pytest -m "not slow and not network"`. Mark any test over about 20 s `@pytest.mark.slow` |
| `pytest` fails offline | Tests marked `network` fetch live data | Add `-m "not network"` |
| `scripts\dev.ps1 -Detach` hangs when piped (`... \| Select-Object`) | The child servers inherit the stdout handle, so the pipe never closes | Do not pipe it. Run it bare, then read the logs in `backend\.cache\` |
| `Port 8000 is already in use` (or 5173) | An earlier dev stack is still running | If you started it with `-Detach`: `scripts\dev.ps1 -Stop`. Otherwise `taskkill /PID <pid> /T /F` with the PID that `dev.ps1` prints. `-Stop` only kills the process it recorded (it checks the start time and path), so it is safe after a reboot |
| Playwright cannot launch a browser | `playwright.config.ts` uses the installed Microsoft Edge (`channel: 'msedge'`) to avoid a download | Install or repair Edge. Run `npx playwright test` from `frontend\`. The config reuses a running dev stack, or starts one |
| Two Playwright runs interfere | Both use ports 8000 and 5173 | Run a single instance |
| Screenshots in `frontend/e2e/screens/` are stale | They are only written when `SCREENSHOTS=1` | Set `SCREENSHOTS=1` for the run that regenerates them |
| Browser timings look 3 to 4 times slow (a 3D toggle took 4 s) | A hidden or background browser pane throttles `requestAnimationFrame` | Measure in a visible window or headless Playwright with a real GPU |

## Data sources

| Symptom | Cause | Fix |
|---|---|---|
| yfinance returns nothing, or errors with a rate limit | yfinance rate limit, network outage, or a bad ticker | The loader retries transient errors 3 times (0.5, 1, 2 s) and an empty result once. Check the symbol with the search box (`/symbols`), wait, or set `source` to `twelvedata` or `ccxt`. Set `TWELVEDATA_API_KEY` in `.env` for Twelve Data |
| A red SAMPLE banner and smooth fake-looking prices | With `source=auto` every real source was unavailable, so the loader fell back to deterministic SAMPLE data. Every view labels it `SAMPLE` | Fix the network or wait out the rate limit, then re-run. Choose an explicit source (`yfinance`) to get an error instead of a fallback. Never read results on SAMPLE data as market behaviour |
| `unknown symbol X` (HTTP 404) in auto mode (Wave 6) | Policy (DECISIONS #16): when a source answered "no data" and nothing was blocked, auto mode returns 404 `unknown symbol X (tried ...)` and does not invent data. It falls back to labelled SAMPLE only on an upstream outage or an unexpected error. `source=sample` is unchanged | Check the ticker. Crypto pairs use a slash (`BTC/USD`) |
| An explicit source shows an error and no SAMPLE fallback | An explicit real source never falls back | Switch to `auto`, or fix the source |
| HTTP 503 `UpstreamError` / `SourceUnavailable` | Source outage or a missing key (for example Twelve Data without a key) | Wait and retry, or use another source. Mapping is 422 invalid request, 404 no data, 503 source unavailable (wave 1 fix round) |
| Old prices after the market moved | Parquet cache in `backend\.cache\prices\`; a file is fresh for 12 hours when the range reaches today | Delete the matching file in `backend\.cache\prices\` (the `refresh` flag exists on `load_prices`, but the API and UI do not expose it). The cache key has the source, asset class, symbol, interval and date range |
| `BTC/USD` and `BTC-USD` returned the same data | They used to share a cache file | Fixed: the asset class is part of the cache file name (wave 1 D4) |
| Twelve Data prices look different from yfinance | Twelve Data prices are not dividend-adjusted | The loader adds the warning "twelvedata: prices not dividend-adjusted". Prefer yfinance for adjusted close |
| Crypto from `ccxt` has only about 720 daily bars | The Kraken endpoint serves a limited history | `auto` tries yfinance first for crypto, then ccxt |
| A copula run with a crypto primary and an equity secondary skips weekend dates | A mixed copula aligns on NYSE sessions (ppy 252) | Expected. Use only crypto symbols for a 24/7 calendar |
| Open/high/low of 0 break returns | Bad rows from a provider | `clean.finalize` drops them (wave 1 D1). NaN opens in a backtest are forward-filled and counted in the warnings |

## Simulation and engines

| Symptom | Cause | Fix |
|---|---|---|
| `422 estimated N s — use background=true` | The estimate for a synchronous request is over 30 s (`SYNC_MAX_SECONDS`) | Run it in the background (since Wave 6 the UI does this itself, with progress and Cancel, for more than 5e6 cells or an estimate over 20 s). `POST /simulate/estimate` returns `{est_seconds, cells, engine}`. A large Heston run (100k paths by 500 steps) took 36.7 s synchronously in the Wave 4 check (docs/PLAN.md) |
| Expected return looks wrong for GARCH, EGARCH or FHS | With Student-t innovations `E[S_t]` is formally infinite, so the sample mean is tail-dominated | Read the median and quantiles. The engine warns when the fitted `nu` is below 4 (wave 2 D2) |
| Quasi-random numbers (QMC) switch is disabled | Only GBM supports QMC. Antithetic works for GBM, Merton (diffusion only), Heston, GARCH-family and the Gaussian copula | Use pseudo-random numbers for the others |
| Different last digits between two machines for GARCH/FHS | The `arch` optimiser path differs by BLAS thread count | Fixed by pinning BLAS threads (`threadpoolctl`) during the fit (DECISIONS and PLAN wave 2). Rounding alone did not fix it |
| HMM states named "high-vol" and "low-vol" instead of bull and bear | Both fitted state means have the same sign, so a "bear" label would be dishonest | Expected (see `docs/MODELS.md`) |
| VG or NIG fan has fat tails but no crash skew | These two fits give symmetric tails and under-fit skew and kurtosis | Use FHS, bootstrap or GJR-GARCH if crash asymmetry matters (see `docs/MODELS.md`) |
| `bootstrap requires the fitted history` | Bootstrap and FHS need the fitted return history or residual pool; they cannot run from parameters alone | Run them through the app (fit, then simulate) |
| Engines differ by drift, not by risk model | A fit used the wrong drift | Rule: the fitted arithmetic drift is the sample drift `mean(r) + var(r)/2` for every engine (HMM is the documented exception). The arch t-location is never the drift |
| 422 `unknown ... keys` for an engine override | Each engine declares `param_keys` and rejects the rest (DECISIONS #10) | Use the keys shown in the params panel |

## Prediction models

| Symptom | Cause | Fix |
|---|---|---|
| Conformal shows "not applied" or the coverage is unchanged | Conformal needs at least 20 earlier origins with known outcomes. The defaults (holdout 250, step 20) give 12 origins | Use a step of 5 or less, or a longer holdout |
| The forward forecast bands are not recalibrated by conformal | Only the holdout (rolling-origin) intervals are conformalised. Forward `ForecastSeries` bands are not | Documented in the run warnings. Judge the forward bands by the holdout coverage |
| Ensemble is very slow | The ensemble re-evaluates its members at each origin to compute CRPS weights: about 6 s per origin in docs/verify/wave3.md (D6) and about 12 s in the PLAN Wave 3 log | Use `method="equal"` (no calibration), fewer origins, or run in the background |
| A forecast run takes several minutes | 48-origin runs took 344 to 400 s in docs/verify/wave3.md; a 743.6 s estimate appears in docs/verify/wave5.md | The UI estimates the cost first and runs long jobs in the background. Reduce models, origins or the horizon |
| No model beats the random walk | Normal for daily returns. The leaderboard says so (docs/verify/wave3.md: on SPY no model was significantly better) | Treat it as the result. The label "Significantly better than random walk" appears only if DM p < 0.05 and CRPS is lower. With many models, remember multiple testing (Bonferroni text in the UI) |
| LightGBM intervals too narrow | Boosted quantile trees under-disperse out of sample | `self_calibrate` (on by default for the grid models) widens them (docs/verify/wave3.md D7, fixed). Conformal helps after 20 origins |
| LSTM, GRU and TFT-lite are greyed out | torch is not installed in this venv (DECISIONS #12). It is a download of about 200 MB | Optional. From `backend\`: `.venv\Scripts\python.exe -m pip install torch --index-url https://download.pytorch.org/whl/cpu`, then restart the backend |
| A forecast with a deep model says "use background=true" or runs as a job | The deep models train in the first predict at every origin (TFT-lite ≈ 2 s per origin), so 60 origins exceed the 30 s sync limit | Expected. The UI runs it in the background with progress and Cancel |
| Quantile models show `fit_seconds` near 0 | They train lazily in `predict` per horizon | Expected |

## Backtesting and optimiser

| Symptom | Cause | Fix |
|---|---|---|
| DSR shows "—" (None) | Fewer than 5 logged configurations have a Sharpe, so the cross-trial variance is not trusted | Run more configurations, or read PSR. The warning explains why |
| DSR is much lower than PSR | That is the point: DSR deflates for the number of trials | Report `n_trials`. A grid on noise gave DSR below PSR in every run (docs/verify/wave4.md check 6e) |
| `n_trials` differs between cards | Three counts exist: requested, logged, and DSR input = the larger of the first two | Read the card text. Re-running the same config is not a new trial |
| mc_signal returns 422 for an engine | The engine needs more history than `lookback` allows | Raise `lookback` above the engine's `min_obs` (wave 4 D2) |
| mc_signal results go flat for some stretches | A refit failed and that block is held flat. The count is in the `fit_failures` warning | Try another engine or a longer lookback |
| Event mode is slow | It runs the strategy bar by bar. Stride 1 took about 5 to 7 s on 2,500 bars for the built-ins (docs/PLAN.md wave 4). The `mc_signal` event estimate is a guess (factor 5) | Run it in the background. The vectorised result equals it exactly for built-in strategies |
| Costs look tiny with market impact on | Impact is charged on the account `notional` (default 100,000) against 20-day dollar volume | Set `notional` to the account size you mean (wave 4 D3) |
| CPCV headline looks odd | The headline is path 0 of the CPCV paths; every path's Sharpe is in the distribution. Per-fold net return is null for CPCV | Read the Sharpe distribution and PBO, not the headline alone |
| Walk-forward numbers cover less than the full sample | The headline is the OOS-stitched series, starting at the first test row | The view labels the headline period by mode |
| Optimiser finds a spike | Overfitting | Read the plateau score (below 0.5 is a spike) and the held-out value |
| Cancel seems to do nothing | Cancel sets a flag. The loop notices at its next check, within about a second for most jobs. A cancelled run shows "Cancelled", not an error | Wait for "Cancelling..." to finish. Backtest, optimise and forecast poll the flag. Simulate cancel works since Wave 6 (a Heston 100k by 500 run cancelled in under a second). Before the Wave 5 fix round, forecast and optimise ignored it |
| Purged k-fold or CPCV leaks a little | The default embargo is 5 rows, shorter than the memory of some strategies (up to 252 rows) | Raise `embargo_bars` for long-memory strategies (docs/verify/wave4.md D10) |

## Backend and API

| Symptom | Cause | Fix |
|---|---|---|
| The UI says "Request failed (502)" | The Vite proxy answers 502 when the backend on :8000 is not running | Start the backend: `scripts\dev.ps1`, or from `backend\`: `.venv\Scripts\python.exe -m uvicorn api.main:app --port 8000`. Since Wave 6 the error says the backend is not reachable on :8000 and to run `scripts\dev.ps1`, and the header shows an "API ok/offline" dot that polls `/health` every 10 s |
| `Failed to fetch` or CORS error with a custom port | CORS allows only `http://localhost:5173` and `http://127.0.0.1:5173` | Use those origins, or change `allow_origins` in `backend/api/main.py` |
| Old runs in History show "not done" | Runs made before the file store existed. Dev data only | Ignore them and re-run |
| Runs stuck as queued or running after a crash | A crash left them open | The backend sweeps stale runs at startup (wave 1 D8) |
| Failed requests appear as error rows in History | Cheap validation used to run after the row was created | Fixed: bad requests (422, 501) no longer create a run row |
| `/runs/{id}/origins` is large | One record per origin with samples | The API is GZip-compressed and paginated |
| TypeScript types do not match the API | `frontend/src/api/types.ts` is generated | Start the backend, then `npm run gen:types` in `frontend\`. Never edit `types.ts` by hand |

## Frontend

| Symptom | Cause | Fix |
|---|---|---|
| Page scrolls sideways at 375 px | A grid item defaults to `min-width: auto`, so a wide table or chart widens the column | Use `minmax(0,1fr)` and `min-w-0`. This recurred in three views |
| A heatmap is a thin collapsed strip | Category labels that look like numbers were read as coordinates | Annotate category axes by index (fixed in `charts/common`) |
| Violin or box is empty with 5 points | Too few points for a violin | The view falls back to a box plus points |
| 3D cloud is one bright slice | The t=0 column dominated the density | Fixed: it starts at step 1 and scales each step by its own peak |
| Results vanish when switching view | A view was unmounted | Fixed: visited views stay mounted (hidden) so results and running jobs survive |
| First click on the 3D toggle takes about 1.5 s | Plotly builds the WebGL scene (dev build) and loads a lazy chunk. Later toggles took about 15 ms (docs/PLAN.md) | Expected on the first toggle |
| The Distribution slider felt slow | The whole figure was redrawn per input event | Fixed in the Wave 5 fix round (docs/PLAN.md: 70 and 138 ms down to a 12 ms median) |
| First load downloads a 5 MB script and Vite warns about chunks over 500 kB | Plotly was bundled into the main chunk (docs/verify/wave5.md D4) | Wave 6 lazy-loads Plotly |
| Cancel button, then nothing | See "Cancel seems to do nothing" above | The UI shows "Cancelling..." and then "Cancelled" |
| Charts show cloud or share buttons | They must not exist: the Plotly config removes them (DECISIONS #14) | Do not add `showSendToCloud` or Chart Studio buttons |
| Unit tests pass but the real browser is broken | jsdom cannot see layout, WebGL or Plotly coordinate rules | Run the Playwright suite (`npx playwright test`) and look at the page |
| A flaky vitest in the optimiser view | One optimiser test failed once in a full run and passed alone | Tracked in Wave 6 (`w6-polish`). Re-run it alone to confirm |

## Process

| Symptom | Cause | Fix |
|---|---|---|
| A fix passes its own test but numbers still disagree | Each part was right alone; the seam between two parts was wrong (for example the UI sent `copula_family` and the engine read `family`) | Run one end-to-end check that asserts on the final parameters. Compare parts against each other on the same real input |
| A statistic is formula-perfect but the p-value is off | Wrong units: a bandwidth in days on a series indexed by origins | Ask "in units of what index?" and test against a case with a known lag |
| "Fix by rounding" did not remove non-determinism | The real cause was BLAS threading; rounding cannot absorb a 1e-7 relative gap | Read the size of the discrepancy before accepting a numeric fix |
| A test asserts the implementation's own formula | Tautological anchor | Use an independent anchor (analytic formula or a separate implementation) |
| A builder claims a tool is missing | Builders can be wrong about the environment | Verify with one command |
| `scripts\dev.ps1 -SetupOnly` stops with `NativeCommandError` on an `npm warn ...` line | Windows PowerShell 5.1 turns a native tool's stderr into a terminating error under `$ErrorActionPreference = 'Stop'` when output is redirected; npm/pip print warnings on stderr | Fixed in Wave 6: setup runs native tools through `Invoke-Native`, which judges them by exit code only. If you call npm/pip from your own script, do the same |
