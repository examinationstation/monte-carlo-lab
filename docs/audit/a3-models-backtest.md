# Models, backtest and strategy plugins audit (a3-models-backtest)

Scope: `backend/models/**`, `backend/backtest/**`, `backend/strategies_user/**`. I also read `metrics/backtest.py`, `metrics/forecast.py` and the callers in `api/services/{backtest,forecast}.py`, because DSR, PSR, PBO and DM live there. Probe scripts are in the session scratchpad (`p1.py` to `p8.py`). No repo file was edited.

## Findings

| ID | Severity | Status | File:line | What breaks (one sentence) | Repro / evidence | Smallest fix |
|----|----------|--------|-----------|----------------------------|------------------|--------------|
| A3-01 | Moderate | CONFIRMED | `backtest/optimise.py:228-240, 262-268` (random loop, optuna `obj`); consumed by `api/services/backtest.py:349-351` and `metrics/backtest.py` (`n_trials = max(n_trials, ts.size)`) | Random and optuna re-evaluate identical configs (integer ranges) and each repeat counts as a new trial, so the DSR trial count is inflated and the cross-trial Sharpe variance is understated. LESSONS (Wave 4) already names this exact failure. | `p4.py`: space `{fast:[5,9], slow:[30,34]}`, n_iter=60. random gives n_trials(M)=60 but 24 distinct configs. optuna gives M=60 but 21 distinct. The served DSR takes `ts.size` (60) as the trial count. | Cache `params -> column` in `run_optimise` and do not append a duplicate (optuna: return the cached value). Then M is the number of distinct configs. |
| A3-02 | Moderate | CONFIRMED | `api/schemas.py:47` (`StrategyName` Literal), used at 426, 542, 572; loader at `backtest/strategies/registry.py` | User plugins are loaded and listed by the registry (`/backtest/strategies` uses `names()`), but any request naming one is rejected with 422, so plugins can never be run. | `p8.py`: a valid plugin `shift_leak` is registered, then `BacktestRequest(strategy="shift_leak")` fails with `Input should be 'buy_hold', 'sma_cross', ...`. | Make `strategy: str` and validate against `registry.names()` in a validator. |
| A3-03 | Moderate | CONFIRMED | `metrics/backtest.py:pbo_cscv` (called from `api/services/backtest.py:567, 683`) | PBO builds `(12870 combos x N)` float64 arrays for the default 16 splits. Peak memory scales as about 1 MB per trial column. Schemas allow 2000 configs in walk-forward, purged k-fold and CPCV, and 5000 grid cells in the optimiser. | `p3.py`: `T=1500, N=2000` takes 4.0 s and peaks at 2090 MB (tracemalloc). N=5000 extrapolates to about 5.2 GB, which can OOM or MemoryError a local run. | Process `combos` in chunks of about 500, or subsample at most 500 trial columns, and add a warning when subsampled. |
| A3-04 | Moderate | CONFIRMED | `backtest/modes.py:120-125` (`_select_best`) used at 257, 283, 311 | When every config's train score is undefined (all-flat train window, e.g. `train_bars` smaller than the slowest warm-up, or fewer than 2 rows), all scores become -inf and `argmax` silently picks config 0. No warning is raised and the result is presented as a selection. | `p3.py`: walk-forward, `train_bars=60`, grid `slow in [100,150]`: the first folds select config 0, with `warnings == []`. | In `_select_best` return None when no score is finite. Fall back to flat for that block and append a warning ("fold N: no config had a defined train score"). |
| A3-05 | Moderate | CONFIRMED | `backtest/strategies/registry.py:34-50` | The loader catches only `Exception`. A plugin whose import raises `SystemExit` or `KeyboardInterrupt` escapes `_load_user` and `_all()`. The first call to `names()` or `get()` (any backtest request, or the strategy list) then raises `SystemExit` in the server worker. | `p7.py` with a plugin containing `raise SystemExit(3)`: `loader escaped with SystemExit 3`. | `except BaseException as exc: if isinstance(exc, (KeyboardInterrupt,)): raise`, or at least also catch `SystemExit`. Cache the failure so the scan is not retried on every call. |
| A3-06 | Moderate | CONFIRMED | `backtest/strategies/registry.py` (`validate_params` / `get`), `backtest/engine.py:sized_target` | Plugin strategies get no causality check. A plugin with `pct_change().shift(-1)` runs, gets the same fills and costs, and reports an absurd Sharpe with no warning. The built-ins are protected only by the test-suite poison test. | `p8.py`: `shift_leak` plugin gives Sharpe 10.32 at zero costs, `meta.warnings == []`. | On first use of a plugin, run a cheap poison check (`positions(frame.iloc[:k])[k-1] == positions(frame)[k-1]` on 3 cut points). Add a warning to `meta` on mismatch, or refuse. |
| A3-07 | Minor | CONFIRMED | `backtest/strategies/registry.py:34-37` | Plugins are executed with `exec_module` but the module is never put in `sys.modules`. A plugin that uses `@dataclass` together with `from __future__ import annotations` (or anything else that looks itself up in `sys.modules`) fails to load, and the cause is only a log warning. | `p7.py`: `skipping user strategy dc_plugin.py: 'NoneType' object has no attribute '__dict__'`. | `sys.modules[spec.name] = mod` before `exec_module`, and remove it again on failure. |
| A3-08 | Minor | CONFIRMED | `models/evaluate.py:select_origins` with `models/classical.py:_log_price` | The first allowed origin has exactly `min_obs` rows, but ARIMA and ETS need `min_obs + 1` rows (`len(p) < min_obs + 1`). Calling `rolling_origin` directly at a holdout that starts at row `min_obs - 1` raises for the whole model. The forecast service avoids it with `need = holdout + max(min_obs)`, so only direct callers and the ensemble's internal calibration on short frames are exposed. | `p1.py`: 300 rows, holdout 120, h=5: `ValueError need >= 250 observations, got 249 returns` for arima and ets. | Use `_log_price(frame, min_obs - 1, window)`, or set `min_obs = 251` in ARIMA and ETS. |
| A3-09 | Minor | CONFIRMED | `metrics/backtest.py` (`eq_end ** (1.0 / years)`) | CAGR uses a Python float power, which raises `OverflowError` instead of returning None when the compounded return is astronomically large on a very short sample. | `p3.py`: `perf_metrics([1000.0], ...)` gives `OverflowError (34, 'Result too large')`. Pathological input, but it is a crash instead of a None. | Use `np.power` with `errstate`, or wrap in try/except and return None. |
| A3-10 | Minor | CONFIRMED | `metrics/backtest.py:pbo_cscv` | PBO accepts blocks of 2 rows (`T // 16 >= 2`) and returns a number with no warning. On pure noise the result is arbitrary. | `p3.py`: `T=40, N=3` gives PBO 0.97, and `T=32, N=5` gives 0.34, both with 12870 logits. | Require `m >= 20` rows per block, or reduce `n_splits` automatically, and warn when it is reduced. |
| A3-11 | Minor | SUSPECTED (code trace) | `models/evaluate.py:rolling_origin` (no cancel hook), `models/deep.py:_train`, `metrics/backtest.py:pbo_cscv`, `models/ensemble.py` | Cancellation is only observed in the progress callback, which fires every `len(origins)//50` origins. With more than 50 origins and a deep model (about 2 s per origin) the wait is `every x 2 s`. A single deep fit, an ensemble calibration (about 15 s) and `pbo_cscv` (4 s at N=2000) cannot be interrupted at all. | Not measured. Code trace only. | Add an optional `cancel` callable to `rolling_origin` and `_train` (poll once per epoch). Poll between combo chunks in PBO. |
| A3-12 | Minor | SUSPECTED (code trace) | `api/services/forecast.py:307` | The work plan counts origins with `select_origins(..., min_obs[n])` and no `horizon`, whereas `rolling_origin` passes the horizon. The progress bar maths is off by up to `horizon - 1` origins per model. Progress only, no wrong numbers. | Trace. | Pass `req.horizon_days` (or whichever field holds the horizon) as `horizon`. |
| A3-13 | Minor | SUSPECTED (by design?) | `backtest/engine.py:run_vectorised` | A position still held on the last bar is never liquidated, so the exit cost is not charged. `turnover` and `total_costs` are slightly understated for strategies that end invested. The `perf_metrics` docstring documents the same gap for trade statistics, so it looks known. | Trace. | Optionally charge a closing cost on the final bar, or add a note to the UI. |

