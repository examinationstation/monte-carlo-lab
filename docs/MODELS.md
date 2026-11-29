# Models, strategies, modes and metrics

Omega Monte Carlo Lab is a research and education tool. Not investment advice. It never places trades.

This page says what each part assumes, how it is tested, and where it is weak. Paths are relative to the repo root. Test files are in `backend/tests/`. Numbers come only from `docs/verify/*.md` or the test files, with the source given. Nothing here is a claim about future returns.

## Conventions that apply everywhere

| Rule | Where it lives |
|---|---|
| Prices are adjusted close. Returns are log returns. Engines take DAILY parameters (`dt = 1` trading step) | `CLAUDE.md`, `backend/core/types.py` |
| Annualisation uses 252 periods for equities and 365 for crypto (`periods_per_year`). Backtest metrics take `ppy` as an explicit argument | `backend/core/types.py`, `backend/metrics/backtest.py` |
| Drift comparability: the fitted arithmetic drift `mu` is the SAMPLE drift `mean(r) + var(r)/2` for every engine, so engines differ by risk model, not by drift. The one exception is the HMM, whose state means are log-drifts. A fat-tailed likelihood's location (arch t-location) is never the drift; it is stored in `history` | `CLAUDE.md`; `engines/garch.py`, `engines/fhs.py`, `engines/levy.py`, `engines/merton.py` docstrings |
| Randomness only through `np.random.default_rng(seed)`; child seeds from `SeedSequence.spawn`. Engines use named streams drawn in fixed 512-path blocks, so results do not depend on memory chunk size | `engines/rng.py`, `test_rng.py` |
| Path matrices are `float32`, shape `(n_paths, horizon + 1)`, column 0 equals `S0` | `CLAUDE.md` |
| A forecast target is `y_k = log(adj_close[t+k] / adj_close[t])`, `k = 1..h`. Every model returns SAMPLES of `y_k`; quantiles and scores are computed centrally | `models/_common.py`, DECISIONS #11 |
| No lookahead: a signal at bar `t` fills at the open of bar `t+1` | `core/align.py` |
| Engines declare `param_keys` and reject unknown overrides (422) | DECISIONS #10 |

---

# 1. Simulation engines (13)

Registry: `backend/engines/registry.py`. Common checks for all 13: `tests/engine_conformance.py`, run by `tests/test_engine_conformance.py` (shape, dtype, determinism, chunk invariance, capability flags, overrides). `min_obs` is the number of daily returns the fit needs.

