# Wave 3 verification (prediction models). Verifier: fresh context, read-only.

Scratch scripts (all evidence reproducible): `<session scratchpad>`.
My uvicorn used `OMEGA_RUNS_DB` in scratch (dev DB untouched) and was stopped; ports 8000/5173 are free.

## 1. Check table

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Full backend pytest (slow + network) | PASS | `pytest -q` (repo addopts has `-q`, so a second `-q` hides the summary line): 477 collected (`--collect-only`), 462 dots + 15 dots on the last PERF line = 477, 0 F/E/s/x, about 12 min |
| 2 | Metric correctness, independent | PASS | `v_metrics.py`: fair CRPS vs own O(n^2) brute force max abs diff 7e-18; `crps_normal` == own closed form (0.0); `crps_samples` (n=4e5) vs Gaussian closed form 1.7e-5; pinball 0.0, Winkler 0.0 diff; PIT exact `mean(x<y)` on non-ties, KS p=0.37 under truth, tie case KS p=0.95; DM (HAC NW Bartlett + HLN) vs own implementation max abs 4.4e-16 over h in {1,3,5,10,20}; HAC var vs statsmodels HAC 3e-18. Hand-built 30 OriginRecords (one with NaN tail): every `score_records` field recomputed independently (n_origins, rmse, mae, mape, dir, crps, pinball, cov90, cov50, winkler, crps_by_horizon with per-horizon NaN mask, pit_values, pit_hist, dm_stat, dm_pvalue, beats_rw) all identical to 1e-9 |
| 3a | Poison-after-origin, every available model | PASS | `v_leak.py`, real SPY last 1100 rows, 12 models (random_walk, drift, hist_mean, arima, ets, garch_vol, bayes_drift, hybrid_mc, quantile_reg, lightgbm, random_forest, ensemble), 3 poisons (all OHLCV x10, NaN, x0.01 / volume x1e6) at 3 cut origins, 18 record comparisons per model: samples, point and all 5 quantiles bit-identical (`np.array_equal`) for all 12 |
| 3b | conformalize never uses unobservable actuals | PASS | `v_conf.py`: for each origin i, every actual_j[k] with row_j+k > row_i (and all j >= i) replaced by +-1e3; record i stayed bit-identical, 0 violations in 1,413 origin-trials (471 per calendar x3), across equity bdays, crypto daily, and a gappy index; h in {5,10,20}, step in {1,3,5,20}. Power check: changing an observable past actual does change later bands. Overconfident DGP (true sd = 2x model sd): cov90 raw 0.566 -> conformal 0.876 |
| 3c | ML training rows satisfy t+h <= origin | PASS | `make_supervised(frame.iloc[:o+1])` on real SPY, h in {1,10,60}, o in {500,800}: all positions t satisfy t+h<=o, max t == o-h, last Y row equals log-price diffs from rows <= o. `_DirectModel._artifacts` (ml.py:151) trains only on `self._frame`, which ends at the origin |
| 3d | Features at t use only rows <= t | PASS | `build_features(full)` vs `build_features(poisoned full)` vs `build_features(frame[:t+1])`, `check_exact=True`, poisons x10/NaN/x0.01, t=400/700/1000, equity and BTC (ppy 365): bit-identical. Covers rolling std, wilder RSI/ATR, MACD ewm, volume z-score, vol_regime(252) |
| 3e | Spec 9.2 lookahead test exists | PARTIAL | Repo tests: `test_leak_detection_unpurged_training_is_better` (tests/test_models_ml.py:282, un-purged training must score better), `test_make_supervised_purge`, `test_features_are_causal`, `test_rolling_origin_no_lookahead_future_edit`, conformance "lookahead" (model_conformance.py:144-169, only the first origin, mirror-image future). There is no test that literally shifts features one bar. My own run (`v_shift.py`, quantile_reg, GARCH DGP, h=3, 150 origins): honest CRPS 0.009035; PEEK features at t+1 = 0.007188 (ratio 0.796, leak detected); STALE features one bar late = 0.008876 (ratio 0.982, NOT worse, within noise). So "shift forward worsens performance" only holds in the peek direction |
| 4 | Calibration on DGPs | PASS (4 required), FAIL (lightgbm, extra) | `v_calib.py`, h=5, non-overlapping origins (step 5), 500 samples. See table 2 |
| 5a | Real SPY/BTC holdouts via HTTP | PASS (runs), see tables 3-4 | 4 background jobs, 11 models, h=20, holdout 500, step 10, conformal on/off; 48 scored origins each |
| 5b | Any model significantly better than RW (DM p<0.05)? | NO | API p-values: SPY best p=0.253 (garch_vol, conformal on) / 0.407 (off); BTC no model beats RW (all `beats_random_walk` False). Recomputed with the correct overlap bandwidth (D1): garch_vol SPY conformal-on p=0.031 (1 of 10 comparisons, Bonferroni 0.31; leakage audit 3a passes for garch_vol, advantage = narrower vol in calm 2025-26). BTC: hist_mean, bayes_drift, lightgbm, quantile_reg, random_forest are significantly WORSE than RW (p 0.001-0.04 at lag 1) |
| 5c | Ensemble separately | PASS | h=5 holdout 100 step 20 (4 origins): 28.4 s; h=20 holdout 250 step 20 (12 origins): 73.8 s (about 6 s/origin); weights sum 1, `ensemble_weights` returned; CRPS 0.02588 vs RW 0.02422 (worse, honest) |
| 5d | random_walk always included | PASS | a request with only `drift` returns [drift, random_walk] (also `models=[arima, ...]` without it); warning "random_walk added as the baseline" |
| 5e | Scores sorted by CRPS | PASS | all tables below ascending |
| 5f | conformal_applied flags | PASS with caveat (D2) | default request (12 origins < min_calib 20): all 11 flags False + record warning "conformal: not applied"; 48-origin run: all True from origin 2025-09-26 on (`conformal_info.applied_from_origin`); the other half of the origins are uncalibrated but scored |
| 5g | Persisted origins + GET /runs/{id}/origins | PASS (D5) | gz file 10.8 MB (conformal off) / 21.7 MB (on, includes raw_records); endpoint returns 25 MB / 50 MB JSON; `?model=garch_vol` 2.3 MB; `?model=lstm` 404; unknown run 404; `..%2f` traversal 404 |
| 5h | Background + WS progress | PASS | WS attached mid-run: 312 messages, `seq` strictly increasing, `pct` non-decreasing to 95 ("final forecasts") then `done` 100; stage text "random_forest: origin 50/50"; `eta_s` always null |
| 5i | /models, lstm | PASS | `/models` lists 15; lstm/gru/tft_lite `available:false`; POST lstm/gru/tft_lite -> 501 "model lstm unavailable (deep models need torch; see DECISIONS #12)"; unknown name -> 422 literal_error |
| 6a | Contract (dtype/shape/keys/consistency) | PASS | `v_det.py`, 12 models: samples float64 (n,h), finite; quantile keys exactly `FORECAST_QUANTILES` Python floats; quantiles == `np.quantile(samples)` to 0.0 (all models); point consistent with `notes["point"]` (median/mean, closed-form median for RW/drift/hist_mean within 5 SE of sample median); notes JSON-safe with `allow_nan=False` |
| 6b | Determinism across processes and BLAS threads | PASS | 12 models x 2 origins hashed (samples+point+quantiles), process A `OMP/OPENBLAS/MKL_NUM_THREADS=1` vs process B `=4`: SHA256 equal for all 12 incl. arima, garch_vol, lightgbm, random_forest, ensemble. Also 3 concurrent forecast runs (1 sync alone, 2 bg + 1 sync concurrently, 6 models) give identical scores |
| 7 | Edge cases | PASS | horizon 1: 11 models run, 20 origins each; horizon >= holdout -> 422 (`horizon_days must be smaller than holdout_days`, also ==); too-short SPY (373 bars) -> 422 "only 373 bars available; need >= 500 (holdout_days 250 + largest model min_obs 250)..."; crypto `ForecastSeries.dates` = consecutive calendar days 2026-11-25..2026-12-14 (no weekend skip); model raising at origin 3 -> skipped with warning "model flaky failed and was skipped: RuntimeError: boom at origin 3", baseline failure -> 422; n_samples 100/5000 OK, 99/5001 -> 422; max_origins=1 -> 1 origin, DM None, no crash; duplicates -> 422 |
| 8 | Performance | FLAG | default request, 11 models, SPY: 62.2 s sync (12 origins). Same 11 models, holdout 500 step 10: SPY 344 s, BTC 400 s (2 jobs concurrent). Ensemble about 6 s/origin. The UI cannot call this synchronously (Wave 1 TTFB target < 2 s); force background mode |
| 9 | Regressions | PASS | `npm test`: 57 passed (4 files); `npm run build`: ok (5.1 MB chunk warning, known); `npm run e2e` (Edge): 10/10; /simulate: 5 pre-Wave-3 stored runs re-posted with the same seed/dates, gbm, heston and bootstrap_iid are bit-identical in the full result minus run_id/runtime/warnings; merton (`mu` 0.000559 vs 0.000564) and garch (params differ at 1e-8) differ only through Wave 2 fix round D7/D4 |
| 10 | Wave 4 risks | see section 4 | |

