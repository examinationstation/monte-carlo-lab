# PLAN (source of truth across compactions)

Goal: `docs/GOAL.md`. Spec: the master prompt (sections §4 to §10 are referenced below). Per-wave task JSON: `docs/plans/waveN.json`, checked with `scripts/check_overlap.py`.

## Status

| Wave | Status | Gate |
|---|---|---|
| 0 Orient | **DONE** 2026-11-24 | env + frontend scaffold build; contracts rev 2; verifier PASS (`docs/verify/wave0.md`); 22 contract tests green |
| 1 Riskiest first | **DONE** 2026-11-24. Thin e2e in the browser; verifier report in `docs/verify/wave1.md`; fix rounds 1+2 closed. Backend 117, frontend 27, e2e 3/3 | SPY → data → GBM → API → fan chart in browser (thin e2e) |
| 2 Engines | **DONE** 2026-11-24. 13 engines; verifier PASS (`docs/verify/wave2.md`) + fix round closed. Backend 330, frontend 57, e2e 10/10 in Edge |
| 2 (log) |  Contract rev 3 written (FitResult, capability flags, SimResult extras); 2a dispatched (fw-engines, fw-data, fw-api); plan in `docs/plans/wave2.json` | §4 engines 2–10 + known-answer tests |
| 3 Prediction | **DONE** 2026-11-24. 12 models (deep ones unavailable, no torch); verifier PASS with no leakage (`docs/verify/wave3.md`); fix round closed. Backend 490, frontend 57, e2e 10/10 |
| 3 (log) |  Contract rev 4 (sample-based ForecastOut, Model.fit(frame, ppy), OriginRecord, FORECAST_GRID); briefs `docs/plans/model_brief.md` + `wave3.json`; 3b dispatched: metrics, framework + baselines, classical (ARIMA/ETS), vol (garch_vol/bayes_drift/hybrid_mc). Deep models unavailable (no torch, DECISIONS #12) | §5 models, holdout calibration metrics |
| 4 Backtesting | **DONE** 2026-11-24 (verifier conditional PASS → fix round closed; see wave log). Earlier status: Contract rev 5 written (types: LABEL_SPAN, Strategy protocol, BacktestOut extended, Fold, TrialMatrix, ModeResult; align: nan_open_count; schemas: typed MODE_PARAMS validated into mode_params, FoldResult.train_ranges/test_groups/params, StressWindow, Candles, equity_bands, n_trials_logged). Brief `docs/plans/backtest_brief.md`, plan `wave4.json` (overlap OK). 4a dispatched: metrics, engine(+parity), strategies(+conformance), splits, resample. 4b next: modes+optimise, api | §6 modes + metrics; DSR/PBO reference values |
| 5 UI | **DONE** 2026-11-24 (verifier conditional PASS → fix round closed; vitest 319, Playwright 36/36, backend fast 750 + full 761). Earlier: Schemas: ForecastRequest.engines (MC engines scored as 'mc:<engine>' for Engine Compare calibration), ConsoleInfo/WaveStatus/VerifyReport (GET /console). Brief `docs/plans/ui_brief.md`, plan `wave5.json` (overlap OK; tests live in frontend/tests/<area>/). 5a dispatched: w5-backend, w5-shell. Then 5b (6 view builders), 5c e2e | all §7 views; Playwright + screenshot review |
| 8 UI redesign | **DONE** 2026-11-25. Nebula design system, Home view, icons, fonts, light/dark, 3D in 7 views; verifier PASS with notes (`docs/verify/wave8.md`); vitest 479, Playwright 94 | user request: full UI remake |
| 9 Hyperreal UI | **DONE** 2026-11-25. Hyperreal glass, animated 2D-canvas backdrop (aurora, stars, contours, hue per nav group), hero art, scroll reveal + section rail + progress bar, tilt/magnetic/ripple/sheen, lit 3D, Home auto-orbit, concise copy with Advanced disclosures; verifier PASS with notes (`docs/verify/wave9.md`) | user request: glass, imagery, scroll transitions, interactive, concise |
| 11 Minimal UI | **DONE** 2026-12-02. Midnight Indigo palette, minimal hyperreal glass, calmer motion, about half the words on every view (word budget e2e), Console reports collapsed, count tiles kept; verifier PASS with notes (`docs/verify/wave11.md`); vitest 668 | user request: minimal, concise, more appealing colours, keep hyperrealism |
| 12 Welcome UI | **DONE** 2026-12-07. Reviewers first (`docs/review/wave12-*.md`), then six parallel builders: #/intro Welcome view with an interactive seeded fan illustration, first visit gate, View Transitions with reduced motion fallback, exit animations, scroll restore, idle prefetch, .lift/.press/.stagger, lighter headers, friendlier error and empty states; verifier PASS with notes (`docs/verify/wave12.md`), fix round done; vitest 696 | user request: intro page, simpler, smooth transitions, hyper interactive |
| 13 Design system | **DONE** 2026-12-08 on branch `wave13-design-system` (not pushed). Research and design system (`docs/design-research.md`, `docs/design-system.md`), neutral tokens with one slate accent, IBM Plex, format lib, kit, interactive simulator (sliders, Fan/Paths, crosshair, histogram), 3D removed; design, a11y and code editors with two re-review rounds; vitest 803, e2e 168 pass, regression hashes identical (`docs/verify/wave13.md`) | user request: professional, minimal, realistic, UI only |
| 14 Appeal revamp | **DONE** 2026-12-08 on branch `wave14-appeal-revamp` (not pushed). Blind appeal review against 6 competitors (4 personas, 8 categories), palettes, presets, verdict, motion kit, chart interactions (hover percentile, histogram to paths, zoom, compare, share, export, shortcuts), then the Observatory restyle and research dashboard opener from the user's reference; editors (design, a11y, code); blind re-review: new 8.06 vs old 7.03, better in all 8 categories; vitest 1218, e2e 228 + fixes, regression hashes identical (`docs/verify/wave14.md`, `docs/appeal-review.md`) | user request: appeal review, inviting colours, simpler, motion, polish, interactive, dashboard opener |
| Audit 1 | **DONE** 2026-11-29. Six read-only auditors (all folders), 69 findings (2 critical, 31 moderate/minor fixed, 4 documented, 2 for the user); six fixers with regression tests; verifier PASS with notes; report `docs/audit/REPORT.md` | user request: full bug audit and fix |
| 10 Atrium UI | **DONE** 2026-11-26. No sidebar: floating top bar with mega menu dropdowns and a top sheet on phones; group eyebrows, label-tab sections, Jump to; browser-only Gallery (IndexedDB) auto-collecting every chart and prediction table with lightbox, pin, PNG/CSV, delete; warm hyperreal Atrium look; full words everywhere (`src/lib/words.ts`, no underscores or dashes, e2e words scan); orbit drag snap-back fixed; verifier PASS with notes (`docs/verify/wave10.md`); vitest 624 | user request: no sidebar, dropdowns, section labels, gallery, hyperreal welcoming, full words, no plain boxes |
| 7 Deep models | **DONE** 2026-11-25. LSTM, GRU, TFT-lite (torch CPU) available; verifier PASS with notes (`docs/verify/wave7.md`); fast tier 979 | optional §5 deep models |
| 6 Harden | **DONE** 2026-11-24. Final verifier SIGN-OFF WITH KNOWN LIMITS (`docs/verify/final.md`), fix round closed: fhs BTC boundary projection, Plotly teardown guard (3D e2e 10/10), estimator errs high (1.15–3.5×), readable 422s, simulate bg at > 10 s, History SAMPLE badge, flaky compare/optimiser tests fixed. Gates: backend fast 953 (after fixes) + full 969 (before), vitest 339 (×2), Playwright 50, bundle entry 144.5 kB gz. Earlier: Plan `wave6.json` (overlap OK); §10 seed extracted to `docs/plans/troubleshooting_seed.md`. 6a dispatched: w6-bundle (lazy plotly + check:bundle), w6-frontend-errors (backend-down text, health dot, bg simulate + cancel), w6-backend (simulate cancel + estimate, unknown symbol → 404 unless sources unavailable), w6-docs (README, TROUBLESHOOTING, MODELS, DECISIONS 14–16), w6-polish (regime dedupe, flaky optimiser test). 6b: w6-edge (§9.3). Then fresh-clone test + final verifier + git (needs the user's name/email) | perf, error states, TROUBLESHOOTING, fresh clone, verifier sign-off |

## Frozen contracts (Wave 0, orchestrator-owned)

- `backend/core/types.py`: internal dataclasses (`PriceData`, `EngineResult`, `ForecastOut`, `BacktestOut`, `CostModel`) and protocols (`Engine`, `Model`, `StrategyFn`).
- `backend/core/align.py`: `next_bar()`, the single signal-timing helper.
- `backend/api/schemas.py`: Pydantic API models and size limits.
- `backend/pytest.ini`, `CLAUDE.md`.

### API endpoints (implemented in Wave 1+)

| Method | Path | Body → Response |
|---|---|---|
| POST | `/simulate` | `SimRequest` → `SimResult` (sync). `?background=true` → `JobAccepted` |
| POST | `/forecast` | `ForecastRequest` → `Forecast` (same background option) |
| POST | `/backtest` | `BacktestRequest` → `BacktestResult` |
| POST | `/optimise` | `OptimiseRequest` → `OptimiseResult` |
| GET | `/symbols?q=` | → `list[SymbolHit]` |
| GET | `/runs`, `/runs/{id}` | → `list[RunSummary]` / stored result JSON |
| GET | `/data?symbol=…` | → `DataInfo` + close series (for charts) |
| GET | `/health` | → versions, python path (`make doctor` equivalent) |
| WS | `/progress/{run_id}` | streams `Progress` |

Run store: DuckDB file `backend/.cache/runs.duckdb`. Price cache: Parquet `backend/.cache/prices/{source}/{symbol}_{interval}_{start}_{end}.parquet`.

## Ownership (law)

| Area | Owner task(s) |
|---|---|
| `backend/data/**`, `tests/test_data*.py` | data-builder |
| `backend/engines/**`, `tests/test_engine*.py` | quant-builder (engines); split per file in Wave 2 |
| `backend/models/**`, `tests/test_model*.py` | quant-builder (models) |
| `backend/backtest/**`, `tests/test_backtest*.py` | quant-builder (backtest) |
| `backend/metrics/**`, `tests/test_metrics*.py` | metrics-builder |
| `backend/api/**` except `schemas.py`, `tests/test_api*.py` | api-builder |
| `frontend/src/charts/**` | ui-builder A |
| `frontend/src/views/**`, `src/state/**`, `src/App.tsx` | ui-builder B |
| `frontend/src/api/client.ts` | ui-builder B; `types.ts` is generated only |
| `frontend/package.json`, `backend/requirements*.txt` | dedicated dependency task only |
| `docs/*` except PLAN/GOAL/CLARIFICATIONS | doc-writer |
| `docs/PLAN.md`, `GOAL.md`, `core/*`, `schemas.py`, `CLAUDE.md` | orchestrator |

## Wave log

- **W0** (2026-11-24): toolchain installed (Python 3.12.10, Node 26.13.1, Git 2.56.1). Vault clarifications in `docs/CLARIFICATIONS.md`. Builders dispatched: backend venv/deps (Haiku), frontend scaffold (Sonnet). Contracts written by the orchestrator.
  - Fixed during the wave: TS 7 broke openapi-typescript, so `typescript ~5.9.3` is pinned (DECISIONS #9).
  - The verifier found 15 contract issues. Fixed 14 in schemas rev 2 (symbol regex, inf/nan, dates, validators, units documented, `request` echoed in results, run status/hash/diff, Progress seq), `core/types.py` (multi-asset engine, progress callback, `param_keys`, `FORECAST_QUANTILES`) and `core/align.py` (`strategy_gross_returns`, the single open-to-open convention). Deferred: typed per-engine param unions (DECISIONS #10).
  - Regression tests: `backend/tests/test_contracts.py` (22 pass).
- **W1a w1-gbm: PASS** (orchestrator re-ran). BS error: pseudo 0.006%, antithetic 0.13%, QMC 0.08%. 10k×252 takes 0.20 s. Wave 6 perf items: `rng.normals` keeps the full float64 Z (about 600 MB peak at 50M cells), so chunk it; `summarise` takes 3 s at 100k×500, so use `np.partition` or subsample the quantiles.
- **W1a w1-fan: PASS (unit)** (orchestrator re-ran 9/9 and the build). NOT yet seen in a real browser. Rendering, hover and fps are to be measured at the thin e2e. The view must pass stable `paths`/`futureDates` refs (memo) or the animation replays.
- **W1a w1-data: PASS** after 1 fix round. Crypto `auto` order is now yfinance→ccxt, because kraken serves only ~720 daily bars. BTC 2015–2025 load time dropped from 4.06 s to 0.83 s. 39 tests (37 offline, 2 network). Integration check data→GBM→summary: SPY ann vol 17.8%, BTC 67.8%. Twelvedata is untested live (no key).
- **W1b dispatched:** w1-api, w1-view.
- **W1b w1-view: PASS (unit)** (19/19 and the build, re-run). Integration TODO: regenerate types.ts from the live server and replace the hand-declared `SymbolHit` in client.ts with the generated one. Wave 6: the bundle is 5 MB (plotly), so lazy-load the charts.
- **W1b w1-api: PASS (tests, 105 backend green); FAIL (perf).** Thin e2e WORKS in the browser: SPY → yfinance → GBM → /simulate → scattergl fan (76,199 pts, 9 traces, real stats). But TTFB is 1.3–3.7 s against the < 2 s target. Profile: the DuckDB store opens, writes and closes 4× per request (0.56–0.67 s, jittery), and the NYSE calendar is rebuilt each call (0.3 s). Fix round 1 sent: persistent connection + result JSON files, and an lru_cache'd calendar.
- **w1-fan fix round 1:** bands invisible under the path cloud. Sent: fainter cloud behind the bands, legend toggles.
- **Integration done by the orchestrator:** `.claude/launch.json` (backend :8000, frontend :5173); types.ts regenerated from the live API; client.ts `SymbolHit` now uses the generated type.
- **Fix round 1 results (orchestrator-measured in the real browser):**
  - w1-api perf: **PASS**. Response 1018 ms cold, then 253–267 ms. First chart 1289 ms cold, then 431–460 ms, against the < 2 s target (it was 2.1–2.7 s). Backend 106/106.
  - w1-fan visual: **PASS**. The bands are readable, the faint cloud sits behind them, hover shows p05–p95, light theme recolours live, layer chips work, and history joins the fan at t0. At 375 px there's no horizontal scroll.
  - **Wave 5 polish backlog:** (1) at 375 px the PNG/CSV buttons overlap the layer chips; (2) old dev runs in `.cache/runs.duckdb` from before the file store return a "not done" stub (dev data only); (3) prewarm the NYSE calendar at startup (cold call 1.0 s).
- **Remaining W1:** w1-dev (`scripts/dev.ps1` + a Playwright e2e using the installed **Edge** via `channel: 'msedge'`, which avoids a browser download), then a fresh verifier.
- **w1-dev: PASS** (orchestrator re-ran e2e 3/3 in Edge, ports freed afterwards).
- **Wave 1 verifier** (`docs/verify/wave1.md`): goal met; math independently confirmed. Fix round 2 dispatched, routed to file owners:
  - data: D1 (open/high/low <= 0 not cleaned), D3 (partial-bar cache staleness), D4 (`BTC/USD` and `BTC-USD` share a cache file), D5a (exhausted retries → `SourceUnavailable`, not `DataError`)
  - api: D5b (404 vs 502/503 vs 422 mapping), D8 (stale queued/running sweep at startup, `_STATE` eviction)
  - gbm: D7 (warn when sigma > 0.1 daily)
  - dev: D6 (`-Stop` must verify the process identity; dead-PID handling)
  - view: D9 (Ctrl+Enter while running; horizon max 2520)
  - D2 is fixed by the orchestrator in `core/types.py` (yfinance `Close` is split-adjusted).
- **Wave 2 must start with a framework task 2a (orchestrator-owned contract revision):**
  - multi-asset summary + `SimResult` fields for portfolio/variance/regime extras;
  - `Engine.fit` returning state (a `FitResult` with params + state + history extras) rather than params only;
  - registry factories taking options;
  - a multi-stream rng (`child_seeds`, integer draws) + capability flags for antithetic/qmc;
  - validate override keys before `fit`; map engine numerical errors to 422;
  - percent-scaling shim for `arch`;
  - copula multi-symbol loader with calendar alignment;
  - an independent analytic anchor per engine test.
  Engines go in 2b, after 2a.
- **Fix round 2 closed** (all re-run by the orchestrator): data D1/D3/D4/D5a; api D5b (InvalidRequest→422, UpstreamError/SourceUnavailable→503, DataError→404, numeric engine errors→422) and D8 (startup sweep, state eviction); gbm D7 plus independent analytic VaR/P(up) anchors; view D9 (no double-run, limits, response narrowing); dev D6 (`-Stop` verifies identity; the ping scenario is safe). e2e perf assert is soft unless `E2E_STRICT_PERF=1`.
- Known: `dev.ps1 -Detach | <pipe>` hangs (children inherit stdout). Don't pipe it.
- **W2a PASS** (orchestrator re-ran; backend 171 green). rng.Streams (named, chunk-invariant 512-path blocks), registry with 13 pre-declared specs, GBM on rev 3 (peak 233 MB at 20k×2520), summarise 100k×500 in 0.86 s (20k-subsample fan, with a note), `load_many` + `align_returns`, service generalised, plus `/engines`. Orchestrator integration fix: `summarise()` notes are now merged into warnings.
- **W2b dispatched** (8 parallel Sonnet builders; shared brief `docs/plans/engine_brief.md`): merton, heston, garch(+_arch), bootstrap, fhs, hmm, copula, levy. Open question to resolve when the reports arrive: should conformance's params-only check be relaxed for history-based engines (bootstrap, fhs)?
- **2026-11-24, PAUSED (usage limit). Resume here:**
  - Contract rev 3.1 is in: `Engine.needs_state` (bootstrap/fhs), conformance check 8 accepts a "requires" ValueError for them, and `core.types.ppy_of(returns)` exists.
  - TODO: the `_fit()` call sites in `api/services/simulate.py` must pass `ppy` (the `_fit` signature now accepts it). Add `needs_state = True` to bootstrap.py and fhs.py. Tell engine builders to use `ppy_of()` for `_ann` diagnostics.
  - bootstrap: delivered (11 tests; ACF lag1–5 within 0.018), NOT yet re-run by the orchestrator.
  - merton: delivered (22 tests + conformance; call price within 0.11% of the series price), NOT yet re-run by the orchestrator.
  - fhs: delivered (12 tests; step-1 variance matches arch to 1e-5). Conformance failed only at check 8 before rev 3.1; it needs `needs_state = True`. NOT yet re-run.
  - heston (last status: "conformance passes"), garch, hmm, copula, levy: builders were stopped at the limit; files may be partial. Re-run `pytest tests/test_engine_<name>.py` and conformance per engine, and re-dispatch any that are incomplete with the same brief (`docs/plans/engine_brief.md` + the per-engine spec in this session's history).
  - Then 2c UI (engine list from `/engines`, params UI), then a fresh verifier on Wave 2.
- **RESUMED 2026-11-24:**
  - rev 3.1 wired: `_fit(ppy)`, `needs_state` on bootstrap/fhs. Service now de-duplicates warnings.
  - Conformance: all 13 engines pass (16 tests). Engine known-answer suites green: bootstrap, merton, fhs, heston, hmm, levy (90 tests).
  - Real-data sweep through the service (SPY and BTC, 10k×252): all 9 single-asset non-GARCH engines run in < 4 s with plausible, mutually consistent fans.
  - Defects:
    - FHS drift used arch's t-location (20.5%/yr vs sample 14.2%), so a fix was sent.
    - EGARCH h=5 variance is 40% off arch, plus a GARCH normal-innovation variance miss, so the garch builder was resumed.
  - copula: PASS (16 tests; t-family simulate is 3.5 s / 10k×252×3 assets, bounded by stdtr, and the target is scaled per asset).
  - types.ts regenerated (`/engines`, rev 3 fields).
  - Engines all PASS after fixes. GARCH: an EGARCH view-aliasing bug (`ZT[t]` overwritten), and the drift is now the sample drift. FHS: same drift fix. New CLAUDE.md rule "Drift comparability": every engine is within 2% of the sample drift. Backend 312 green.
  - Seam bug fixed by the orchestrator: the service ignored `copula_family`, so student_t ran as gaussian. It's now passed as an engine option, and the test fake now mirrors the real signature.
  - 2c delivered: views 34 tests, charts 51 total. Browser check: the 13-engine picker works, QMC is disabled for Heston with a tooltip, the Heston VolFan, HMM RegimeChart and copula AssetFans + CorrelationHeatmap (0.92 → 0.90) render, and copula runs in 5.3 s for 3×10k.
  - Chart fix round 1 sent: Plotly "Share chart" cloud button removed (privacy), VolFan x-axis aligned to the PathFan range, heatmap text contrast.
  - Chart fix round 1 verified in the browser: VolFan x-range == PathFan x-range (2024-11-25..2027-11-24); `displaylogo`/`showSendToCloud` are false on every chart and no Share button is present; heatmap text is per-cell contrast. Orchestrator wiring: the view passes `fanXRange` to VolFan (+ the test mock). Frontend 57 green.
  - **Wave 2 verifier: goal met, no blockers, no tautological anchors** (`docs/verify/wave2.md`). Independent re-implementations: Heston z = −0.02, Merton z = 0.77, HMM frequencies within 0.0009, block ACF within 0.006, copula Spearman within 0.016. 13/13 engines over HTTP. UI clean in Edge.
  - Verifier fix round dispatched in parallel:
    - api: D1 mixed-calendar dates, D8 pre-validation before store.create, D10 descriptions and diagnostics duplicates
    - garch: D2 nu < 4 warning, D4 param rounding
    - hmm: D5 SE-based recovery test, n_states param
    - merton and levy: D7 mu = sample drift exactly, D6 tolerance justification
    - e2e: D9 engines.spec.ts
  - Fix round progress:
    - garch: D2 done; D4 done by pinning BLAS threads with threadpoolctl (rounding alone did NOT fix it, so it was sent back). Cross-thread subprocess test added.
    - fhs: D4 same fix.
    - merton: D7 done.
    - levy: D7 done, with D6 SE-justified tolerances (NIG beta and VG MoM theta are only about 2 SE; documented).
  - **Model limit to document in MODELS.md (Wave 6):** VG and NIG fit symmetric tails and under-fit skew (SPY sample skew −0.58 vs ≈0 fitted). Kurtosis is under-fit too (VG 3.9, NIG 8.0 vs sample 14.5). Fat tails, but no crash asymmetry.
  - **Verifier fix round CLOSED** (orchestrator re-ran everything):
    - api: D1 (a mixed copula uses NYSE sessions; live check skips Thanksgiving 2026-11-26), D8, D10.
    - hmm: D5 SE-based tests; labels are honest (BTC is "high-vol"/"low-vol" because both means are > 0); `ppy_of` annualisation.
    - levy: a stable `_gap` form plus single-threaded fit. The order-dependent failure couldn't be reproduced; likely it ran concurrently with the builder's in-progress edit.
    - e2e: `engines.spec.ts`, 7 tests including privacy and overrides.
  - (done) Wave 3 began Start with a contract revision for the verifier's 11 risks in `docs/verify/wave2.md` §10:
    - a fine quantile grid or samples for CRPS/PIT
    - `train_end` / rolling-origin fit
    - `ppy` passed explicitly, not via `attrs`
    - persisted per-origin forecasts for DM/conformal
    - a model registry separate from engines
  - **W3b progress:**
    - metrics: PASS, 20 tests (CRPS = brute force to 1e-12, DM HAC = statsmodels to 1e-8).
    - vol: PASS, 19 tests. Calibration cov90/PIT: BayesDrift 0.864/0.489, HybridMC 0.900/0.506, GarchVol 0.895/0.506. **Watch BayesDrift cov90 0.864 (−1.6 SE).** `min_obs` counts frame ROWS (GarchVol 501, and a hybrid takes the engine's min_obs + 1).
    - classical: PASS, 16 tests. ARIMA cov90 0.920 / PIT 0.521. On SPY, ARIMA picks (0,0,0) (white noise, no edge) and ETS picks ANN.
    - framework: PASS, 43 tests. Baselines are calibrated (RW 0.896–0.904 cov90). Conformal takes over-confident coverage from 0.59 to 0.90 with no lookahead. `conformalize` needs `index=frame.index`.
    - **3b: 424 backend tests green; 8 models available.**
  - **3c dispatched:** ml (QuantileReg, LightGBM, QRF, with a leak-detection test), ensemble (CRPS weights + stacking), api (`/forecast`, `/models`, per-origin persistence, `/runs/{id}/origins`). The api builder reports a 2-line integration change for main.py and routes/simulate.py, which the orchestrator applies.
  - api: PASS, 16 tests. Orchestrator integration: removed the /forecast stub from routes/simulate.py, included the forecast router in main.py, and dropped the obsolete 501 test. Real SPY (holdout 250, step 20, h = 20, 12 origins): CRPS RW 0.02435 < garch_vol 0.02458 < arima 0.02499 < drift 0.02513. **No model beats the random walk; no DM test significant.** That's the honest, expected result.
  - ensemble: PASS, 12 tests + conformance. exp(−CRPS/τ) weights, stacking (exact mixture CRPS), lazy per-horizon weights, `notes["weights"]`. **Cost: about 12 s per origin**, so 60 origins ≈ 12 min. The Wave 5 UI must warn or offer `method="equal"`. ARIMA's order is fixed during calibration (chosen on data up to the origin).
  - ml: PASS, 17 tests + conformance.
    - GARCH-DGP cov90 / PIT / Spearman(width, true σ): QR 0.895/0.506/0.60, LGBM 0.875/0.509/0.78, RF 0.920/0.507/0.74.
    - Null GBM: no edge (DM p 0.06–0.65).
    - Leak test detects removing the purge (CRPS ratio 0.44–0.91).
    - Real SPY (30 origins, h = 20): QR 0.02135, RF 0.02087, LGBM 0.02301 vs RW 0.02433 CRPS. **Not significant** (DM p 0.64–0.84). LGBM undercovers (0.79), a case for conformal.
    - Training happens in predict (lazy per horizon), so `fit_seconds` ≈ 0.
    - LGBM defaults were made more conservative for calibration.
    - The builder wrongly claimed pytest-timeout was missing; it's installed (300 s), and the GARCH calibration test takes 4–5 min. Check its durations.
  - **Wave 3 verifier** (`docs/verify/wave3.md`): **no lookahead or leakage** (12 models bit-identical after poisoning every post-origin price), metrics exact vs independent implementations, deterministic across threads and processes, real holdouts show no model significantly beats RW.
    - Fix round dispatched:
      - metrics: **D1 DM bandwidth was in days, not origins** (SPY garch_vol p 0.253 vs 0.031 correct; Bonferroni 0.31, still not significant); D3 RW direction; `per_origin_losses`.
      - framework: D4 origin anchor, `registry.names()`, final_forecast options, DEFAULT_N_SAMPLES.
      - api: D1 step, D2 `conformal_n_applied/n_records` (schema field added by the orchestrator), D5 persist exact per-origin losses + pagination, D6 `/forecast/estimate` + sync guard at > 30 s.
      - ml: D7 LightGBM self-calibration (cov90 0.835 → ?), §9.2 literal one-bar peek test.
    - **Wave 4 risks** (11, file:line in `wave3.md`): forecast targets are close-to-close vs open-to-open P&L, purge needs label spans, CPCV fold representation, PBO needs the trial×time matrix, `mode_params` untyped, ppy via attrs, `fillna(0)` hides NaN opens, strategy causality not enforced, compute budget/cancel, **the parity test cited in align.py doesn't exist**, and the DM bandwidth lesson.
  - **Fix round CLOSED** (orchestrator re-ran: backend 490 in 13.7 min, frontend 57, e2e 10/10):
    - metrics: D1 DM uses origin overlap ceil(h/step); D3; `per_origin_losses`.
    - framework: D4 origins anchored at N−1−h; `registry.names()`; DEFAULT_N_SAMPLES.
    - api: D2 conformal counts; D5 exact per-origin losses (DM reproducible) + pagination + GZip (main.py, orchestrator); D6 `/forecast/estimate` + sync guard at > 30 s.
    - ml: D7 LightGBM self-calibration (GARCH cov90 0.850 → 0.900; SPY 0.69 → 0.90) and the §9.2 one-bar peek test (ratio 0.904).
    - garch engine: GJR fit projected to the simulate-valid region (205 failing windows → 0). The broken EGARCH retry path was fixed (1 start value instead of 6). Degenerate EGARCH fits raise a clear ValueError.
    - Run-to-run number shifts are explained by D4 changing origin selection.
  - **W4 (2026-11-24):** contract rev 5 → 4a (metrics, engine+parity, strategies+conformance, splits, resample; 196 tests re-run green) → 4b (modes+optimiser, API). Seams fixed by the orchestrator: one TRADE definition (same-sign non-zero run) for resample + metrics; sizing defaults aligned to schemas; `Fold.params`; distinct-config trial log (re-running a config was counted as a new trial, so DSR inflated).
    - Real data (SPY/BTC 2015–2025): buy&hold == open[-1]/open[1] to 1e-14; vectorised == event for all 8 strategies; all 9 modes 0.1–1.4 s (event at stride 1 ≈ 5–7 s).
    - **Verifier** (`docs/verify/wave4.md`): CONDITIONAL PASS. 140 mode-level poison checks clean, metrics/PBO/purge/CPCV exact vs independent code, PBO on noise 0.50, permutation p uniform. Fix round closed: D1 /optimise deflation by logged trials + PSR/MinTRL/PBO + `GET /runs/{id}/trials`; D2 mc_signal min_obs 422 + fit_failures warning; D3 impact used notional 1.0 → `CostModel.notional` (1e5); D4 NaN opens forward-filled in align (gap move kept); D5 sizing validation; D6 trade_shuffle Sharpe dist empty; D7 logged variance needs ≥ 5 + caveat; D8 event mode stride 1; D10 ruin_drawdown param; `sharpe_distribution_kind`; cancelled status.
    - Known, accepted: D9 the headline config counts as a trial in CV modes (it was tried); default embargo 5 rows; cpcv headline = path 0; the mc_signal event estimate factor (×5) is a guess.
  - **W5 (2026-11-24):**
    - 5a: w5-backend (EngineModel `mc:<engine>` in /forecast, GET /console; SPY: mc:garch best CRPS 0.0178 but DM p 0.46) and w5-shell (10-view hash nav, lazy views, full client.ts, useJob, UI kit).
    - 5b: 6 view builders, refs in `docs/plans/ui_api.md`.
    - **`tsc --noEmit -p .` checks NOTHING** (root tsconfig has only references): use `-p tsconfig.app.json`.
    - Orchestrator browser review in Edge found and fixed:
      - category-axis heatmaps collapsed because annotations with numeric-looking labels were read as coordinates (charts/common cellAnnotations now uses indices);
      - empty CPCV violin (n=5 → box + points);
      - 3D cloud dominated by t=0 (start at step 1, per-step peak scaling);
      - results lost on view switch (ViewHost keeps visited views mounted, hidden + inert);
      - forecast bands invisible (zoom to the last 60 bars + forecast);
      - console counted "(log)" rows as waves;
      - faint compare bands;
      - optimiser hid costs.
    - Gate after the fix round: vitest 310, tsc app+node clean, build OK (views are 2–14 kB gz lazy chunks; plotly 1.57 MB gz is still eager → Wave 6).
    - 5c: w5-e2e dispatched (views.spec, backtest.spec, screenshots under e2e/screens with SCREENSHOTS=1). Then a fresh verifier.
    - Known: the Regime view reuses RegimeChart, which duplicates the price panel.
    - Verifier (`docs/verify/wave5.md`): CONDITIONAL PASS. DOM numbers == API JSON for all views, client maths recomputed exactly, zero external requests. Fix round: D1 forecast/optimise cancel ignored + UI "Cancelling…"; D2 optimiser "tried in this run" showed the log size; D3 slider 138 ms + first 3D toggle 626 ms; D5–D8 labels.
    - Fix round closed: forecast cancel (backend) + UI "Cancelling…"; optimiser trial counts; slider 70/138 → 12 ms median; 3D re-toggle 700 → 15 ms (first toggle still ~1.5 s = Plotly WebGL scene build, dev build); console 375 px overflow; "Lower CRPS than RW" wording. The verifier's optimise-cancel report did not reproduce (real grid/random/optuna cancel tested).
- **W6 (2026-11-24):** 6a: lazy plotly (entry 1,567 → 144 kB gz; `npm run check:bundle`), backend-down text + API health dot + bg simulate with cancel, /simulate/estimate + cancel (heston 100k×500 cancelled 0.6–0.8 s), unknown symbol → 404 in auto (SAMPLE only on outage), README/TROUBLESHOOTING/MODELS, regime dedupe, flaky optimiser test fixed. 6b: edge cases 178 backend + 14 e2e, no app bugs.
  - Fresh clone (scratchpad/fresh): setup found a real bug — PS 5.1 + `$ErrorActionPreference='Stop'` turned an `npm warn` into a terminating error; fixed with `Invoke-Native` in dev.ps1. After fix: setup OK, 287 backend smoke + 334 vitest + build + bundle OK, `-Detach` up in 6.6 s, real SPY simulate through the proxy, `-Stop` frees ports.
  - Gates: backend full 969 passed (19 min); vitest 334; Playwright 50 (+1 skipped screenshots).
  - **Final verifier** (`docs/verify/final.md`): SIGN-OFF WITH KNOWN LIMITS, all 8 GOAL items met. Fix round dispatched: D1 fhs BTC 10y 422 non-stationary; D2 Plotly null 'gl' on 3D teardown (flaky e2e); D3 simulate estimate ~2× optimistic + UI bg threshold 20 → 10 s; D4 422 list repr; D6 History SAMPLE badge. D5 (name/user path in internal docs + .claude/launch.json) → ask the user before git/push.
  - Git: repo initialised 2026-11-24 on branch main (local identity: GitHub noreply); personal names/paths scrubbed from docs first; .claude/launch.json and screenshots are gitignored. Remote: private GitHub repo `omega-monte-carlo-lab`, pushed 2026-11-24 by the user.
- **W7 (2026-11-25): deep models DONE.** torch 2.15.0+cpu installed in the venv (user asked). Plan `wave7.json`, brief `deep_brief.md`; one builder (w7-t1) built `models/deep.py`: LSTM, GRU, TFT-lite as direct multi-horizon quantile nets (pinball loss, ml.py sampling helpers), 61 tests incl. slow calibration. Orchestrator: fast tier 979 passed; real SPY/BTC via `/forecast?background=true` (12 origins, h=20): all three run, CRPS within ±3% of the random walk, DM p 0.69–0.96 (no significant win). Verifier (`docs/verify/wave7.md`): PASS with notes, own poison test bit-identical, no-torch path → 501; 83 passed (slow incl.). Notes fixed (vacuous assert, docstring wording).
- **W8 (2026-11-25): UI redesign DONE ("Nebula").** User asked for a complete, high-quality, customer-friendly remake with icons, fonts and 3D, backend untouched. Brief `ui_redesign_brief.md`, kit `ui_kit.md`, plan `wave8.json` (overlap OK). 8a shell (tokens light/dark, self-hosted Inter/Space Grotesk/JetBrains Mono, lucide icons, grouped sidebar, ticker chips, Ctrl+K palette, Home view with real 3D terrain); 8b five parallel view builders (3D: Path Fan terrain, Distribution density surface, Compare and Regime scatters, Forecast quantile fan, Backtest equity terrain, Optimiser camera presets); 8c e2e + layout spec. Two orchestrator fix rounds after screenshot review (gl3d teardown crash, WebGL contexts held by hidden views, overflow, tooltips, plain-English model cards). Gates: tsc clean, vitest 479, Playwright 94 + 1 skipped, bundle entry 174 kB. Verifier PASS with notes (`docs/verify/wave8.md`).
- **W9 (2026-11-25): Hyperreal UI rework DONE.** Brief `ui_wave9_brief.md`, plan `wave9.json` (overlap OK), kit additions in `ui_kit.md`. 9a shell (glass, Backdrop canvas, HeroArt, motion kit: Reveal, Tilt, Magnetic, Ripple, Section/SectionRail, Advanced, ScrollProgress; surfaceLighting; Home orbit); 9b three parallel view builders (Advanced disclosures, Sections, lit 3D). Five fix rounds: hero contrast, faint art, rail overlap and broken fullscreen (both from `animation-fill-mode: both` leaving a filter on the view wrapper; fixed with backwards fill + portals), garish mobile aurora, real-pixel contrast (now >= 4.72:1). Backend untouched.
  - **NEXT: optional.** Nothing required. Known limits in `docs/verify/wave9.md`.
  - (done) Wave 6 plan: Also: first 3D toggle ~1.5 s; one optimiser vitest was flaky once under the full run (passed alone); Read `docs/verify/wave5.md` Wave 6 risks: lazy-load plotly (5.1 MB main chunk), slider/3D perf, 502 error text, cancel for /simulate, unknown symbol silently falls back to SAMPLE with source=auto, TROUBLESHOOTING.md + MODELS.md, fresh clone, final verifier, git init (needs name/email).
  - (done) Wave 4 began with the contract revision for the 11 risks in `docs/verify/wave3.md` (Wave 4 risks), especially:
    - the parity test `tests/test_backtest_parity.py`, which doesn't exist yet;
    - strategy causality (strategies called on `frame.iloc[:t+1]` or a poison test);
    - label spans for purge/embargo;
    - fold and CPCV representation;
    - the trial×time matrix for PBO and DSR;
    - ppy passed explicitly;
    - NaN-open handling.
  - Known gaps for Wave 5/6:
    - With the defaults (holdout 250, step 20) there are only 12 origins, below `min_calib` 20, so conformal rarely engages. The UI should suggest step ≤ 5 or a longer holdout.
    - Forward `ForecastSeries` bands are not conformalised. That needs a `conformal.apply_to_forecast` helper.
    - `/models` reads `registry._SPECS`, so add a public `names()`.
  - Deferred to Wave 6: heston 100k×500 takes 36.7 s sync with no progress (use background mode in the UI for big runs). Known weak anchors: no anchor yet for Heston fit, VG option price, or FHS/EGARCH multi-step variance.
  - **Wave 3 risks** (from the verifier, 11 items; read `docs/verify/wave2.md` before planning Wave 3):
    - forecast quantile grid is too coarse for CRPS
    - no as-of/rolling-origin fit
    - ppy carried in `attrs` is lost on copies
    - per-origin forecast persistence is needed for DM and conformal
  - 2c dispatched: charts (VolFan, RegimeChart, AssetFans, CorrelationHeatmap, DiagnosticsTable, plus the 375 px chip overlap fix) and views (engine picker from `/engines`, capability-aware toggles, copula symbols, params override panel, result layout). Engine framework contract revision (orchestrator), see the bullet list above. Then 2b: engines in parallel, one file each. Write `docs/plans/wave1.json`. Wave 1a, in parallel: data layer | GBM engine + `engines/summary.py` (quantiles, risk stats, KDE, convergence, downsample) | fan chart component on fixture data. Wave 1b: API routes + job store + typegen + `scripts/dev.ps1` + thin e2e (SPY → fan in browser).