| Engine | File | What it assumes | Known-answer anchor (test file) | Capabilities and limits |
|---|---|---|---|---|
| `gbm` | `engines/gbm.py` | Constant `mu`, `sigma`; lognormal prices. `mu` is the arithmetic drift, so `E[S_t] = S0 exp(mu t)` | Mean `E[S_t]`; log-return variance; Black-Scholes call price; analytic VaR95 and P(up) (`test_engine_gbm.py`). Check in docs/PLAN.md Wave 1: Black-Scholes error 0.006% (pseudo-random), 0.13% (antithetic), 0.08% (QMC) | Antithetic and QMC supported. `min_obs` 2. Warns when daily sigma is above 0.1. No fat tails and no volatility clustering |
| `merton` | `engines/merton.py` | Diffusion plus Poisson jumps with normal sizes. Compensated so `E[S_t] = S0 exp(mu t)` | Poisson-series call price; mean terminal price; one-step variance and kurtosis from cumulants (`test_engine_merton.py`). Independent check: z = +0.77 against an own Merton series and plain MC (docs/verify/wave2.md, 3i) | Antithetic flips only the diffusion normals. No QMC. `min_obs` 250. Jumps are weakly identified in short samples, so `lam` and `sigma_j` are noisy. Reported `mu` is the sample drift; the MLE drift is in `history["mu_mle"]` |
| `heston` | `engines/heston.py` | Stochastic variance (CIR) correlated with price; Andersen QE scheme, 4 sub-steps per day; martingale-corrected so `E[S_t] = S0 exp(mu t)` | Semi-analytic call price; terminal-mean martingale; analytic variance mean; Feller-violated case stays non-negative and warns (`test_engine_heston.py`). Independent Carr-Madan check: z = -0.02 (docs/verify/wave2.md, 3i) | Antithetic only. The fit is cheap and APPROXIMATE (a rolling-variance regression, not maximum likelihood): treat parameters as starting values. No anchor yet for the Heston fit itself (docs/PLAN.md Wave 4 note). Big runs are slow: use background mode |
| `garch` | `engines/garch.py` | GARCH(1,1) with unit-variance Student-t innovations; fit by quasi-ML through `arch` (returns scaled by 100 inside `engines/_arch.py`) | One-step and multi-step variance equal `arch`'s analytic forecast; long-horizon variance equals the unconditional variance; parameter recovery (`test_engine_garch.py`) | Antithetic only. `min_obs` 500. With t innovations `E[S_t]` is formally infinite, so use medians and quantiles. Warns when `nu` < 4 or persistence is near 1 |
| `gjr_garch` | `engines/garch.py` | GARCH plus a leverage term for negative shocks | Leverage sign test; same `arch` anchors; a GJR fit with negative `alpha + gamma` is projected to the simulable region (`test_engine_garch.py`) | As `garch` |
| `egarch` | `engines/garch.py` | EGARCH(1,1) on log variance (arch parametrisation) | Simulation forecast matches `arch`; degenerate windows fail loudly or simulate (`test_engine_garch.py`) | As `garch`. Needs `abs(beta) < 1`. Log variance is clipped at ln(4) to prevent overflow. A BTC EGARCH fit with `nu` < 3 gave a heavy, tail-dominated mean (docs/verify/wave2.md) |
| `bootstrap_iid` | `engines/bootstrap.py` | Resamples the most recent `window` daily log returns i.i.d. Default `mu_adjust="none"`: honest historical replay (a trending history gives a trending forecast) | Moments match history; no autocorrelation of squares (`test_engine_bootstrap.py`) | Needs the fitted history (`needs_state`). No antithetic, no QMC. `min_obs` 250. `demean` and `target` options exist for drift control |
| `bootstrap_block` | `engines/bootstrap.py` | Politis-Romano stationary bootstrap; block length geometric with an automatic Politis-White length (max of returns and squared returns, clipped to 2..250) | Preserves autocorrelation of squares; mean block length is geometric (`test_engine_bootstrap.py`). Independent check: ACF within 0.006 (docs/verify/wave2.md) | As above. Shape comes from history only, so it cannot produce a move worse than anything in the window except by compounding |
| `fhs` | `engines/fhs.py` | GJR-GARCH filter; shocks drawn from the EMPIRICAL standardised residuals (re-standardised to mean 0, variance 1) | Residual pool exactly standardised; step-1 variance equals the `arch` forecast; skew and fat tails follow the pool (`test_engine_fhs.py`) | Needs the residual pool (`needs_state`). No antithetic or QMC. `min_obs` 500. Same infinite-mean caveat as the t-GARCH family for the mean |
| `hmm` | `engines/hmm.py` | Gaussian hidden Markov chain with 2 or 3 regimes (`n_states="auto"` picks by BIC); EM through `hmmlearn` with restarts | Recovery within standard errors; long-run state frequencies equal the stationary distribution; mean regime duration equals the geometric identity; labels stable across seeds (`test_engine_hmm.py`). Independent check: state frequencies within 0.0009 (docs/verify/wave2.md, 3iv) | Label switching is removed by sorting. Labels are honest: "bear"/"bull" only when the two non-crisis means have opposite signs, else "high-vol"/"low-vol". Means are log-drifts (the drift exception). Starts from the filtered last-day state. No antithetic or QMC |
| `copula` | `engines/copula.py` | Gaussian or Student-t copula joining per-asset marginals (empirical by default, or normal). Steps are i.i.d. over time | Recovers input correlation; t-copula tail dependence exceeds Gaussian; empirical marginals preserved; buy-and-hold portfolio weights (`test_engine_copula.py`). Independent check: simulated Spearman within 0.016 of theory (docs/verify/wave2.md, 3v) | Multi-asset. Antithetic for the Gaussian family only. No volatility clustering. Empirical marginals are clipped to the historical min and max. A non-PSD correlation override raises an error |
| `vg` | `engines/levy.py` | Variance Gamma: Brownian motion on a gamma clock; martingale-corrected | One-step cumulants; density equals the gamma-mixture integral; martingale mean (`test_engine_levy.py`) | See "Lévy limits" below. No antithetic or QMC. `min_obs` 500 |
| `nig` | `engines/levy.py` | Normal Inverse Gaussian on an inverse-Gaussian clock; martingale-corrected | Moments and parameter mapping equal `scipy.stats.norminvgauss`; martingale mean (`test_engine_levy.py`) | See "Lévy limits" below. No antithetic or QMC. `min_obs` 500 |