### Wave 2 section 10 risks, addressed?

1. Coarse grid: PARTIAL. Samples are now required and used for CRPS/PIT. `FORECAST_GRID` (types.py:154) and `DEFAULT_N_SAMPLES` (types.py:155) are unused anywhere; pinball is 5 levels (metrics/forecast.py:273).
2. As-of fit: YES (`rolling_origin` slices `frame.iloc[:i+1]`, evaluate.py:75; poison test 3a).
3. Fit cost: NO. `max_origins` only; no cheap-refit, no cancel, `ThreadPoolExecutor(max_workers=2)` (jobs.py:13); ensemble 6 s/origin; 400 s runs.
4. ppy explicit: YES (`fit(frame, ppy)`; BTC runs ppy 365 in features, `weekend` flag).
5. Uniform mu override: PARTIAL. HybridMC defaults to gbm; for garch family `last_resid` stays centred on the sample mean (volmodels.py:264-271).
6. Model registry: YES (`models/registry.py`, `/models`); `/models` reads private `registry._SPECS` (routes/forecast.py:46).
7. Per-origin persistence: PARTIAL (gz JSON, not DuckDB; DM and conformal are computed in memory, not from it; samples cut to 100, D5).
8. h-step variance: engine simulation used, `var_forecast_1` only analytic 1-step. OK for samples.
9. Calendar mismatch of forecast dates: single-asset only; OK (crypto dates verified).
10. Per-engine warnings: YES (BTC garch_vol near-unit-root warnings reach `ModelScore.warnings`).
11. Frontend multi-model state: NOT DONE (Wave 5). No forecast UI exists yet.

