# Wave 2 verification (fresh verifier, read-only)

Date 2026-11-24. All commands run by the verifier. Servers I started (uvicorn, vite) were stopped by PID; ports 8000/5173 are free at the end. Scratch scripts: `<session scratchpad>|mjs` (screenshots `ui_*.png` there).

## Results

| # | Check | Verdict | Evidence |
|---|---|---|---|
| 1a | backend pytest (all, incl. 2 network) | PASS | 312 collected, all dots, no F/E, 125.7 s. Copula perf lines: gaussian 0.96 s, student_t 2.82 s (3x10k x252) |
| 1b | `npm test` | PASS | 4 files, 57/57 (jsdom canvas "Not implemented" noise only) |
| 1c | `npm run build` | PASS | tsc -b + vite OK; single 5,095 kB chunk (known, Wave 6) |
| 1d | `npm run e2e` (Edge) | PASS (coverage gap) | 3/3 in 21.4 s, first-chart 1314 ms. The spec is the Wave 1 GBM one: NO e2e covers any Wave 2 engine or panel (see D9) |
| 2 | Independence audit | PASS (weak spots, see below) | No tautological (d) anchor for a core claim. 0 (d) found; 1 self-referential helper check (D10); 3 loose/tuned tolerances (D5, D6) |
| 3i | Merton and Heston call vs own implementation | PASS | Merton: my own Poisson-weighted BS series 7.2985, my own plain MC 7.2898+-0.0199, engine MC 7.3174+-0.0245 -> z=+0.77. Heston: my own Carr-Madan damped-Fourier (Gatheral CF) 11.5160, engine MC 11.5154+-0.0344 -> -0.005%, z=-0.02 (Feller violated 0.15<0.16, so QE exercised) |
| 3ii | GARCH multi-step var vs arch analytic | PASS (GARCH, GJR); EGARCH PASS vs own recursion | Engine's fitted SPY params fixed into `arch_model.fix()`, arch analytic forecast h=1,2,5,10,20: GARCH E[var] diffs +0.22/+0.14/+0.23/-0.06/-0.09 %; GJR +2.6/+2.4/+1.5/+1.1/+1.3 % (last_var/last_resid convention: engine centres on sample mean, arch-fix on its own mu). EGARCH vs arch SIMULATION forecast: -3.7/-3.7/-4.1/-16.6 % at h=1,2,5,10 (arch's 100k-sim noise + same convention gap). EGARCH vs MY OWN numpy recursion (t(nu) unit-var, 400k paths x2 seeds): h=1 exact (6.2147e-5 both), h=2..20 within +-1.1% (MC noise) |
| 3iii | stationary bootstrap ACF(r^2) | PASS | SPY history lag1-5: .421 .454 .351 .330 .283. IID engine: -.002 -.003 .000 -.002 -.004. Block engine (auto L=58.2), pooled estimator: .418 .448 .336 .311 .265 vs theory hist*(1-1/L)^k = .414 .438 .333 .308 .259 (max diff 0.010). Per-path estimator reads .28 (finite-sample bias; my own Politis-Romano L=20 gives the same .26) |
| 3iv | HMM state freq vs stationary dist of its fitted P | PASS | SPY K=2: eig pi [.2995 .7005], sim freq (2000 paths x 3000, burn 500) [.2991 .7009], max diff 0.0004. K=3: pi [.0370 .4109 .5521] vs [.0367 .4102 .5530], max diff 0.0009 |
| 3v | copula correlation recovery | PASS | Synthetic t(4) data, true R 3x3, n=6000: fitted max err 0.012 (gaussian) / 0.016 (t, df=4.5); sim Pearson vs fitted 0.020/0.005; sim Spearman vs 6/pi asin(R/2) 0.0025/0.016; Kendall-inverse 0.002/0.003. Real SPY/QQQ/BTC 2018-2025 (2010 aligned rows): sim Spearman [.920 .255 .266] vs hist [.916 .257 .269] |
| 4 | Drift comparability + terminal fans | PASS with notes | table below. All fitted mu within 2% of mean+var/2 (max 1.75% Merton/BTC), bootstrap has no mu, HMM exempt |
| 5 | API through HTTP | PASS (3 minor) | All 13 engines 200 on SPY, validate as SimResult. Optional fields exactly right (variance_quantiles: heston/garch/gjr/egarch/fhs; regimes: hmm; assets+portfolio+correlation: copula; none for the rest). 422 (0.00-0.03 s): antithetic on bootstrap/fhs/vg, qmc on heston/hmm, unknown key (gbm, heston; on an UNCACHED AAPL range the 422 came back in 6 ms = before fit and before data load), copula without symbols, copula_symbols on gbm, bad family. copula_family=student_t -> `params.family=student_t` (gaussian -> gaussian). Overrides applied: gbm sigma 0.0112->0.03 (p95/p05 1.80->4.80), heston theta/v0, bootstrap_block block_length=5, garch alpha=.2,beta=.85 -> 422 "non-stationary: persistence 1.0500". /engines lists 13, all available |
| 6 | Reproducibility, chunk invariance | PASS for 5/7; FAIL bit-exactness for 2 (D4) | 7 engines x 3 processes (PYTHONHASHSEED 1/777/5; OMP_NUM_THREADS unset/1/unset; MAX_CHUNK_CELLS default/default/512*60). SHA-256 of paths identical for heston, hmm, merton, bootstrap_block, nig across all three (chunk-invariant). fhs and egarch differ under OMP_NUM_THREADS=1 (hash differs, sum of S_T equal to 3 dp): arch's optimiser lands at slightly different params (egarch omega -0.3079197 vs -0.3079193, nu 5.88967 vs 5.88964) |
| 7 | Edge cases | PASS (1 defect D2) | n_paths=1 / h=1 / (1,252) / (3,1): 0 failures over 13 engines x SPY+BTC. min_obs: every engine 422 at min_obs-1 with "needs >= N daily returns; only N-1 available", 200 at min_obs (gbm 2, merton/bootstrap 250, rest 500). BTC: ppy 365, 15 consecutive calendar dates incl. Sat/Sun; SPY dates skip weekends. BTC garch/gjr: persistence hits 1.000000 -> shrunk to 0.9999 with the "unit-root boundary" + "near unit root" warnings, no crash; fhs warns; egarch no warning (beta .988, nu 2.75). Copula at the cell limit (3 assets, 66,000 x 252 = 49.9M cells): gaussian 9.0 s, student_t 22.0 s, server peak 561 / 575 MB. Single-asset at 100k x 500: heston 36.7 s, egarch 10.6 s, hmm 7.9 s, peak 707 MB |
| 8 | UI in real Edge | PASS | Playwright (msedge), heston SPY+BTC, hmm SPY, copula SPY+QQQ+BTC/USD (student_t), garch 375 px. 0 console errors/warnings/page errors/failed requests in all 5. Panels: heston `panel-volfan`; hmm `panel-regime` (price by regime, transition heatmap, regime share); copula `panel-assets` (4 fans incl. portfolio) + `panel-correlation` (Input/Simulated heatmaps, cell text white/black readable) + Model details table. VolFan x-range == PathFan x-range: SPY 2024-11-25..2027-11-24 both; BTC 2025-07-13..2027-08-03 both. `displaylogo`/`showSendToCloud` false on every plot, no `.modebar` buttons, no plotly.com link, no Share/Chart Studio text (regex hit on hmm was the "Regime share" axis label). No horizontal scroll at 375 px. Screenshots: ui_heston_spy.png, ui_hmm_spy.png, ui_copula_3.png, ui_heston_btc.png, ui_garch_spy_mobile.png |
| 9 | Wave 1 regressions | PASS (D8 residue) | D1 fixed (finalize drops open<=0: "dropped 1 row(s) with non-positive open/high/low"); D2 docstring corrected (types.py:15-24); D4 cache path now `crypto_BTC-USD_` vs `equity_BTC-USD_`; D5 mapped (api/services/simulate.py:31 503 for unavailable; start>=end 422); D7 gbm sigma 0.2 warns "317% annualised"; D9 horizon max 2520, Ctrl+Enter guarded by `canRunRef`; D10 GBM warm 0.3 s. Not re-run: D6 dev.ps1 -Stop. D8 residue: failed/422 requests still create `error` rows in /runs (3 probes -> 3 new error rows at the head of /runs) |
| 10 | Wave 3 risks | see below | |