## Engine limits to remember

- **Lévy limits (VG and NIG).** The fits give fat tails but symmetric tails, and they under-fit kurtosis. On real SPY the docs/PLAN.md Wave 2 log records sample skew -0.58 against about 0 fitted, and kurtosis VG 3.9 and NIG 8.0 against a sample 14.5 (a real-data check by the orchestrator, not a test). The fan has no crash asymmetry. In `test_engine_levy.py` some fit recoveries are only about 2 standard errors tight (NIG beta, VG method-of-moments theta), and the tolerances say so (docs/verify/wave2.md, D6).
- **Drift comparability.** Merton, VG, NIG, GARCH-family and FHS report the sample drift, not a model-implied one. Compare engines by their risk model, not by the centre of the fan.
- **HMM exception.** State means are log-drifts. The arithmetic drift of a state is `mean + vol^2 / 2`.
- **Infinite-mean case.** For Student-t engines (GARCH, GJR, EGARCH, FHS) the expected return shown is tail-dominated. Prefer the median and quantiles.
- **Heston** parameters from the quick fit are biased low (kappa, xi, abs(rho)). The audit measured it: on simulated data the fitted leverage (rho) is about ten times too small, vol-of-vol (xi) about 0.6 times and mean reversion (kappa) about 0.55 times the truth, and the starting variance is too high. The fit uses overlapping rolling windows of squared returns, which smooths the signal. Read the fitted Heston as a rough starting point with almost no leverage effect, not as an estimate of the true parameters.
- **VG and NIG variance.** On heavy-tailed history the maximum-likelihood fit is slightly under-dispersed: simulated one-day volatility came out 5 to 10 percent below the sample volatility, so VaR is a little too low. Merton, FHS, bootstrap and HMM match the sample volatility. Treat VG and NIG risk numbers as slightly optimistic.
- **Volatility cap.** GARCH, GJR, FHS and EGARCH cap the conditional daily variance at 4 (a daily volatility of 200 percent). If a path reaches the cap the run says so in its warnings, and prices that would fall below the smallest float32 value are floored there with a warning.
- **Annualisation.** Annualised diagnostics and warnings use the periods per year of the data (252 for equities, 365 for crypto). Keys that end in `_252` keep that fixed basis.
- **Mixed calendars.** A copula with an equity member uses NYSE sessions for every asset.

---

# 2. Forecast models (12 available, 3 unavailable)

Registry: `backend/models/registry.py`. Evaluation harness: `backend/models/evaluate.py` (a fresh model per origin, fitted on `frame.iloc[:i+1]` only; realised values are read after `predict`). Common checks: `tests/model_conformance.py` via `test_model_conformance.py`. Leakage audit (docs/verify/wave3.md, check 3a): poisoning every post-origin price on real SPY left all 12 models bit-identical. A conformal check (3b) found 0 violations in 1,413 origin trials.