## 2. Calibration (check 4)

Binomial SE: cov90 sqrt(.09/n), cov50 sqrt(.25/n), mean PIT sqrt(1/12/n).

| Model | DGP | origins | cov90 (z) | cov50 (z) | mean PIT (z) |
|---|---|---|---|---|---|
| random_walk | iid N(0,1%) | 5 x 300 (seeds 11,21..24) | .873 .903 .897 .867 .913, pooled 0.891 (SE .008) | .523 .470 .520 .510 .490 | .493 .534 .506 .493 .536, pooled .5126 (z +1.7) |
| garch_vol | GARCH(1,1)-t6 | 200 | .930 (+1.41) | .500 (0) | .5065 (+0.32) |
| quantile_reg | GARCH(1,1) normal | 200 | .885 (-0.71) | .500 (0) | .5189 (+0.92) |
| random_forest | GARCH(1,1) normal | 200 | .875 (-1.18) | .460 (-1.13) | .5024 (+0.12) |
| ensemble (rw, drift, bayes_drift, garch_vol; calib 6x5) | GARCH-t | 200 (also 50: .90/.50/.5056) | .930 (+1.41) | .570 (+1.98) | .4897 (-0.50); PIT hist last bin 8 vs 20 expected (centre slightly over-wide) |
| lightgbm (extra) | GARCH normal | 200 | **.835 (-3.06)** | .465 (-0.99) | .4791 (-1.02) |

Ensemble ran 200 origins in 75 s with the 4 cheap members, so the reduced count was not needed.

## 3. Real holdouts (h=20, holdout 500, step 10, seed 42, 48 scored origins of 50; 2 origins in the last h-1 rows have NaN targets, D4)

SPY 2016-11-25..2026-11-23, 2512 bars, not sample. Columns: rmse, mae on cumulative log return; mape on price in percent; dir; coverage; DM vs random_walk (API value).

Conformal OFF (runtime 344 s)

