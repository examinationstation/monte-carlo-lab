# Backtest builder brief (Wave 4): common part

Project: Omega Monte Carlo Lab. A local research app (not investment advice, never trades). This wave adds the overfitting-aware backtesting suite (master prompt §6). **The point is honesty: most strategies will not survive purged CV, deflation and PBO. The app must say so. Never tune anything to look good.**

## Read first
- `agents/builder.md`, `CLAUDE.md` ("No invented numbers", "No lookahead", ppy, seeds, Windows rules)
- `backend/core/types.py` **contract rev 5**: `LABEL_SPAN`, the `Strategy` protocol, `CostModel` (its docstring is the cost formula), `BacktestOut`, `Fold`, `TrialMatrix`, `ModeResult`
- `backend/core/align.py`: `next_bar`, `open_to_open_returns`, `nan_open_count`, `strategy_gross_returns`
- `backend/api/schemas.py`: `MODE_PARAMS` and the per-mode params classes, `BacktestRequest`, `Metrics`, `FoldResult`, `StressWindow`, `BacktestResult`, `OptimiseRequest`/`OptimiseResult`
- `docs/plans/wave4.json` for who owns what, and `docs/verify/wave3.md` §5 (Wave 4 risks)

## Timing convention (non-negotiable)
- Target `p[t]` is decided with data up to the CLOSE of row t.
- It executes at the OPEN of row t+1: `held = next_bar(p)`.
- It earns `r_oo[t] = open[t+1]/open[t] - 1` on the row where it's held.
- Gross P&L comes from `core.align.strategy_gross_returns`. Never re-implement the shift.
- Prices: `open/high/low/adj_close` are adjusted. Signals use `adj_close` (or OHLC); P&L uses `open`.
- Per-bar simple returns. `equity = cumprod(1 + net)`.
- Annualise with the explicit `ppy` argument (252 equity, 365 crypto). **Never** read `attrs` or `ppy_of`.