| Model | File | What it assumes | Anchor (test file) | Limits |
|---|---|---|---|---|
| `random_walk` | `models/baselines.py` | Zero drift; normal steps with the recent-window std. The baseline to beat | Calibration on GBM data; point is zero (`test_models_baselines.py`) | `min_obs` 30 |
| `drift` | `models/baselines.py` | Recent-window sample drift and std | Recovers `mu` within its standard error | `min_obs` 30 |
| `hist_mean` | `models/baselines.py` | Full-history mean; expanding std at the origin | Window-difference test against `drift` | Slow to adapt; sigma includes old regimes |
| `arima` | `models/classical.py` | ARIMA(p,0,q) on daily log returns, stepwise AICc search, p and q in 0..3, at most 12 fits | Order recovery on ARMA(1,1); one-step mean and variance equal `get_forecast`; h = 10 variance analytic (`test_models_classical.py`) | On SPY it picks (0,0,0), white noise (docs/PLAN.md Wave 3). `min_obs` 250 |
| `ets` | `models/classical.py` | Additive-error ETS on log price; A,N,N / A,A,N / A,Ad,N chosen by AICc | Random walk with drift; selects ANN on a driftless random walk | ANN has zero drift. `min_obs` 250 |
| `garch_vol` | `models/volmodels.py` | GJR-GARCH(1,1) Student-t (reuses the `gjr_garch` engine); sample drift | One-step variance equals the analytic recursion (`test_models_vol.py`); calibration on a GJR DGP (slow test) | `min_obs` 501 rows |
| `bayes_drift` | `models/volmodels.py` | Conjugate Normal-Inverse-Gamma model of daily log returns; drift shrunk toward 0; Student-t predictive | Posterior equals the textbook result; predictive is Student-t | Drift is a log-return mean (drift exception). `min_obs` 60. The docs/PLAN.md Wave 3 log flags a cov90 of 0.864 to watch |
| `hybrid_mc` | `models/volmodels.py` | Posterior draws of (mu, sigma) feed an MC engine, so paths carry parameter uncertainty | Wider than the point-estimate GBM at a short window | `min_obs` 250 |
| `quantile_reg` | `models/ml.py` | Linear quantile regression on technical features, per level and knot horizon | Recovers true conditional quantiles; matches the HiGHS LP solution (`test_models_ml.py`) | `min_obs` 300. The joint path across horizons uses one shared uniform per path (comonotone), an approximation |
| `lightgbm` | `models/ml.py` | LightGBM quantile regression, conservative settings, `self_calibrate` on | Calibration on a GARCH DGP; leak test detects an unpurged training set; one-bar peek improves CRPS (slow tests) | Under-disperses without self-calibration (docs/verify/wave3.md D7). Trains lazily, so `fit_seconds` is about 0 |
| `random_forest` | `models/ml.py` | Quantile regression forest (Meinshausen 2006) | As `lightgbm`; no edge on i.i.d. GBM data | As `lightgbm` |
| `ensemble` | `models/ensemble.py` | Linear opinion pool of other models. `crps_weights` = softmax of CRPS gaps (tau = 10% of the median CRPS); `stacking` minimises the exact pooled CRPS; `equal` | Weights known answer; stacking equals a brute-force search; calibration run has no lookahead (`test_models_ensemble.py`) | SLOW: it re-scores members at every origin (see TROUBLESHOOTING). `equal` skips calibration |
| `lstm`, `gru`, `tft_lite` | `models/deep.py` | Direct multi-horizon quantile networks on the last 24 standardised returns (r and abs r). Pinball loss at 13 levels and horizon knots, sampled with ml.py's helpers (comonotone across horizons). LSTM/GRU: 1 layer, hidden 16. TFT-lite: gated residual blocks plus one multi-head attention layer, learned positional embedding; no variable selection, static covariates or LSTM encoder | Simulated iid-t and GARCH: 90% coverage 0.895–0.915, mean PIT 0.45–0.51 (200 origins); interval width tracks the true GARCH sigma (Spearman ≈ 0.75). Poison-after-origin bit-identical | Needs torch (`backend/requirements-deep.txt`, CPU wheel); without it they show as unavailable. Training is lazy in the first predict per horizon (~0.3 / 0.7 / 2.1 s per origin on 2,500 rows). On real SPY/BTC no significant win over the random walk |

Also scored: any single-asset engine as `mc:<engine>` (`models/engine_model.py`, anchored by `test_models_engine_model.py`: median equals the sample drift for GBM). It is not in the model registry.

## Conformal recalibration

`models/conformal.py` is an online, expanding-window CQR wrapper (Romano, Patterson, Candes 2019). Known limits:

- It needs at least `min_calib = 20` earlier origins whose outcome is already known at that horizon (`api/services/forecast.py` `MIN_CALIB`). The default holdout 250 with step 20 gives 12 origins, so it rarely engages (docs/PLAN.md Wave 3 gap). Use a smaller step.
- It is applied to holdout (rolling-origin) records only. Forward `ForecastSeries` bands are NOT conformalised.
- Only outcomes already observable at the origin are used (the purge rule). `tests/test_models_framework.py::test_conformal_uses_only_known_outcomes` checks this.
- Evidence it works: it takes an over-confident model from 0.59 to 0.90 coverage with no lookahead (docs/PLAN.md Wave 3, framework).