| model | rmse | mae | mape% | dir | CRPS | pinball | cov90 | cov50 | winkler | DM stat | DM p | PIT mean |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| garch_vol | .0503 | .0364 | 3.69 | .62 | .02562 | .01132 | .88 | .48 | .179 | -0.84 | .407 | .447 |
| random_forest | .0485 | .0358 | 3.64 | .62 | .02584 | .01176 | .79 | .52 | .226 | -0.66 | .514 | .438 |
| quantile_reg | .0524 | .0372 | 3.78 | .60 | .02683 | .01188 | .81 | .46 | .212 | -0.39 | .696 | .466 |
| lightgbm | .0480 | .0357 | 3.63 | .58 | .02707 | .01237 | .69 | .40 | .276 | -0.23 | .821 | .439 |
| hist_mean | .0503 | .0369 | 3.71 | .62 | .02763 | .01232 | .90 | .67 | .237 | -0.35 | .727 | .485 |
| bayes_drift | .0502 | .0365 | 3.67 | .62 | .02765 | .01222 | .90 | .67 | .233 | -0.30 | .762 | .486 |
| hybrid_mc | .0506 | .0375 | 3.77 | .62 | .02769 | .01239 | .90 | .67 | .235 | -0.35 | .726 | .483 |
| arima | .0516 | .0378 | 3.80 | .62 | .02803 | .01266 | .85 | .58 | .255 | -0.07 | .943 | .488 |
| random_walk | .0507 | .0379 | 3.77 | **0.00** | .02815 | .01258 | .83 | .54 | .246 | - | - | .548 |
| ets | .0516 | .0386 | 3.85 | .58 | .02843 | .01273 | .83 | .62 | .254 | 0.17 | .865 | .529 |
| drift | .0515 | .0375 | 3.77 | .60 | .02867 | .01288 | .81 | .56 | .269 | 0.25 | .802 | .456 |

Conformal ON (runtime 358 s; applied from 2025-09-26, flags all True)

| model | CRPS | cov90 | cov50 | DM stat | DM p |
|---|---|---|---|---|---|
| garch_vol | .02571 | .90 | .48 | -1.16 | .253 |
| random_forest | .02600 | .90 | .60 | -1.10 | .278 |
| quantile_reg | .02737 | .92 | .60 | -0.69 | .496 |
| lightgbm | .02821 | .85 | .62 | -0.31 | .760 |
| bayes_drift | .02881 | .90 | .69 | -0.46 | .645 |
| hybrid_mc | .02892 | .90 | .69 | -0.49 | .626 |
| hist_mean | .02893 | .90 | .71 | -0.42 | .676 |
| arima | .02947 | .90 | .69 | -0.07 | .942 |
| random_walk | .02957 | .90 | .58 | - | - |
| ets | .02971 | .90 | .65 | 0.08 | .933 |
| drift | .03018 | .83 | .69 | 0.30 | .764 |

BTC/USD 2016-11-24..2026-11-24, 3653 bars, holdout from 2025-07-13. Conformal OFF (runtime 400 s)

| model | rmse | mae | mape% | dir | CRPS | pinball | cov90 | cov50 | winkler | DM stat | DM p | PIT mean |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| random_walk | .1088 | .0793 | 8.22 | 0.00 | .05941 | .02693 | .83 | .62 | .553 | - | - | .443 |
| ets | .1125 | .0826 | 8.62 | .46 | .06166 | .02774 | .85 | .60 | .546 | 0.65 | .522 | .420 |
| garch_vol | .1131 | .0825 | 8.67 | .44 | .06223 | .02798 | .88 | .56 | .556 | 1.61 | .114 | .408 |
| drift | .1149 | .0866 | 8.87 | .42 | .06345 | .02867 | .81 | .54 | .573 | 1.66 | .103 | .474 |
| arima | .1175 | .0876 | 9.24 | .42 | .06501 | .02896 | .83 | .58 | .570 | 1.44 | .155 | .378 |
| hist_mean | .1187 | .0887 | 9.41 | .42 | .06703 | .03023 | .94 | .73 | .566 | 1.85 | .070 | .398 |
| quantile_reg | .1173 | .0889 | 9.27 | .44 | .06716 | .03018 | .92 | .42 | .568 | 1.84 | .072 | .405 |
| hybrid_mc | .1185 | .0881 | 9.37 | .42 | .06772 | .03017 | .92 | .73 | .563 | 1.93 | .060 | .399 |
| bayes_drift | .1174 | .0876 | 9.28 | .42 | .06787 | .02995 | .94 | .73 | .562 | 1.77 | .084 | .397 |
| lightgbm | .1228 | .0949 | 9.85 | .44 | .06967 | .03101 | .85 | .40 | .535 | 1.88 | .067 | .422 |
| random_forest | .1213 | .0943 | 9.79 | .33 | .07141 | .03204 | .96 | .52 | .604 | 1.98 | .054 | .416 |