## Checked and fine

- **Lookahead, backtest.**
  - Fill timing (`core.align`) holds: held[t] = target[t-1], earning open[t] to open[t+1].
  - Walk-forward poison test (`p3.py`): I replaced all rows from row 900 with random-walk noise. The first changed net return was at row 910, and the selections for every block ending before row 898 were identical.
  - All 7 built-in strategies are causal (prefix versus full-frame equality at 19 cut points each).
  - Event engine versus vectorised parity: 0.0 max difference for fixed, vol_target and kelly sizing (stride 7).
- **Splits.**
  - `purged_train_idx` purges `[a - span, b]` and embargoes `(b, b + embargo]`; `LABEL_SPAN = 2` is consistent with the open-to-open P&L.
  - The walk-forward train window ends at `s - span`.
  - CPCV path assembly (`occ[g][p]`) is correct. Folds are capped at C(n, k) <= 500 by the schema.
  - Purged k-fold selection on both sides of a test block is standard CV, not a leak.
- **Costs.**
  - Trade cost is charged on the bar where `held` changes (the open of that bar).
  - ADV is strictly causal: `shift(1)` of a 20-row mean.
  - Market impact units (|d| times notional over ADV) are dimensionally consistent.
  - Borrow cost applies to short exposure only, and funding applies to crypto only.