## Reading the leaderboard honestly

On real SPY, no model was significantly better than the random walk (docs/verify/wave3.md, 5b). The app says so. The label "Significantly better" requires Diebold-Mariano p < 0.05 and a lower CRPS. Several models mean multiple comparisons; the UI adds a Bonferroni note.

---

# 3. Strategies (8)

Registry: `backend/backtest/strategies/registry.py` (plus user plugins in `backend/strategies_user/`, see `example_plugin.py.txt`). Every strategy returns a TARGET position decided at the close of each row. Strategies never shift; the engine does. Every strategy must pass `tests/strategy_conformance.py`, including the poison-after-t causality test (positions up to row `t` never depend on later rows).

| Strategy | File | Rule (defaults) | Anchor (`test_backtest_strategies.py`) |
|---|---|---|---|
| `buy_hold` | `strategies/builtin.py` | Always 1 | All ones; buy and hold equals `open[-1]/open[1]` to 3e-15 on SPY (docs/verify/wave4.md) |
| `sma_cross` | same | Long when SMA(fast) > SMA(slow) (50, 200) | Flips on exact rows; equals brute force |
| `ema_cross` | same | Long when EMA(fast) > EMA(slow) (12, 26; `adjust=False`) | Equals a recursion |
| `rsi_mr` | same | Long below `lower` until RSI reaches `exit`; short above `upper` (14, 30, 70, 50). Shorts only with `allow_short` | Equals brute-force RSI; exit rule test |
| `bollinger` | same | `breakout` (default) or `reversion` bands, rolling mean and sample std (20, k = 2) | Known-answer breakout and reversion |
| `momentum_12_1` | same | Long when return from `t-lookback` to `t-skip` is positive (252, 21) | Equals brute force |
| `vol_target` | same | Always long with exposure `min(1, target_vol / realised_vol)` (63, 0.15) | Closed form |
| `mc_signal` | `strategies/mc_signal.py` | Refit an engine on the trailing `lookback` returns; go long when P(`S_h/S_0 - 1 > min_return`) exceeds `prob_threshold`; hold between refits (h 21, threshold 0.55, lookback 252, refit every 21; GBM uses a closed form) | GBM closed form equals the engine MC within 3 SE and an independent anchor; refit rows are relative to the frame start so a prefix gives identical signals |

Limits:

- **mc_signal is close-to-close; the P&L is open-to-open.** The forecast horizon is measured on adjusted closes, but the backtest earns open-to-open returns starting one bar later. The forecast is a signal, not the quantity the P&L realises.
- A fit failure leaves that refit block flat and is counted in `fit_failures`. An engine needing more history than `lookback` is rejected with 422 (docs/verify/wave4.md D2).
- The `mc_signal` event-mode time estimate (a factor of 5) is a guess (docs/PLAN.md Wave 4).
- Sizing (`fixed`, `vol_target`, `kelly`, `half_kelly`) is causal and clipped to [-1, 1] (`backtest/sizing.py`, `test_backtest_engine.py`). Kelly uses the trailing mean and variance and is flat when the mean is not positive.

---

# 4. Backtest modes (9)

Entry point: `backend/backtest/modes.py` (`run_mode`). Typed per-mode parameters: `MODE_PARAMS` in `backend/api/schemas.py`. Units are ROWS (bars). A TRADE is a maximal run of same-sign non-zero held position. Every configuration evaluated is a trial; trials are kept in a persisted trial matrix for PBO and DSR.

Shared engine: `backtest/engine.py` (vectorised) and `backtest/event.py` (bar loop). Costs: `backtest/costs.py` (commission, slippage, half spread, square-root market impact on `notional`, borrow on shorts, funding for crypto). Parity: `tests/test_backtest_parity.py`; real-data check vectorised minus event equals exactly 0.0 for all 8 strategies (docs/verify/wave4.md, check 1).