BTC conformal ON (394 s, flags True): CRPS random_walk .06205, ets .06353, garch_vol .06361, drift .06472, arima .06759, hist_mean .06800, hybrid_mc .06836, bayes_drift .06859, quantile_reg .06906, lightgbm .07076, random_forest .07218; best DM p .094 (lightgbm, worse), RW cov90 .88. Warnings carried: "Student-t nu=3.1 < 4", garch_vol "unit-root boundary (persistence 1.000000)".

## 4. Defects (prioritised)

**D1 (medium) DM bandwidth is in the wrong units.** `metrics/forecast.py:302` calls `diebold_mariano(la, lb, h=hi+1)` and `:195` uses `hac_long_run_variance(d, h-1)`. The series is indexed by ORIGIN, origins are `step` rows apart, so overlap is `ceil(h/step)-1` origin lags (1 for h=20, step=10), not 19. With T=48 and 19 lags the variance estimate is noisy and the test loses power. Repro (`v_dm_lag.py`, persisted SPY conformal-on run): garch_vol vs RW p=0.253 as served, 0.031 at lag 1, 0.013 at lag 0. Fix: `score_records(..., step=)`, `overlap = max(ceil(h/step), 1)`, lags = overlap-1, HLN with the same overlap.

**D2 (medium) Conformal is silently inert or half-applied.** `forecast.py:187` default `min_calib=20` (`conformal.py:59`) with the default request (holdout 250, step 20, 12 origins): `conformal_applied` False for all 11 models while `conformal` defaults True. In the 48-origin run it engages only from origin 2025-09-26, the first 26 origins stay raw, yet `conformal_applied=True`, and the same ModelScore carries the warning "conformal: not applied (fewer than min_calib known outcomes)". The score mixes raw and calibrated origins. Fix: expose `n_applied/n_records` in ModelScore (schema change), word the warning as a count, and either score only calibrated origins or add a calibrated-only column; UI default step <= 5.

**D3 (low-medium) random_walk directional accuracy is 0.00, not undefined.** `baselines.py:58` point = zeros; `metrics/forecast.py:152-159` `np.sign(0) != sign(y)`. Shows in both SPY and BTC tables. Fix: exclude points equal to 0 (None if none eligible), or count ties as 0.5.

**D4 (low) Wasted origins.** `evaluate.py:43` `last = n_rows - 2`: with h=20 the 2 latest origins have NaN targets, every model fits them (cost, and they count toward `max_origins`), then `score_records` skips them ("skipped 2 origin(s)..." in all 22 score warnings). Fix: anchor `last = n_rows - 1 - horizon` (ensemble already filters NaN).

**D5 (low) Persisted origins cannot reproduce the scores and are heavy.** `forecast.py:32` keeps 100 samples while scoring used up to 500, so recomputed DM differs (BTC hist_mean DM p 0.070 served vs 0.031 recomputed from `/runs/{id}/origins`). The file is 10.8 MB gz (21.7 with conformal raw_records) and the endpoint returns 25-50 MB uncompressed. Fix: store per-origin CRPS/PIT at the scored horizon (the exact DM inputs) plus quantiles; paginate or gzip the response.

**D6 (low, UX) Cost.** Default 11-model request 62 s sync; 48-origin runs 344-400 s; ensemble about 6 s/origin; `jobs.py:13` two workers, no cancel (`RunStatus` has "cancelled" but no route), no budget guard. Fix: background-only in the UI with the progress WS; add a cancel flag checked in `rolling_origin` and an up-front cost estimate.

**D7 (low) LightGBM undercovers.** `models/ml.py:253` defaults: cov90 0.835 (z -3.06) on a GARCH-normal DGP (200 origins, h=5, seed 17), below the brief's [0.85, 0.95]; SPY holdout cov90 0.69-0.79. Conformal fixes it only after 20 known outcomes (D2). Fix: widen tails or calibrate the grid on the training residuals.

**D8 (low) Dead contract constants.** `types.py:154-155` `FORECAST_GRID`, `DEFAULT_N_SAMPLES` are never imported. Delete or use (pinball over the 99-level grid).