## Check 2: anchor classification

(a) closed form/semi-analytic written separately, (b) separate library, (c) theoretical moment/identity, (d) tautological.

| File | Anchors | Class | Tolerance |
|---|---|---|---|
| test_engine_gbm | Black-Scholes call (pseudo/antithetic/QMC); E[S_T]; var of log return; fit recovery | a, c | 1% / 3 SE / 3% |
| test_engine_merton | Merton (1976) Poisson-series call (own factorial series); E[S_T]; 1-step var and kurtosis from cumulants; Poisson jump count mean+var | a, c | call 2% AND 4 SE; kurt 5%; lam recovery 40% (loose) |
| test_engine_heston | Heston CF (Albrecher little-trap, quad) call K=100/110; E[v_t] = theta+(v0-theta)e^{-kt}; martingale; xi->0 -> GBM vol | a, c | call 2%/3% relative (SE ~0.4%, not SE-expressed); 3 SE for E[v] |
| test_engine_garch | arch analytic forecast (GARCH, GJR); arch EGARCH simulation forecast; unconditional variance closed form; arch simulator as data generator; leverage corr sign | b, c | 3 SE at h=1; 5% at h=5,20; EGARCH 7% (see note) |
| test_engine_bootstrap | statsmodels ACF; sample moments; geometric-block renewal identity (E[blocks]=1+(H-1)p) | b, c | 3 SE; ACF 0.05 absolute vs 0.3 level (loose, but my pooled check agrees to 0.01) |
| test_engine_fhs | arch fit -> analytic 1-step GJR variance; bootstrap-SE for skew/kurt vs pool; E[S_t] identity | b, c | 3-4 SE |
| test_engine_hmm | own chain generator; numpy eigen stationary dist; 1/(1-p_ii) duration; conditional moments | a, c | means 30% (~0.8 SE, seed chosen by scan: D5); freq 0.02 abs |
| test_engine_copula | scipy t-cdf tail-dependence closed form + quadrature of C(q,q)/q; KS vs data; Pearson/Kendall; buy-and-hold portfolio identity | a, b, c | SE-based (4 SE) |
| test_engine_levy | VG cumulants (Cont-Tankov) hand-written; VG density vs gamma-mixture quad; scipy norminvgauss CDF/pdf/Bessel density; martingale | a, b, c | batch-SE; fit recovery 20-25% fixed seed |
| test_engine_summary | hand-computed VaR/CVaR/drawdown (the Wave 1 tautology at :54 is gone) | c | exact |