| Mode | What it does | What the headline is | Anchor / evidence | Limits |
|---|---|---|---|---|
| `split` | One train/test split (`train_fraction` 0.7) | Test segment only | `test_backtest_modes.py::test_split`; `backtest/splits.py` | Least trustworthy: one OOS window is one draw of luck. The API adds a warning |
| `walk_forward` | Rolling or anchored train windows, selects a config per train set, tests on the next block (`train_bars` 504, `test_bars` 63, `refit_every` 63) | OOS-stitched series, starting at the first test row. Costs are charged where the selected config changes | Selector never sees test rows; a future change leaves past selections unchanged; stitched target equals independent per-config runs | A 16-config noise grid gave PBO mean 0.470 and DSR above 0.95 in 0% of runs (docs/verify/wave4.md, 6e) |
| `purged_kfold` | k folds with purge (`LABEL_SPAN` = 2 rows) and embargo (default 5 rows) | OOS-stitched over every row | Purge and embargo equal a brute force (`test_backtest_splits.py`) | Training uses rows after the test block by design. The default embargo of 5 rows is shorter than some strategies' memory (up to 252 rows) (docs/verify/wave4.md D10) |
| `cpcv` | Combinatorial purged cross-validation (`n_groups` 6, `n_test_groups` 2, so 15 folds and 5 paths) | Backtest path 0 only (one of the paths). Every path's Sharpe goes to the distribution | `test_cpcv_6_2_known_answer` | Path 0 is one draw. Per-fold net return is null. Read the Sharpe distribution and PBO |
| `mc_paths` | Simulates synthetic price paths with an engine and runs the strategy on each (`n_paths` 200, `fit_bars` 1260) | Full-sample run on real data. Distribution of path Sharpes | `test_mc_paths` | Ruin drawdown threshold is a request field `ruin_drawdown` (default 0.5). Only as good as the engine |
| `trade_bootstrap` | `block_bootstrap` (stationary, circular) or `trade_shuffle` of the strategy's returns | Full sample. Bootstrap Sharpe distribution and ruin probability | `test_backtest_resample.py` (shuffle preserves bars, trades and compounding exactly; block mean is unbiased) | `trade_shuffle` keeps the compounded product, so its equity distribution is about order, not level |
| `permutation` | Multiplies fixed positions by a permuted market return series; p = `(1 + #null >= observed) / (1 + n_perm)` | Full sample. Null Sharpe distribution and p-value | p-value formula test; small p with a planted edge, uniform p with none (`test_backtest_modes.py`) | Tests timing against shuffled returns only |
| `stress` | Runs the strategy inside historical stress windows (`backtest/scenarios.py`) that overlap the data | Full sample plus per-window results | `test_backtest_resample.py` scenario tests | Only windows with enough bars for the asset class apply |
| `event` | Bar-by-bar loop, calling the strategy on `frame.iloc[:t+1]` | Full sample | `test_event_equals_vectorised`; exact parity above | Slow. Default stride is 1 (the literal loop). The UI estimates cost first |