**D9 (nit)** `evaluate.py:82-83` quantiles come from all `n_samples`, CRPS/PIT from a 500-row subsample (inconsistent at n_samples=5000). `routes/forecast.py:46` uses `registry._SPECS` (add `names()`). `final_forecast` ignores model_options. Forward bands are never conformalised (documented in warnings). Ensemble centre slightly over-wide (cov50 0.57, +1.98 SE).

No lookahead, leakage, unseeded randomness, or unit mix-up found. No hard-coded expected values found in the verified metric tests (independently recomputed).

## 5. Wave 4 risks (backtesting)

Reusable as is:
- `core/align.py:24-47` `next_bar`, `open_to_open_returns`, `strategy_gross_returns` (the signal timing convention; the poison harness in `v_leak.py` can verify strategies the same way).
- `models/evaluate.py:28-31` `origin_seed(seed, row)` for per-fold/per-resample seeds; `:34-51` `select_origins` as an expanding/rolling split generator (after D4); `:75` slice-then-fit pattern for walk-forward.
- `models/conformal.py:88` the purge rule `row_j + k <= row_i` is exactly the purged-k-fold/CPCV purge; extract it as a helper (`purged_train_idx(test_idx, span, embargo)`) rather than re-deriving.
- `metrics/forecast.py:163-175` `hac_long_run_variance` for Sharpe tests (after D1); `engines/bootstrap.py:82` `stationary_indices` for trade/return bootstraps; `data/multi.py:20,62` `load_many`/`align_returns` for benchmarks.
- `api/services/forecast.py:179-196` per-unit try/except with warning, progress plan, `jobs.py` background and WS.

Contracts that need extending, with the gaps:
1. **Target mismatch for `mc_signal`/model-driven strategies.** Model targets are close-to-close `adj_close` (`models/_common.py:32-51`) but trades fill open t+1 to open t+2 (`core/align.py:33-37`). A signal built from y_k is not the P&L horizon. Define the signal horizon in open-to-open terms or feed a model an open-based frame.
2. **Purge/embargo needs label spans.** `StrategyFn` (`types.py:200`) returns positions only; purged k-fold and CPCV need each sample's label end (position holding period). `BacktestOut.meta` (`types.py:219`) is untyped; add `label_end`/holding spans.
3. **Fold representation.** `FoldResult` (`schemas.py:388-395`) holds one contiguous train interval, but purged k-fold/CPCV train sets are disjoint unions. Add `train_ranges: list[tuple[date, date]]`, and `n_groups/test_groups` for CPCV.
4. **PBO/DSR inputs.** `Metrics.pbo/deflated_sharpe` (`schemas.py:382-384`) are scalars; PBO needs the trials x time return matrix, DSR needs the cross-trial Sharpe variance. `OptimiseResult.trials` (`schemas.py:482`) stores only `value`, and `BacktestRequest.n_trials` (`:349`) is user-supplied. Persist the trial return matrix next to the run (as the origins file) and compute `pbo_logits`/DSR from it.
5. **`mode_params` is an untyped dict** (`schemas.py:338`), validated by modes only. A discriminated union per mode (like the deferred typed engine params, DECISIONS #10) avoids silent 422 drift.
6. **Annualisation.** `ppy_of` via `attrs` (`types.py:47-50`) still exists. Backtest metrics (Sharpe, CAGR, vol, DSR) must take `ppy` explicitly; BTC uses 365.
7. **Data holes hidden.** `open_to_open_returns` `fillna(0)` (`align.py:37`) and `strategy_gross_returns` `fillna(0)` (`:48`) turn NaN opens into zero-return bars; add an assertion or warning count.
8. **Causality is not enforced for strategies.** `StrategyFn` receives the whole frame; a strategy can peek. Walk-forward must call it on `frame.iloc[:t+1]`, or the suite must include a poison-after-t check per strategy (the `model_conformance` pattern, `tests/model_conformance.py:144-169`).
9. **Compute budget.** Forecast runs already take 6 min (D6). MC backtest (`mc_paths`), bootstrap, permutation and CPCV multiply this; they need the cancel flag and cost estimate first, and `jobs.py:13` (2 workers) will serialise them. `metrics/__init__.py:2-3` re-exports only forecast metrics, so a new `metrics/backtest.py` needs its own `__all__`.
10. **Referenced parity test missing.** `core/align.py:2` cites `tests/test_backtest_parity.py` for vectorised vs event engines; it does not exist yet. Write it first (the event engine is the highest-risk item for lookahead).
11. **DM bandwidth defect (D1)** will propagate to any strategy-vs-benchmark significance test built on the same helper.
