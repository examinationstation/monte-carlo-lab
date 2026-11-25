# Final verification (fresh context)

Verifier: fresh context, built nothing. Everything below was run by me against the live app (real yfinance data for SPY and BTC/USD) in Edge through Playwright (`channel: 'msedge'`). Scratch scripts live in the session scratchpad `verify6/`. I did NOT run the full backend suite (the orchestrator is running it); I ran `tests/test_edge_cases.py` only. Prior waves' evidence (`docs/verify/wave0-5.md`) was used as background, and the items that matter were re-checked.

## Verdict: SIGN-OFF WITH KNOWN LIMITS

All eight GOAL items are met, with two qualifications recorded below (D1, D2). No blocking defect was found. Nothing here prevents a user from starting the app on a fresh machine and using every view.

Qualifications the user should know about:
- **D1 (Medium):** one engine/symbol pair (`fhs` on `BTC/USD`, default 10-year window) fails with a 422 instead of a fan. 25 of the 26 engine/symbol pairs I ran returned 200. GOAL item 2 says "all engines run on SPY and BTC/USD", so item 2 is MET except for this pair.
- **D2 (Medium):** the Playwright suite has one intermittent failure (an uncaught Plotly WebGL error). The full suite was 49 pass, 1 fail, 1 skipped on run 1 and 50 pass, 0 fail, 1 skipped on run 2. Item 6 is MET on the latest run but the suite is not deterministic.

## Gates (run by me)

| Gate | Result |
|---|---|
| `npx vitest run` | 27 files, 334 tests, all pass (14.5 s) |
| `npx tsc --noEmit -p tsconfig.app.json` | exit 0 |
| `npm run build` (`tsc -b && vite build`) | OK in 2.0 s |
| `npm run check:bundle` | "bundle budget ok": entry total 144.2 kB gzip (limit 300); every lazy chunk 2-14 kB gzip (limit 150); the Plotly chunk is 1,373 kB gzip and is lazy |
| `npx playwright test` (single instance, reused the dev servers) | Run 1: 49 passed, 1 failed, 1 skipped (3 min). Run 2: 50 passed, 0 failed, 1 skipped (2.9 min). The skip is the opt-in `SCREENSHOTS=1` test |
| `pytest tests/test_edge_cases.py -o addopts=""` | 178 passed in 40.8 s |
| Backend full pytest | Not run by me (orchestrator is running it; results in `docs/PLAN.md`) |

## GOAL checklist