Weak spots, none (d) on a core claim: (1) Heston `fit()` has no known-answer test (only `test_fit_on_synthetic_returns`, 35% tolerance on long-run vol, and the fit is a documented "rolling realised-variance AR(1) proxy"); (2) FHS multi-step variance and EGARCH multi-step have no analytic anchor (EGARCH uses an arch simulation at 7%); (3) VG has no option-price anchor, only moments/density; (4) `test_pool_is_exactly_standardised` and `test_truncation_mass_negligible` (test_engine_merton.py:135-136, uses the engine's own `truncation_mass` and `LAM_HI`) are self-consistency checks, not anchors.

## Check 4: fitted drift and terminal ratios at h=252 (n=20,000, seed 7, 2015-01-01..2025-12-31, via `run_simulation`)

SPY: sample mean+var/2 = 5.640e-4/day (14.2%/yr), ann vol 17.8%. BTC: 2.030e-3/day (74.1%/yr), ann vol 67.8% (ppy 365).

| engine | SPY mu rel | SPY p05 / p50 / p95 | BTC mu rel | BTC p05 / p50 / p95 |
|---|---|---|---|---|
| gbm | 0.00% | .845 / 1.136 / 1.529 | 0.00% | .561 / 1.430 / 3.651 |
| merton | -0.84% | .855 / 1.135 / 1.499 | -1.75% | .589 / 1.428 / 3.454 |
| heston | 0.00% | .900 / 1.147 / 1.423 | 0.00% | .599 / 1.510 / 3.242 |
| garch | 0.00% | .835 / 1.138 / 1.503 | 0.00% | .530 / 1.486 / 3.109 |
| gjr_garch | 0.00% | .873 / 1.166 / 1.398 | 0.00% | .555 / 1.478 / 3.034 |
| egarch | 0.00% | .856 / 1.169 / 1.395 | 0.00% | **.297** / 1.370 / 3.146 |
| bootstrap_iid | n/a | .842 / 1.135 / 1.520 | n/a | .557 / 1.414 / 3.554 |
| bootstrap_block | n/a | .898 / 1.147 / 1.390 | n/a | .524 / 1.399 / 4.030 |
| fhs | 0.00% | .807 / 1.180 / 1.413 | 0.00% | .464 / 1.474 / 3.218 |
| hmm | n/a (log-drift) | .814 / 1.165 / 1.528 | n/a | .572 / 1.436 / 3.615 |
| vg | -0.34% | .849 / 1.135 / 1.512 | -0.60% | .567 / 1.427 / 3.558 |
| nig | -0.55% | .848 / 1.138 / 1.508 | +1.42% | .547 / 1.432 / 3.695 |

Outlier explanations:
- SPY GARCH-family/FHS/Heston p95 1.40-1.42 vs GBM 1.53, p50 1.165-1.180 vs 1.136: model feature. Last-60d SPY vol is 13.0% vs 17.8% full sample; conditional-vol engines start low and mean-revert, so the fan is narrower early and median growth mu-E[s2]/2 is higher. Not a bug.
- SPY bootstrap_block p05 .898 / p95 1.39 (narrower than IID 1.52): model feature, serial correlation. History VR(60)=0.611 (2020 crash-then-rebound), IID engine 0.999, block engine 0.674; std of 252d log return .135 block vs .177 IID. Reproduces the sample's mean reversion (an artefact of one episode, worth a UI note). BTC is the mirror: hist VR(60)=1.216, block 1.171, p95 4.03.
- BTC EGARCH p05 .297 (others .46-.60) and mean_terminal 1.547 vs exp(mu*252)=1.668 (-7%): model feature + undocumented-at-runtime. Fit has nu=2.75 (<3, infinite kurtosis) and beta=.988, alpha=.24, so ln-variance excursions are huge. garch.py:19-23 documents that E[S_t] is formally infinite under t innovations, but the API gives no warning and `stats.mean_terminal`/`expected_return` are shown (D3).
- SPY HMM p05 .814: bear state (vol 30%/yr, 22-day duration) feature. HMM mean 1.168 vs 1.154: log-drift exemption.
- Merton/VG/NIG mu is DERIVED from the fitted jump/Levy parameters (merton.py:130, levy.py:225, :319), not set to mean+var/2: deviations up to -1.75% (Merton BTC, lam at its 0.5 upper bound, warned) and +1.42% (NIG BTC). Inside the 2% bound but not what CLAUDE.md "Drift comparability" literally says (D7).

## Defects (prioritised)

**D1 (medium) Copula with a crypto primary and equity secondary: wrong future calendar.** `api/services/simulate.py:269` `future_dates(last_date, h, pdata.asset_class)` uses the PRIMARY asset class, but `_load_multi` (:169) aligns on equity sessions (ppy 252, weekend crypto moves accumulated). Repro: POST /simulate `{"data":{"symbol":"BTC/USD","start":"2015-01-01","end":"2025-12-31"},"engine":"copula","copula_symbols":["SPY"],"horizon_days":10}` -> 200, `data.periods_per_year=252`, future_dates Wed,Thu,Fri,Sat,Sun,Mon... (consecutive calendar days) for 10 trading-session steps. The x-axis understates the calendar span by about 5/7 and puts steps on weekends. Fix: when the aligned frame is mixed, label with NYSE sessions (or the alignment's own index calendar) regardless of primary; also return the calendar in `data` so the UI can say so.

**D2 (low-med) arch EGARCH/GARCH t fits with nu<3 or unit-root boundary give no stat warning.** `engines/garch.py:143` warns only on persistence. BTC egarch nu=2.75 returns no warning, p05 .297, and mean_terminal 7% below exp(mu*T). Repro: POST /simulate engine=egarch, BTC/USD, 2015-2025. Fix: warn when nu < 4 (kurtosis undefined) and when the engine is t-based, add "mean_terminal/expected_return are tail-dominated" to warnings.

**D3 (low) same root as D2:** `api/services/mapping.py`/`SimulateView.tsx` show `expected_return` for engines where E[S_T] is formally infinite (garch family, fhs). Add an engine-level `mean_is_finite` flag or a warning.

**D4 (low) not bit-reproducible across BLAS thread settings for arch-based engines** (garch, gjr, egarch, fhs). `engines/_arch.py:fit_arch` optimiser path differs (omega -0.3079197 vs -0.3079193 with OMP_NUM_THREADS=1), so `float32` paths differ in the last bits (sums agree to 3 dp). Seeds and chunking are fine (heston/hmm/merton/bootstrap/nig are bit-identical). Fix: document; or round fitted params to ~1e-6 before storing (cheap), or pin `OMP_NUM_THREADS` in `scripts/dev.ps1`.

**D5 (medium, test quality) HMM recovery test uses a seed selected by scanning.** `tests/test_engine_hmm.py:52` (seed=13, comment says chosen from a scan) and :73 (30% tolerance = 0.8 SE of the bear mean). That is tuning to pass. Fix: assert on the oracle-mean comparison (already at :80, atol 2.5e-4) and drop the 30% check, or average over >=20 seeds with an SE-based bound.

**D6 (low, test quality) loose tolerances stated in percent, not SE:** heston call 2%/3% (`test_engine_heston.py:~75`; SE is 0.4%), merton lam 40% (`test_engine_merton.py:~100`), levy fit recoveries 20-25% (`test_engine_levy.py`). Fine for catching bugs, not for catching 1-2% bias. Add SE-based asserts as I did (z=-0.02 Heston, +0.77 Merton).

**D7 (low) drift convention not literal for jump/Levy engines.** `merton.py:130`, `levy.py:225`, `levy.py:319` derive mu from fitted params; up to 1.75% off the sample drift. Fix: set `mu = mean(r)+var(r)/2` for the output (the martingale compensator is applied inside `simulate` anyway) or add them to the CLAUDE.md exemption list.

**D8 (low) failed requests still create run rows.** `api/routes/simulate.py:27` `store.create` before `_check_request`. Repro: POST qmc=true heston -> 422, `/runs` head shows a new `error` row. Move the cheap validations before `create`.

**D9 (medium, coverage) no e2e for Wave 2.** `frontend/e2e/simulate.spec.ts` has only the 3 Wave 1 tests; the picker, capability toggles, params overrides, VolFan/RegimeChart/AssetFans/CorrelationHeatmap are covered only by vitest mocks and my manual Playwright run (`c8_ui.mjs`). Add one spec per panel (heston, hmm, copula) asserting the VolFan/PathFan x-range equality and absence of the cloud button.

**D10 (nits)**
- `HMM n_states` is in `param_keys` (`engines/hmm.py:90`) but overriding it gives "means and vols must be lists of length n_states=3" (HTTP 422) because means/vols are not re-fitted; remove it from `param_keys` or re-fit.
- /engines `description` empty for heston and fhs (class docstring missing, `api/routes/engines.py:38`).
- Diagnostics table duplicates keys (hmm: `n_states`, `p_last`; copula: `marginals`) because params and diagnostics are both listed.
- Gaussian copula result shows `params.df=7.0` (a fitted t-df for a gaussian run).
- Sync `/simulate` can run 22-37 s at the cell limit (copula student_t, heston 100k x 500) with no progress; use `?background=true` in the UI above some cell count.

## Wave 3 risks (prediction models: ARIMA/ETS/GARCH-vol/quantile-reg/LightGBM/RF/LSTM/Bayesian/ensemble/hybrid-MC; CRPS, PIT, coverage, DM, conformal)

1. **Predictive-distribution contract is too coarse for CRPS/PIT.** `core/types.py:28` `FORECAST_QUANTILES` has 5 levels and `ForecastOut.samples` is optional (`types.py:145`). PIT histogram (`schemas.py:286`) and CRPS (`:277`) need a dense quantile grid or samples for every model, and MC engines need a converter paths -> cumulative log-return samples (`log(S_t/S0)`). `summary.QUANTILE_LEVELS` (`types.py:26`, 7 levels) is a third grid. Pick one grid (e.g. 99 levels) in core.
2. **No as-of/rolling-origin plumbing.** `api/services/simulate.py:139,203-213` fits on all returns up to `end`; `_load_single`/`_fit` have no `train_end` and `fit` takes only `returns`. Forecast needs "fit on [:t], score on t+1..t+h" repeatedly (`ForecastRequest.step`, `schemas.py:254`) with the same lookahead guard as `core.align`. Hybrid-MC needs `fit` and `simulate` per origin with per-origin seeds from `SeedSequence.spawn` (`rng.Streams`).
3. **Fit cost vs origin count.** HMM 5.1 s on SPY (`engines/hmm.py:96` n_restarts=8), BTC heston/merton 2-3 s, vg 2.6 s. 12-100 origins x models on `ThreadPoolExecutor(max_workers=2)` (`api/jobs.py:13`) with no cancel. Needs a cheap-refit flag (warm start/`n_restarts`) and a budget guard.
4. **`ppy` is passed through `DataFrame.attrs`** (`types.py:47`, `simulate.py:178`); attrs are dropped by pandas copies (the service already works around it at :169). Rolling-origin slicing will lose it silently and annualisation will default to 252 for BTC. Pass ppy explicitly.
5. **Uniform `mu` override does not exist** for hybrid-MC (model mean + engine dispersion): `bootstrap` has `mu_adjust`/`window` (`bootstrap.py:223,231`), `hmm` has `means` (`hmm.py:90`), garch family has `mu` but the state (`last_resid`) was centred on the sample mean (`garch.py:120`). Add an `Engine.set_drift(fit, mu)` or a `mu_target` key common to all 13.
6. **Registry/route/schema are engine-only.** `engines/registry.py:13` `_SPECS`, `api/routes/engines.py` and `schemas.EngineName` (`:34`) vs `ModelName` (`:38`); `/forecast` is a 501 stub (`api/routes/simulate.py:48`). Models need their own registry and `/models` capability listing (supports_quantiles, supports_samples, needs_exog).
7. **Per-origin forecasts are not persisted.** DM test (`schemas.py:284`) needs aligned loss series per model and origin; the run store keeps only the final JSON. Keep an `(origin, model, h, quantiles/samples, realised)` table (DuckDB) so ensemble weights, conformal calibration and PIT are computed from it, not recomputed.
8. **Variance forecast reuse.** `engines/_arch.py:139` exposes only the 1-step variance (`forecast_variance_1`); GARCH-vol model needs h-step analytic variance for GARCH/GJR and a simulation path for EGARCH (I used arch's own forecaster in the spot-check, not available from the shim).
9. **Calendar mismatch hits forecast dates too.** D1 above generalises: `ForecastSeries.dates` (`schemas.py:296`) use `future_dates` (`simulate.py:86`), which assumes one calendar per asset; mixed-calendar models/ensembles will mislabel.
10. **Conformal/coverage need exchangeable residuals per horizon**: heavy-tailed engines (D2, nu<3) will break 90% coverage; keep per-engine warnings in `ModelScore.warnings`.
11. **Frontend:** `useSimulate`/`simStore` are single-run, `CommandBar.tsx` hard-codes the engine list (`ENGINES` const) as a fallback, `SimulateView.tsx` renders only SimResult; there is no multi-model comparison state or score table. Types are generated, so regenerate after adding `Forecast` routes.