Optimiser (`backend/backtest/optimise.py`): grid, random or Optuna TPE search over in-sample rows, then one score on a held-out tail. The last `LABEL_SPAN` rows before the tail are purged. Read-outs: plateau score (median of the best cell's neighbours divided by the best; below 0.5 is a spike), PSR, DSR, MinTRL and PBO from the trial matrix, and an overfit warning. Tests: `test_backtest_optimise.py` (noise grid gives DSR below PSR; a planted edge gives high DSR and a positive OOS value).

---

# 5. Metrics

## Simulation summary (`backend/engines/summary.py`)

Quantile fan, terminal histogram and KDE, expected return, P(up), VaR and CVaR (positive losses), touch probabilities, max-drawdown distribution, convergence points, and per-asset and regime summaries. Tests: `test_engine_summary.py` (hand-computed VaR/CVaR, drawdown known answers, variance-fan known answer). The quantile fan and every statistic use all paths, so the fan p05 and p95 match VaR; only the volatility fan uses a 20,000-path subsample. The convergence standard error assumes independent draws and is approximate with antithetic or QMC sampling (a warning says so). VaR and CVaR describe the model's distribution, not a forecast of a real loss.

## Forecast metrics (`backend/metrics/forecast.py`)

| Metric | Meaning | Anchor (`test_metrics_forecast.py`) |
|---|---|---|
| CRPS (sample, "fair") | Proper score on the whole predictive distribution; lower is better | Equals an O(n^2) brute force (max difference 7e-18) and the Gaussian closed form (docs/verify/wave3.md, check 2) |
| Pinball | Quantile loss per level | Hand values; median pinball is half the MAE |
| PIT and PIT histogram | Calibration: uniform when the model is right; U-shaped when over-confident | Uniform under the true law; ties randomised with a seed |
| Coverage | Share of outcomes inside a central interval (90% and 50%) | Normal interval test |
| Winkler | Interval width plus a miss penalty | Hand value |
| RMSE, MAE, MAPE, directional accuracy | Point errors (the point is the median or the sample mean, see `notes["point"]`) | Hand values |
| Diebold-Mariano | Tests equal predictive accuracy against the random walk, with a HAC long-run variance | HAC equals statsmodels; null p-values uniform; the bandwidth is in ORIGIN units, `ceil(h/step)-1` lags (wrong bandwidth changes p materially, `test_dm_wrong_bandwidth_changes_pvalue_materially`) |

Limits: CRPS and PIT were computed from a 500-sample subsample of each record when this was checked (docs/verify/wave3.md D9). The PIT and coverage standard errors are binomial and small origin counts are noisy (the UI shows ± SE).

## Backtest metrics (`backend/metrics/backtest.py`)

Returns are per-bar simple returns. Undefined values are `None`, never NaN. Families:

| Family | Metrics | Anchor (`test_metrics_backtest.py`) |
|---|---|---|
| Return and risk | CAGR, volatility, Sharpe, Sortino, Calmar, max drawdown and its duration, ulcer index, beta, alpha, skew, kurtosis | Hand values; beta and alpha recovered; moments equal scipy; drawdown from a cumulated equity curve |
| Trades | Win rate, profit factor, expectancy, turnover, exposure, trade count | Hand-built trades; sign flips split trades |
| Costs | Gross and net return, total costs | Known-answer cost formula (`test_backtest_engine.py`) |
| Overfitting | PSR, expected maximum Sharpe, DSR, MinTRL, PBO | Each equals an independent implementation to machine precision (docs/verify/wave4.md); PSR p-values uniform under the null; PBO equals a brute force |

Interpretation notes:

- **PSR** (Bailey and Lopez de Prado 2012) is the probability the true Sharpe exceeds a benchmark, using skew and kurtosis. It does not account for how many things you tried.
- **DSR** (2014) is PSR at the expected maximum Sharpe of `n_trials` tries, so DSR is never above PSR. It needs the variance of the trials' Sharpes. With no variance source it returns None and says why. The logged variance needs at least 5 logged configurations, and logged Sharpes may come from different date ranges, so treat it as rough (docs/verify/wave4.md D7).
- **n_trials.** Requested, logged, and the DSR input (the larger of the two) are different counts. Re-running the same config is not a new trial. In cross-validation modes the headline config counts as a trial (it was tried; docs/verify/wave4.md D9).
- **MinTRL** is the number of bars needed for PSR to reach 95% against a benchmark. If you have fewer bars, the Sharpe is not yet established.
- **PBO** (CSCV) is the probability that the config best in-sample ranks below the median out-of-sample. About 0.5 on pure noise (mean 0.499 and 0.503 over 300 matrices; docs/verify/wave4.md, 6a); 0.005 with a planted strong edge (6b). The UI bands are below 0.2 low, up to 0.5 moderate, above 0.5 likely overfit. It needs a trial matrix with several configs.
- **Headline period** depends on the mode (see the table in section 4). `cpcv` shows path 0 only; read the whole path distribution.
- Sharpe above 3 on a daily equity strategy is a warning sign: check costs, next-bar fills, DSR and PBO.
- **Mark to market.** A position still open on the last bar of a backtest is not closed, so no exit cost is charged and turnover and total costs are slightly understated for strategies that end invested. This is the intended mark-to-market convention, not a bug.
- **Short samples.** CAGR is not reported (null) for fewer than 20 bars or when the compounded growth would overflow. Bar returns below minus 100 percent are clipped with a warning. PBO warns when a block has fewer than 20 rows.