- **Metrics on degenerate input.**
  - Constant price series and never-trading strategies: no NaN, no inf, Sharpe is None, drawdown is 0.
  - 1, 2 and 3 bar series are handled.
  - Sharpe annualisation (sqrt(ppy), ddof=1) is identical in `metrics.sharpe`, `_score_matrix`, `_sharpe_rows` and the PBO.
- **Permutation test.**
  - The p-value is `(1 + #(null >= obs)) / (1 + n_perm)`, which is correct (no off-by-one).
  - The null uses the same net Sharpe definition and the observed costs.
  - For an always-long strategy the null varies only through the first (flat) bar, giving p about 0.57. That is expected, not a bug.
- **Determinism.**
  - `trade_bootstrap`, `permutation` and `mc_paths`: same seed gives equal output, a different seed gives different output.
  - Deep models are bit-identical across two fits.
  - There are no global `np.random` calls in `models/` or `backtest/`.
  - Chunk seeds use `SeedSequence.spawn`.
- **Deep models.**
  - Window purge is correct: the gap of `h` rows between fit and validation is asserted, and standardisation uses the fit part only.
  - With `min_obs=400`, h=20 and h=60 train and warn (`short training set`), and h=5 trains at 420 rows. 399 rows gives a clear ValueError. Constant prices give a clear ValueError.
- **Scoring.**
  - CRPS (fair ensemble), randomized PIT, pinball, Winkler and the DM with HLN correction and lag `h-1` (sign convention documented) match the stated formulas.
  - Conformal calibration only uses outcomes known at the origin (`j + k <= i`), `qhat` has the right finite-sample index, and the warp keeps quantiles and samples consistent.
  - ML features and `make_supervised` follow the purge rule; the self-calibration holdout leaves an `h` row gap.
- **Optimiser.**
  - The IS/OOS split purges `LABEL_SPAN` rows.
  - Cancel works in grid, random and optuna (probe: `Cancelled` raised from inside the optuna objective).
  - PSR, DSR and MinTRL formulas match Bailey and Lopez de Prado (per-bar units, non-excess kurtosis).
- **Cancellation inside backtest modes.** Polled per config, per path, per chunk, per fold and per bar (event). `permutation` and `trade_bootstrap` poll once per 1000 draws.
- **Plugin trust boundary.**
  - There is no HTTP route that writes into `strategies_user/`; only a file dropped on disk is loaded.
  - Plugins cannot shadow built-in names.
  - Import errors of normal exceptions are contained and logged.

## Needs the user's attention

- User plugins run unsandboxed, in-process, with full file system and network access, at the first registry call. That is acceptable for a local single-user app, but only drop code in `backend/strategies_user/` that you trust. Fixing A3-02 would be what makes this surface reachable from the API, so decide whether the HTTP layer should be allowed to run them.
- PBO memory (A3-03) depends on how many configs the user submits. Until it is fixed, keep optimiser grids and `param_grid` well below about 2000 cells on an 8 GB machine.
- A3-01 and A3-04 change statistical output (DSR values, selected configs). Existing saved runs in the run store will not match after the fix, which is expected.