| # | Item | Status | Evidence |
|---|---|---|---|
| 1 | One command starts backend + frontend on a fresh clone | MET | `scripts\dev.ps1 -Detach -NoBrowser`: "Backend ready", "Frontend ready", exit 0; `/health` answers; `-Stop` stops both and nothing stays listening on 8000/5173. The fresh-clone copy was already verified by the orchestrator (not redone). Foreground mode (Ctrl+C stops both) was not exercised by me |
| 2 | All 13 engines run on SPY and BTC/USD; known-answer tests pass | MET with D1 | `POST /simulate`, 2,000 paths x 60 days, 12 single-asset engines x {SPY, BTC/USD}: 23 of 24 return 200 (0.0-2.0 s each). Copula with a second symbol returns 200 for both SPY+QQQ and BTC/USD+SPY. `fhs` on `BTC/USD` with the default window returns 422 (D1). Known-answer tests: not rerun (full pytest is the orchestrator's); `docs/verify/wave2.md` has independent re-implementations (Heston z = -0.02, Merton z = 0.77, HMM frequencies within 0.0009) |
| 3 | All prediction models produce calibrated intervals, evaluated on holdout | MET (prior evidence) | Not re-run (slow). `docs/verify/wave3.md`: no leakage, 12 models bit-identical under poisoning, metrics equal independent code. Registry check: 12 available + `lstm`/`gru`/`tft_lite` declared unavailable (torch not installed, DECISIONS #12, documented) |
| 4 | All backtest modes run with costs and the metrics | MET (prior evidence) | `docs/verify/wave4.md` (9 modes, 0.1-1.4 s, metrics equal independent code, PBO/purge/CPCV exact); `docs/verify/wave5.md` UI check: 27 metric cards equal the API for walk_forward. Edge-case suite covers `/backtest` and `/optimise` (178 pass) |
| 5 | Every UI view renders; 10k paths interactive (WebGL, <= 500 display paths) | MET | Details below |
| 6 | pytest, vitest and one Playwright e2e run green | MET with D2 | vitest 334/334; Playwright run 2 is 50 pass / 0 fail; run 1 had 1 flaky failure; `test_edge_cases.py` 178/178; full pytest is the orchestrator's |
| 7 | `docs/TROUBLESHOOTING.md` covers section 10 and build issues | MET | Diff of `docs/plans/troubleshooting_seed.md` against it: all 47 seed table rows are present; 46 are verbatim (after normalising non-breaking hyphens), 1 is deliberately reworded ("ask the user once" became "ask the user once"). The debug order is present. Part 2 "Found during the build" has 8 sections |
| 8 | Fresh-context verifier signs off with evidence | MET | This report |

### Item 5 in detail (10k paths, WebGL, display paths)

Default Simulate run: SPY, GBM, 10,000 paths, horizon 252.
- **Request body:** `{"engine":"gbm","horizon_days":252,"n_paths":10000,...,"display_paths":300}`. The response `display_paths` has 300 paths (schema caps it at 500: `schemas.py:138`, `le=500`).
- **Chart:** 9 traces, 78,470 points, trace types `scattergl` and `scatter`, canvas present.
- **First chart after Run:** 845, 675 and 664 ms (3 runs, page loaded and idle 2.5 s). A cold run with no idle wait took 2,576 ms (the lazy Plotly chunk is not yet prefetched, dev server). Under 2 s in the normal case; over 2 s only if the user clicks Run immediately after page load.
- **Hover latency** (60 mouse moves across the chart, mouse move to next painted frame): median 6.2 ms, p95 10.7 ms, one outlier of 114 ms.
- **Toggle 2D to 3D cloud:** 9, 20, 21 ms to next frame. **3D to 2D:** 199, 145, 138 ms. The first 3D scene build (WebGL) is slower; Wave 5 recorded about 1.5 s in the dev build.
- **Privacy:** 0 requests to a non-localhost host during the run.
- **Footer:** "Research and education tool. Not investment advice." is present and visible on all 10 views (checked in the DOM, one per view; it lives in `App.tsx:146`, outside the view host).
- **SAMPLE:** with source=sample the Simulate, Distribution and Convergence views show a SAMPLE label (2, 1, 1 occurrences). Other views reference `is_sample` in code (backtest, optimiser, forecast, regime, compare). History does not label sample runs (D6).

## Wave 6 deliverables

| Deliverable | Status | Evidence |
|---|---|---|
| Lazy Plotly + bundle budget | MET | `npm run build` then `npm run check:bundle`: entry 144.2 kB gzip (was 1.57 MB in Wave 5), Plotly 1,373 kB gzip in its own chunk; `dist/index.html` preloads only the runtime and jsx-runtime chunks, not Plotly |
| Backend-down message | MET | Backend process killed, real Vite proxy 502, Run clicked: alert "Simulation failed. Cannot reach the backend on port 8000. Start it with scripts\dev.ps1 (or run the backend from backend/ with uvicorn), then retry." with a Retry button |
| Health indicator | MET | Header shows "API ok" (green dot) normally and "API offline" (warning triangle, text) with the backend down; it stayed correct after 11 s |
| Background simulate with cancel (live, heston 100k x 500) | MET at API and in UI, with D3 | API: `POST /simulate?background=true` then `POST /runs/{id}/cancel`: status `cancelled` in 0.55 s. UI (estimate stubbed to 60 s so the UI picks background): requests were `/simulate/estimate`, `/simulate?background=true`, `/runs/{id}/cancel`; "Cancelled" shown in 866 ms. Without the stub the UI runs this case synchronously (D3) |
| Unknown symbol gives 404 in auto mode | MET | `/simulate`, `/backtest` and `/forecast` with `ZZZQQ9`: 404 "unknown symbol ZZZQQ9 (tried yfinance, twelvedata): yfinance: no data returned ... | twelvedata: TWELVEDATA_API_KEY is not set". Explicit `source=yfinance` also 404. Sample is used only for outages (not testable offline here) |
| Edge-case suite | MET | 178 passed. By hand: single day 422 "needs >= 2 daily returns", end before start 422, `n_paths=1, horizon=1` 200, 252M cells 422, future end 422. No 500 seen |
| README "Start" instructions | MET (background mode) | `scripts\dev.ps1 -Detach -NoBrowser` worked as documented, `-Stop` worked. The README says "In Wave 6 an unknown symbol returns a 404"; it reads like build history (cosmetic) |
| TROUBLESHOOTING contains every section 10 row | MET | See item 7 |
| MODELS.md facts (10+ spot checks) | MET, 0 wrong | See below |

### MODELS.md spot checks (all matched)

1. 13 engines, 12 + 3 models, 8 strategies: `/health` engines list, `models.registry.names()`, `strategies.registry.names()`.
2. Capability flags from `/engines`: GBM antithetic + QMC; Merton, Heston, GARCH, GJR, EGARCH, copula antithetic only; bootstrap, FHS, HMM, VG, NIG neither. All equal the table.
3. `min_obs`: gbm 2, merton 250, garch 500, fhs 500, vg/nig 500, bootstrap 250 (`engines/*.py`).
4. Model `min_obs`: baselines 30, arima/ets 250, garch_vol 501 (rows), bayes_drift 60, quantile_reg 300; hybrid_mc 250.
5. `MIN_CALIB = 20` (`api/services/forecast.py`).
6. `LABEL_SPAN = 2` (`core/types.py`).
7. Mode defaults in `schemas.py`: train_fraction 0.7, train_bars 504, test_bars 63, refit_every 63, embargo_bars 5, n_groups 6 / n_test_groups 2, fit_bars 1260, ruin_drawdown 0.5.
8. Heston QE with `substeps = 4` (`engines/heston.py`); ARIMA `_MAX_ARIMA_FITS = 12` (`models/classical.py`).
9. EGARCH log-variance clipped at ln(4) (`engines/garch.py`); GBM warns above daily sigma 0.1 (`HIGH_SIGMA_DAILY`).
10. Copula tails clipped to historical min/max (`engines/copula.py`).
11. All 29 test files named in the page exist in `backend/tests/`; every test function named in it exists.
12. No mojibake in `MODELS.md` or `TROUBLESHOOTING.md` (checked as UTF-8).

## Safety and honesty rules

| Rule | Status | Evidence |
|---|---|---|
| No trading code, no credential storage | PASS | Grep over code (not docs) for alpaca, interactive brokers, ib_insync, robinhood, tradier, place/submit/create_order, oanda, schwab, binance key: no hits. The only key is the optional `TWELVEDATA_API_KEY` read from `.env`; the frontend stores only the theme in `localStorage` (`state/uiStore.ts`) |
| Disclaimer footer on every view | PASS | All 10 views, see above |
| SAMPLE labelled | PASS with D6 | See above |
| No secrets in the repo | PASS | Grep for key-like strings (api key assignments, `sk-`, `AKIA`, `ghp_`, Bearer, secret) found nothing. Only `.env.example` exists (empty key); `.gitignore` has `.env`, `.env.*`, `!.env.example`; no `.env` anywhere in the tree |
| No external network calls from the frontend | PASS | No `http(s)://` URL in `frontend/src` or the CSS (only `@import "tailwindcss"`); 0 non-localhost requests in my Playwright runs. Plotly config forces `showSendToCloud:false` |
| Docs contain no personal data | FAIL (Low), D5 | README, TROUBLESHOOTING and MODELS are clean, and source code comments are clean. First name and local user path are in other docs (D5) |

## Defects

**D1. Medium. `fhs` on BTC/USD fails with the default window.**
- Location: `backend/engines/fhs.py:164` (the non-stationarity guard); the GJR fit at the boundary (also `fhs.py:103`).
- Repro: `POST /simulate` with `{"data":{"symbol":"BTC/USD"},"engine":"fhs","n_paths":10000,"horizon_days":252}`. Result: 422 "non-stationary: alpha + beta + gamma/2 = 1.0000 must be < 1". The same request with `"start":"2018-01-01"` or `"2021-01-01"` returns 200. The default start is a rolling "today minus 10 years", so the result depends on today's date.
- Impact: GOAL item 2 wording ("all engines run on SPY and BTC/USD") fails for this pair on the default range. The error is clear in form but not actionable (the user is not told to shorten the window).
- Fix: project the FHS GJR fit to the stationary region the way `garch.py` does for `gjr_garch` (that path works on the same data), or catch the boundary case, refit with `persistence <= 0.999`, and add a warning. Add a regression test on a BTC-like series. Failing that, make the message say "try a start date after 2018".

**D2. Medium. Intermittent uncaught Plotly error "Cannot read properties of null (reading 'gl')".**
- Location: Plotly's gl3d `recoverContext` (`plotly.js-dist-min`), triggered when the 3D path cloud is torn down; app side is `frontend/src/charts/usePlotly.ts` (the unmount cleanup that calls `purge`, and the `webglcontextlost` listener).
- Repro: `npx playwright test e2e/views.spec.ts -g "Distribution, Convergence, Regime, 3D cloud" --repeat-each=4`. The test fails with `console errors: pageerror: Cannot read properties of null (reading 'gl')`: it failed 2 of 4 repeats and 1 of the first full run, and passed in the second full run. A fixed-delay hand script did not reproduce it, so it is a timing race.
- Impact: the page logs an uncaught error; the UI still works. The e2e suite (item 6) is not deterministic, and the e2e helper (`e2e/screens/_helpers.ts`) fails any test with a console error, correctly.
- Fix: in the cleanup in `usePlotly`, keep a capture-phase `webglcontextlost` listener that calls `stopImmediatePropagation()` during teardown, so Plotly's own recover handler never runs after `purge`; or defer `purge` by one frame. Add a vitest or e2e test that toggles 3D to 2D 20 times under a console-error check.

**D3. Medium. Simulate near the size limit runs synchronously with no progress, and cancelling it does not stop the server.**
- Location: `frontend/src/api/useJob.ts:29` (background threshold 20 s), `backend/api/services/simulate.py` (estimate calibration), `frontend/src/views/useSimulate.ts`.
- Repro: UI Simulate, engine Heston, 100,000 paths, horizon 500 (the maximum, 50M cells). `/simulate/estimate` says 13.9-16.7 s, so the UI picks the synchronous path (no progress bar). The run actually took 30.6 s (the machine was also running the orchestrator's pytest, so some of that is load). Clicking Cancel at 3 s shows "Cancelled" at once, but `GET /runs` keeps showing the run as `running` for 30 s and then `done`: the server finished the job. No engine's estimate at 100k x 500 reaches 20 s (gbm 1.7, merton 4.0, heston 16.7, hmm 6.0), so the UI's background mode is never chosen for a legal request unless the estimate fails.
- Impact: the "background simulate with cancel" feature works (verified) but is unreachable for normal use; the heston estimate under-predicts by about 2x, which also weakens the 30 s sync guard.
- Fix: send runs above about 5e6 cells (or an estimate over about 5 s) to the background; calibrate the estimate with a large-cell point; make a sync run abort on client disconnect, or refuse to be cancelled in the UI (hide Cancel for sync runs).

**D4. Low. Pydantic validation errors are returned as a raw list repr.**
- Repro: `POST /simulate` with `end` before `start`: `detail` is `[{'type': 'value_error', 'loc': ['body','data'], 'msg': 'Value error, start must be before end', 'input': {...}}]` (huge request: `'msg': 'Value error, n_paths * horizon_days * assets = 252,000,000 e...'`).
- Impact: acceptable (no 500, message present), but verbose when shown in the UI.
- Fix: flatten FastAPI's 422 into `"data: start must be before end"` in an exception handler in `api/main.py`.

**D5. Low. Personal data in docs.**
- Where: first name and the user-specific path `<user home>\...` in `docs/CLARIFICATIONS.md:3,11,19`, `docs/DECISIONS.md:5,15,16`, `docs/GOAL.md:3`, `docs/LESSONS.md:3`, `docs/PLAN.md:17`, `docs/plans/troubleshooting_seed.md:71`, 2 lines in `docs/verify/*`; the local path also in `.claude/launch.json` (tool config, not part of the app).
- Repro: `Select-String -Pattern '<your name>|C:\\Users' -Path docs\*.md`.
- Impact: matters only if the repo is pushed or shared. README, TROUBLESHOOTING, MODELS and all source files are clean.
- Fix: replace with "the user" and `<repo>\` before `git init`/push; add `.claude/launch.json` to `.gitignore` or rewrite it with relative paths.

**D6. Low. History view does not mark SAMPLE runs.**
- Location: `frontend/src/views/history/` (run rows show symbol, method, seed; `RunSummary` has no source or `is_sample` field).
- Repro: Simulate SPY with source=sample, open History: the row reads like a real SPY run (0 occurrences of "SAMPLE").
- Fix: add `is_sample` (or source) to `RunSummary` and show a badge.

**D7. Trivial. Doc hygiene.**
- `docs/PLAN.md` row 6 still says "IN PROGRESS" (the orchestrator will update it); the `docs/DECISIONS.md` table has rows 8, 12, 13 out of order; README's "In Wave 6 an unknown symbol ..." reads as build history.
- `/health` returns the interpreter's absolute path (local only, by design for `doctor`).

## Known limits a user should know

- **Research and education only.** It never trades and never stores credentials. Model output is a distribution under assumptions, not a prediction of returns. On real SPY no forecast model beat the random walk significantly (`docs/verify/wave3.md`), and the UI says so.
- **Data:** yfinance is the default and is rate-limited and sometimes empty. With only unavailable sources, `auto` falls back to SAMPLE data, labelled in the views. An unknown symbol is a 404, not SAMPLE.
- **Deep models** (LSTM, GRU, TFT-lite) are unavailable (no torch).
- **VG and NIG** have symmetric tails and under-fit kurtosis. **HMM** labels are only "bear"/"bull" when the means differ in sign. Heston's fit is approximate, with no anchor for the fit itself (all in `docs/MODELS.md`).
- **Conformal** recalibration engages only after 20 origins; forward bands are not conformalised. CPCV headline is path 0. Event-mode backtests are slow and cannot be cancelled promptly.
- **Large runs:** Heston 100k x 500 takes about 30 s with no progress bar and a cancel that only abandons the browser side (D3). The first 3D toggle takes about 1.5 s (Plotly builds the scene).
- **Performance numbers** above were measured on the Vite dev server in Edge on one machine; the production build was checked for size only. The first chart can exceed 2 s if Run is pressed before Plotly has prefetched.
- **Platform:** Windows 10/11 with PowerShell 5.1, Python 3.12 and Node LTS. The e2e tests need Microsoft Edge. Not verified on macOS or Linux.
- **No git history yet:** the project is not a git repository; `git init` needs a name and email, and D5 should be cleaned first.