## Fixed interfaces (other builders code against these; don't change them)
```python
# backtest/engine.py
run_vectorised(frame, target: pd.Series, costs: CostModel, ppy: int, asset_class: str,
               allow_short: bool = False) -> BacktestOut
run_strategy(frame, strategy, params, costs, ppy, asset_class, allow_short=False,
             sizing="fixed", sizing_params=None) -> BacktestOut
    # strategy.positions -> sizing.apply_sizing -> run_vectorised
# backtest/event.py
run_event(frame, strategy, params, costs, ppy, asset_class, allow_short=False,
          sizing="fixed", sizing_params=None) -> BacktestOut
    # a bar loop that calls strategy.positions(frame.iloc[:t+1]) (or an incremental equivalent)
    # and must equal run_strategy to 1e-12
# backtest/sizing.py
apply_sizing(frame, target, sizing, sizing_params, ppy) -> pd.Series    # causal, in [-1, 1]
# backtest/costs.py
bar_costs(frame, held: pd.Series, costs: CostModel, ppy, asset_class) -> pd.Series   # >= 0
# backtest/strategies/registry.py
get(name) -> Strategy; names() -> list[str]; validate_params(strategy, params) -> dict
    # validate_params fills defaults; an unknown key raises ValueError
# backtest/splits.py   (row positions; LABEL_SPAN purge; embargo after each test block)
train_test_split(n, train_fraction) -> list[Fold]
walk_forward(n, train_bars, test_bars, scheme) -> list[Fold]
purged_kfold(n, n_splits, embargo, span=LABEL_SPAN) -> list[Fold]
cpcv(n, n_groups, n_test_groups, embargo, span=LABEL_SPAN) -> tuple[list[Fold], list[list[tuple[int, int]]]]
    # second item: for each backtest path, the (split index, group) pairs that form it;
    # n_paths = C(N-1, k-1)
purged_train_idx(n, test_idx, embargo, span=LABEL_SPAN) -> np.ndarray
# backtest/resample.py
block_bootstrap_returns(returns: np.ndarray, n_boot, block_len, rng) -> np.ndarray   # (n_boot, T)
trade_shuffle(returns, positions, n_boot, rng) -> np.ndarray   # reorder whole trades' returns
permutation_returns(market_r, held, n_perm, method, block_len, rng) -> np.ndarray   # null strategy P&L (n_perm, T)
# backtest/scenarios.py
SCENARIOS: dict[str, dict]   # name -> {"start", "end", "asset_class": "equity"|"crypto"|"any", "label"}
overlapping(index, asset_class) -> list[str]
# metrics/backtest.py   (own __all__; metrics/__init__.py re-exports it)
perf_metrics(net, gross, costs, held, trades, ppy, rf_annual=0.0, benchmark=None,
             n_trials=1, trial_sharpes=None) -> dict   # keys == schemas.Metrics fields
sharpe(r, ppy, rf_annual=0.0) -> float|None            # annualised
psr(sr_bar, n, skew, kurt, sr_star_bar=0.0) -> float   # per-bar SR, non-excess kurtosis
expected_max_sharpe(n_trials, var_sr_bar) -> float     # per-bar units (Bailey & Lopez de Prado 2014)
dsr(sr_bar, n, skew, kurt, n_trials, var_sr_bar) -> float
min_track_record_length(sr_bar, skew, kurt, sr_star_bar=0.0, alpha=0.05) -> float   # bars
pbo_cscv(M: np.ndarray, n_splits=16, metric="sharpe") -> tuple[float, np.ndarray]    # (pbo, logits)
drawdown(equity) -> pd.Series; rolling_sharpe(r, window, ppy) -> pd.Series; monthly_returns(r) -> dict
# backtest/modes.py
run_mode(mode, frame, strategy, params, mode_params, *, costs, sizing, sizing_params, allow_short,
         ppy, asset_class, seed, benchmark=None, progress=None, cancel=None) -> ModeResult
# backtest/optimise.py
run_optimise(frame, strategy, space, method, n_iter, objective, oos_fraction, *, costs, ppy,
             asset_class, seed, x_param=None, y_param=None, progress=None, cancel=None) -> OptimiseOut
```
- `progress(pct, stage)` is optional.
- `cancel()` returns True when the user cancelled. Long loops check it at least once a second and raise `backtest.Cancelled` (an Exception subclass defined in `backtest/__init__.py`).

## Rules
- Edit only your owned files (wave4.json). Don't touch `core/`, `schemas.py`, or other builders' files. If you need a change there, stop and report it.
- Windows PowerShell 5.1 (no `&&`). Run `backend\.venv\Scripts\python.exe` from `backend/`. Write files with the Write/Edit tools only (no BOMs). No package installs.
  - Installed: numpy, pandas 3.1, scipy, statsmodels, optuna, numba, threadpoolctl.
  - Check real library APIs with `help()` or the source; don't recall them.
- Randomness: `np.random.default_rng(seed)` only; spawn children with `SeedSequence`. Results are deterministic for a seed.
- No lookahead, anywhere. Every strategy passes the poison test (`tests/strategy_conformance.py`).
- Tests:
  - Known-answer tests use an INDEPENDENT anchor: a closed form, a published worked example, a brute-force re-implementation, or a simulation from a known DGP. Never the implementation's own formula.
  - Tolerances are SE-justified, in a comment.
  - Mark tests over ~20 s `@pytest.mark.slow`; network tests `@pytest.mark.network`. Fast tests must not touch the network: use synthetic frames (a GBM price frame with open = previous adj_close times noise works).
- Units lesson from Wave 3: for any dependence correction (purge span, embargo, HAC lag, block length), ask "in units of what index?" Here it's always ROWS.
- Performance: a vectorised run over 2,500 rows takes ≤ 20 ms. Log the real numbers.

## Return (per builder.md)
- Result: functions and signatures.
- Verified: real test output, anchors and errors, perf.
- Doubts.
