"""The nine backtest modes. Entry point: ``run_mode``.

Conventions (see core.types contract rev 5, backtest_brief.md)
* Everything is in ROWS (bars). Returns are per-bar simple net returns.
* Strategy signals for the cross-validation modes (walk_forward, purged_kfold, cpcv) are computed
  ONCE per configuration on the FULL frame and then sliced by fold rows. This is legal because
  every strategy is causal (tests/strategy_conformance.py poison test: positions up to row t never
  depend on later rows), so a signal computed on the full frame equals the signal that would have
  been computed on a truncated frame. Selection on a train set uses the ``select_metric`` over
  that train set's rows ONLY (the net returns of the train rows); test rows are never scored
  during selection.
* A TRADE is a maximal run of same-sign non-zero held position (resample.trade_segments).
* Every configuration evaluated is a trial; ``ModeResult.trials`` holds the per-bar net returns of
  every config over ALL rows (columns in grid order) so PBO (CSCV) and DSR can be computed by the
  caller.
* Headline run ("main"): for walk_forward / purged_kfold the OOS-stitched series. A stitched
  TARGET is built (each test block takes the target of the config selected for that block) and
  ``run_vectorised`` is run ONCE on it, so costs are charged where the selected config changes at
  block boundaries. walk_forward's main starts at the first test row (the first train window is not
  part of it); purged_kfold's covers every row. cpcv: main is backtest path 0 (built the same way)
  and every path's Sharpe goes to ``sharpe_distribution``.
* Selections made per fold are in ``main.meta["selections"]`` (one dict per selection:
  fold, config index, params, rows) and ``main.meta["fold_params"]`` (the last selection per fold).
"""
from __future__ import annotations

import itertools
import math
from typing import Any, Callable, Optional

import numpy as np
import pandas as pd

from backtest import Cancelled
from backtest import resample, scenarios, splits
from backtest.engine import run_strategy, run_vectorised
from backtest.event import run_event
from backtest.strategies import registry
from core.align import open_to_open_returns
from core.types import LABEL_SPAN, BacktestOut, CostModel, Fold, ModeResult, TrialMatrix
from metrics import backtest as _bm

MODES = ("split", "walk_forward", "purged_kfold", "cpcv", "mc_paths", "trade_bootstrap",
         "permutation", "stress", "event")

MAX_CONFIGS = 2000
MC_RUIN_DRAWDOWN = 0.5          # fallback only; mc_paths reads mode_params["ruin_drawdown"] (MCPathsParams)
BAND_MAX_PATHS = 4000           # bootstrap equity bands use at most this many paths (memory)
CHUNK = 1000                    # resampled paths generated per chunk (memory)
BAND_KEYS = {"p05": 0.05, "p25": 0.25, "p50": 0.50, "p75": 0.75, "p95": 0.95}

SPLIT_WARNING = ("Simple train/test split is the least trustworthy mode: one out-of-sample window "
                 "is a single draw of luck, so a good test result proves little. Prefer "
                 "walk-forward, purged k-fold or CPCV, and read PBO / deflated Sharpe.")


# ----------------------------------------------------------------------------- helpers
def _check(cancel: Optional[Callable[[], bool]]) -> None:
    if cancel is not None and cancel():
        raise Cancelled("backtest cancelled")


def _prog(progress, pct: float, stage: str) -> None:
    if progress is not None:
        progress(float(min(max(pct, 0.0), 100.0)), stage)


def _sharpe(r, ppy: int) -> Optional[float]:
    a = np.asarray(r, dtype=float)
    if a.size < 2 or not np.all(np.isfinite(a)):
        return None
    return _bm.sharpe(a, ppy)


def _sharpe_rows(R: np.ndarray, ppy: int) -> np.ndarray:
    """Annualised Sharpe of each row of R (n_paths, T); NaN where the std is 0."""
    mu = R.mean(axis=1)
    sd = R.std(axis=1, ddof=1)
    with np.errstate(invalid="ignore", divide="ignore"):
        s = mu / sd * math.sqrt(ppy)
    return np.where(sd > 1e-15, s, np.nan)


def _score_matrix(R: np.ndarray, metric: str, ppy: int) -> np.ndarray:
    """Score each column of R (m, M) of per-bar net returns; NaN where undefined.
    metric: sharpe | sortino | calmar | cagr (annualised; rf = 0)."""
    R = np.asarray(R, dtype=float)
    if R.ndim == 1:
        R = R[:, None]
    m, M = R.shape
    if m < 2:
        return np.full(M, np.nan)
    mean = R.mean(axis=0)
    if metric == "sharpe":
        sd = R.std(axis=0, ddof=1)
        with np.errstate(invalid="ignore", divide="ignore"):
            out = mean / sd * math.sqrt(ppy)
        return np.where(sd > 1e-15, out, np.nan)
    if metric == "sortino":
        dd = np.sqrt(np.mean(np.minimum(R, 0.0) ** 2, axis=0))
        with np.errstate(invalid="ignore", divide="ignore"):
            out = mean / dd * math.sqrt(ppy)
        return np.where(dd > 1e-15, out, np.nan)
    if metric in ("calmar", "cagr"):
        eq = np.cumprod(1.0 + R, axis=0)
        end = eq[-1]
        years = m / ppy
        with np.errstate(invalid="ignore", divide="ignore", over="ignore"):
            cagr = np.where(end > 0, np.power(np.maximum(end, 1e-300), 1.0 / years) - 1.0, -1.0)
        if metric == "cagr":
            return np.where(np.isfinite(cagr), cagr, np.nan)
        peak = np.maximum.accumulate(np.vstack([np.ones((1, M)), eq]), axis=0)[1:]
        mdd = (1.0 - eq / peak).max(axis=0)
        with np.errstate(invalid="ignore", divide="ignore"):
            out = cagr / mdd
        return np.where(mdd > 1e-12, out, np.nan)
    raise ValueError(f"unknown metric {metric!r}")


def _select_best(R: np.ndarray, idx: np.ndarray, metric: str, ppy: int) -> Optional[int]:
    """Index of the config with the best `metric` over the rows `idx` of R (n, M) ONLY.
    Undefined scores lose; ties go to the first config. None when NO config has a defined
    score (nothing is selected; callers stay flat and warn). (Tests spy on this function.)"""
    sc = _score_matrix(R[np.asarray(idx, dtype=np.int64)], metric, ppy)
    if not np.isfinite(sc).any():
        return None
    sc = np.where(np.isfinite(sc), sc, -np.inf)
    return int(np.argmax(sc))


def _no_selection_warning(folds_none: list[int]) -> str:
    return (f"fold(s) {sorted(set(folds_none))}: no config had a defined train score, so nothing was "
            "selected and the strategy stays flat there (the training window is probably shorter "
            "than the strategy warm-up, or the train returns are all flat)")


def _unique(vals: list[Any]) -> list[Any]:
    out: list[Any] = []
    for v in vals:
        if v not in out:
            out.append(v)
    return out


def expand_grid(grid: dict[str, list[Any]]) -> list[dict[str, Any]]:
    """Cartesian product. Repeated values of one parameter are collapsed (order kept): a repeated
    value is the same configuration, not a new trial."""
    keys = list(grid)
    return [dict(zip(keys, vals)) for vals in itertools.product(*(_unique(list(grid[k])) for k in keys))]


def _strategy(strategy):
    return registry.get(strategy) if isinstance(strategy, str) else strategy


def _configs(strategy, base: dict, param_grid: dict[str, list[Any]]
             ) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[str]]:
    """(grid cells kept, full strategy params per cell, warnings). Unknown grid keys raise;
    cells the strategy rejects (e.g. fast >= slow) are skipped with a warning."""
    grid = dict(param_grid) if param_grid else dict(getattr(strategy, "space", {}) or {})
    unknown = sorted(set(grid) - set(strategy.defaults))
    if unknown:
        raise ValueError(f"param_grid keys {unknown} are not parameters of {strategy.name}; "
                         f"allowed: {sorted(strategy.defaults)}")
    for k, v in grid.items():
        if not v:
            raise ValueError(f"param_grid[{k!r}] is empty")
    cells = expand_grid(grid)
    if len(cells) > MAX_CONFIGS:
        raise ValueError(f"param_grid has {len(cells)} cells; max {MAX_CONFIGS}")
    kept, full, warns, skipped = [], [], [], 0
    for c in cells:
        try:
            full.append(registry.validate_params(strategy, {**base, **c}))
            kept.append(c)
        except ValueError:
            skipped += 1
    if skipped:
        warns.append(f"{skipped} of {len(cells)} grid cells were invalid for {strategy.name} and skipped")
    if not kept:
        raise ValueError("no valid configuration in param_grid")
    return kept, full, warns


class _Trials:
    """Every config's FULL-frame run: net returns R (n, M) and sized targets TG (n, M)."""

    def __init__(self, cells, full, R, TG, frame):
        self.cells, self.full, self.R, self.TG, self.frame = cells, full, R, TG, frame

    def matrix(self) -> TrialMatrix:
        df = pd.DataFrame(self.R, index=self.frame.index, columns=list(range(self.R.shape[1])))
        return TrialMatrix(returns=df, params=[dict(p) for p in self.full])


def _evaluate(frame, strategy, params, mp, *, costs, sizing, sizing_params, allow_short, ppy,
              asset_class, progress, cancel) -> tuple[_Trials, list[str]]:
    base = registry.validate_params(strategy, params)
    cells, full, warns = _configs(strategy, base, mp.get("param_grid") or {})
    n, M = len(frame), len(full)
    R = np.empty((n, M))
    TG = np.empty((n, M))
    for j, p in enumerate(full):
        _check(cancel)
        out = run_strategy(frame, strategy, p, costs, ppy, asset_class, allow_short, sizing, sizing_params)
        R[:, j] = out.returns.to_numpy(dtype=float)
        TG[:, j] = out.target.to_numpy(dtype=float)
        _prog(progress, 5 + 55.0 * (j + 1) / M, f"config {j + 1}/{M}")
    if M == 1:
        warns.append("Only one configuration: nothing was selected, PBO is undefined")
    return _Trials(cells, full, R, TG, frame), warns


def _stitch(frame, TG: np.ndarray, assign: list[tuple[np.ndarray, int]]) -> pd.Series:
    t = np.zeros(len(frame))
    for rows, k in assign:
        if k is not None:                       # None = no selection: stay flat
            t[rows] = TG[rows, k]
    return pd.Series(t, index=frame.index)


def _stitched_run(frame, target, start, *, costs, ppy, asset_class, allow_short) -> BacktestOut:
    return run_vectorised(frame.iloc[start:], target.iloc[start:], costs, ppy, asset_class, allow_short)


def _record(out: BacktestOut, sels: list[dict], folds: list[Fold], trials: _Trials) -> None:
    """Also sets Fold.params = full strategy params of the config selected on that fold's train set
    (walk_forward with several refits per fold: the last selection in the fold)."""
    last: dict[int, dict] = {}
    for s in sels:
        last[s["fold"]] = dict(trials.full[s["config"]]) if s["config"] is not None else {}
    for f in folds:
        f.params = last.get(f.fold, {})
    out.meta["selections"] = sels
    out.meta["fold_params"] = [f.params for f in folds]
    out.meta["n_trials"] = len(trials.full)


# ----------------------------------------------------------------------------- modes
def _split(frame, strategy, params, mp, *, costs, sizing, sizing_params, allow_short, ppy, asset_class,
           progress, cancel) -> ModeResult:
    base = registry.validate_params(strategy, params)
    folds = splits.train_test_split(len(frame), float(mp["train_fraction"]))
    start = int(folds[0].test_idx[0])
    folds[0].params = dict(base)                      # no selection: the request params
    full = run_strategy(frame, strategy, base, costs, ppy, asset_class, allow_short, sizing, sizing_params)
    _check(cancel)
    # signals come from the full frame (causal); the test segment starts flat at its first row
    main = _stitched_run(frame, full.target, start, costs=costs, ppy=ppy, asset_class=asset_class,
                         allow_short=allow_short)
    main.meta.update({"strategy": getattr(strategy, "name", None), "sizing": sizing, "mode": "split",
                      "train_sharpe": _sharpe(full.returns.to_numpy()[folds[0].train_idx], ppy)})
    return ModeResult(main=main, folds=folds, fold_sharpes=[_sharpe(main.returns.to_numpy(), ppy)],
                      warnings=[SPLIT_WARNING])


def _walk_forward(frame, strategy, params, mp, *, costs, sizing, sizing_params, allow_short, ppy,
                  asset_class, progress, cancel) -> ModeResult:
    n = len(frame)
    tr, warns = _evaluate(frame, strategy, params, mp, costs=costs, sizing=sizing,
                          sizing_params=sizing_params, allow_short=allow_short, ppy=ppy,
                          asset_class=asset_class, progress=progress, cancel=cancel)
    train_bars, test_bars = int(mp["train_bars"]), int(mp["test_bars"])
    scheme = mp["scheme"]
    folds = splits.walk_forward(n, train_bars, test_bars, scheme)
    refit = max(1, min(int(mp["refit_every"]), test_bars))
    metric = mp["select_metric"]
    assign: list[tuple[np.ndarray, int]] = []
    sels: list[dict] = []
    none_folds: list[int] = []
    for f in folds:
        a, b = int(f.test_idx[0]), int(f.test_idx[-1])
        for s in range(a, b + 1, refit):
            _check(cancel)
            e = min(s + refit, b + 1)
            lo = 0 if scheme == "anchored" else s - train_bars
            train = np.arange(lo, s - LABEL_SPAN, dtype=np.int64)       # never reaches row s
            k = _select_best(tr.R, train, metric, ppy)
            if k is None:
                none_folds.append(f.fold)
            rows = np.arange(s, e, dtype=np.int64)
            assign.append((rows, k))
            sels.append({"fold": f.fold, "config": k, "params": dict(tr.cells[k]) if k is not None else {},
                         "rows": (s, e)})
        _prog(progress, 60 + 30.0 * (f.fold + 1) / len(folds), f"fold {f.fold + 1}/{len(folds)}")
    start = int(folds[0].test_idx[0])
    target = _stitch(frame, tr.TG, assign)
    main = _stitched_run(frame, target, start, costs=costs, ppy=ppy, asset_class=asset_class,
                         allow_short=allow_short)
    _record(main, sels, folds, tr)
    if none_folds:
        warns.append(_no_selection_warning(none_folds))
    net = main.returns.to_numpy()
    fold_sh = [_sharpe(net[f.test_idx - start], ppy) for f in folds]
    return ModeResult(main=main, folds=folds, fold_sharpes=fold_sh, trials=tr.matrix(), warnings=warns)


def _purged_kfold(frame, strategy, params, mp, *, costs, sizing, sizing_params, allow_short, ppy,
                  asset_class, progress, cancel) -> ModeResult:
    n = len(frame)
    tr, warns = _evaluate(frame, strategy, params, mp, costs=costs, sizing=sizing,
                          sizing_params=sizing_params, allow_short=allow_short, ppy=ppy,
                          asset_class=asset_class, progress=progress, cancel=cancel)
    folds = splits.purged_kfold(n, int(mp["n_splits"]), int(mp["embargo_bars"]))
    metric = mp["select_metric"]
    assign, sels = [], []
    none_folds: list[int] = []
    for f in folds:
        _check(cancel)
        k = _select_best(tr.R, f.train_idx, metric, ppy)
        if k is None:
            none_folds.append(f.fold)
        assign.append((f.test_idx, k))
        sels.append({"fold": f.fold, "config": k, "params": dict(tr.cells[k]) if k is not None else {},
                     "rows": (int(f.test_idx[0]), int(f.test_idx[-1]) + 1)})
        _prog(progress, 60 + 30.0 * (f.fold + 1) / len(folds), f"fold {f.fold + 1}/{len(folds)}")
    target = _stitch(frame, tr.TG, assign)
    main = _stitched_run(frame, target, 0, costs=costs, ppy=ppy, asset_class=asset_class,
                         allow_short=allow_short)
    _record(main, sels, folds, tr)
    if none_folds:
        warns.append(_no_selection_warning(none_folds))
    net = main.returns.to_numpy()
    fold_sh = [_sharpe(net[f.test_idx], ppy) for f in folds]
    return ModeResult(main=main, folds=folds, fold_sharpes=fold_sh, trials=tr.matrix(), warnings=warns)


def _cpcv(frame, strategy, params, mp, *, costs, sizing, sizing_params, allow_short, ppy,
          asset_class, progress, cancel) -> ModeResult:
    n = len(frame)
    tr, warns = _evaluate(frame, strategy, params, mp, costs=costs, sizing=sizing,
                          sizing_params=sizing_params, allow_short=allow_short, ppy=ppy,
                          asset_class=asset_class, progress=progress, cancel=cancel)
    N = int(mp["n_groups"])
    folds, paths = splits.cpcv(n, N, int(mp["n_test_groups"]), int(mp["embargo_bars"]))
    groups = np.array_split(np.arange(n, dtype=np.int64), N)       # same partition as splits.cpcv
    metric = mp["select_metric"]
    chosen: list[Optional[int]] = []
    sels, fold_sh = [], []
    none_folds: list[int] = []
    for f in folds:
        _check(cancel)
        k = _select_best(tr.R, f.train_idx, metric, ppy)
        chosen.append(k)
        if k is None:
            none_folds.append(f.fold)
        sels.append({"fold": f.fold, "config": k, "params": dict(tr.cells[k]) if k is not None else {},
                     "rows": tuple(int(g) for g in f.test_groups)})
        # per-split OOS Sharpe of the SELECTED config's own series on the test rows
        fold_sh.append(_sharpe(tr.R[f.test_idx, k], ppy) if k is not None else None)
        _prog(progress, 60 + 20.0 * (f.fold + 1) / len(folds), f"split {f.fold + 1}/{len(folds)}")
    path_sharpes: list[float] = []
    main = None
    for pi, path in enumerate(paths):
        _check(cancel)
        assign = [(groups[g], chosen[si]) for si, g in path]
        target = _stitch(frame, tr.TG, assign)
        out = _stitched_run(frame, target, 0, costs=costs, ppy=ppy, asset_class=asset_class,
                            allow_short=allow_short)
        if pi == 0:
            main = out
        sh = _sharpe(out.returns.to_numpy(), ppy)
        if sh is not None:
            path_sharpes.append(float(sh))
        _prog(progress, 80 + 18.0 * (pi + 1) / len(paths), f"path {pi + 1}/{len(paths)}")
    _record(main, sels, folds, tr)
    main.meta["n_paths"] = len(paths)
    if none_folds:
        warns.append(_no_selection_warning(none_folds))
    return ModeResult(main=main, folds=folds, fold_sharpes=fold_sh, sharpe_distribution=path_sharpes,
                      sharpe_distribution_kind="cpcv_paths",
                      trials=tr.matrix(), warnings=warns)


def _quantiles(x: np.ndarray, keys=BAND_KEYS, axis=None) -> dict:
    return {k: float(np.quantile(x, q)) for k, q in keys.items()}


def _max_dd_rows(eq: np.ndarray) -> np.ndarray:
    """Max drawdown (positive) of each row of an equity matrix that starts at 1.0."""
    peak = np.maximum.accumulate(eq, axis=1)
    return (1.0 - eq / peak).max(axis=1)


def _equity_bands(eq: np.ndarray) -> dict[str, np.ndarray]:
    q = np.quantile(eq[:BAND_MAX_PATHS], list(BAND_KEYS.values()), axis=0)
    return {k: q[i].astype(float) for i, k in enumerate(BAND_KEYS)}


def _cum_equity(R: np.ndarray) -> np.ndarray:
    """(n, T) per-bar returns -> (n, T+1) equity starting at 1.0 (float64)."""
    eq = np.cumprod(1.0 + R, axis=1)
    return np.hstack([np.ones((R.shape[0], 1)), eq])


def _trade_bootstrap(frame, strategy, params, mp, *, seed, costs, sizing, sizing_params, allow_short, ppy,
                     asset_class, progress, cancel) -> ModeResult:
    base = registry.validate_params(strategy, params)
    out = run_strategy(frame, strategy, base, costs, ppy, asset_class, allow_short, sizing, sizing_params)
    net = out.returns.to_numpy(dtype=float)
    held = out.positions.to_numpy(dtype=float)
    n_boot, method = int(mp["n_boot"]), mp["method"]
    warns: list[str] = []
    if method == "trade_shuffle" and len(resample.trade_segments(held)) <= 1:
        warns.append("Fewer than 2 trades: trade_shuffle cannot reorder anything (all paths equal)")
    n_chunks = math.ceil(n_boot / CHUNK)
    seeds = np.random.SeedSequence(seed).spawn(n_chunks)
    shs, dds, eq_keep = [], [], []
    for c in range(n_chunks):
        _check(cancel)
        m = min(CHUNK, n_boot - c * CHUNK)
        rng = np.random.default_rng(seeds[c])
        if method == "block_bootstrap":
            R = resample.block_bootstrap_returns(net, m, float(mp["block_len"]), rng)
        else:
            R = resample.trade_shuffle(net, held, m, rng)
        eq = _cum_equity(R)
        shs.append(_sharpe_rows(R, ppy))
        dds.append(_max_dd_rows(eq))
        if sum(len(e) for e in eq_keep) < BAND_MAX_PATHS:
            eq_keep.append(eq)
        _prog(progress, 100.0 * (c + 1) / n_chunks, f"bootstrap {c + 1}/{n_chunks}")
    sh = np.concatenate(shs)
    dd = np.concatenate(dds)
    eq_all = np.vstack(eq_keep)
    main = out
    main.meta["mode"] = "trade_bootstrap"
    if method == "trade_shuffle":
        dist, kind = [], ""
        warns.append("Trade-shuffle only reorders trades, so Sharpe is unchanged by construction; it varies "
                     "only path-dependent statistics (drawdown, ruin, equity bands).")
    else:
        dist, kind = [float(x) for x in sh[np.isfinite(sh)]], "bootstrap"
    return ModeResult(
        main=main, sharpe_distribution=dist, sharpe_distribution_kind=kind,
        ruin_probability=float(np.mean(dd >= float(mp["ruin_drawdown"]))),
        drawdown_quantiles=_quantiles(dd), equity_bands=_equity_bands(eq_all), warnings=warns)


def _permutation(frame, strategy, params, mp, *, seed, costs, sizing, sizing_params, allow_short, ppy,
                 asset_class, progress, cancel) -> ModeResult:
    """Null: the SAME held positions times a permuted market-return series (timing destroyed, exposure
    and costs kept; costs depend on positions only, so the observed per-bar costs apply to every null
    path). p = (1 + #(null Sharpe >= observed)) / (1 + n_perm), on NET Sharpe."""
    base = registry.validate_params(strategy, params)
    out = run_strategy(frame, strategy, base, costs, ppy, asset_class, allow_short, sizing, sizing_params)
    net = out.returns.to_numpy(dtype=float)
    held = out.positions.to_numpy(dtype=float)
    cost = out.costs.to_numpy(dtype=float)
    market = open_to_open_returns(frame).to_numpy(dtype=float)
    obs = _sharpe(net, ppy)
    n_perm = int(mp["n_perm"])
    warns: list[str] = []
    if obs is None:
        warns.append("Observed Sharpe is undefined (no variance, e.g. the strategy never trades); no p-value")
        return ModeResult(main=out, warnings=warns)
    n_chunks = math.ceil(n_perm / CHUNK)
    seeds = np.random.SeedSequence(seed).spawn(n_chunks)
    nulls = []
    for c in range(n_chunks):
        _check(cancel)
        m = min(CHUNK, n_perm - c * CHUNK)
        G = resample.permutation_returns(market, held, m, mp["method"], int(mp["block_len"]),
                                         np.random.default_rng(seeds[c]))
        nulls.append(_sharpe_rows(G - cost, ppy))
        _prog(progress, 100.0 * (c + 1) / n_chunks, f"permutation {c + 1}/{n_chunks}")
    null = np.concatenate(nulls)
    ge = int(np.sum(np.where(np.isfinite(null), null >= obs, False)))
    p = (1.0 + ge) / (1.0 + n_perm)
    out.meta["mode"] = "permutation"
    return ModeResult(main=out, p_value=float(p),
                      sharpe_distribution=[float(x) for x in null[np.isfinite(null)]],
                      sharpe_distribution_kind="permutation_null", warnings=warns)


def _mc_paths(frame, strategy, params, mp, *, seed, costs, sizing, sizing_params, allow_short, ppy,
              asset_class, progress, cancel) -> ModeResult:
    """Fit an engine on the last fit_bars rows, simulate n_paths synthetic adj_close paths, run the
    strategy on each. Per path frame: adj_close = close = path, open[t] = adj_close[t-1] (open of the
    first synthetic row = S0), high/low = max/min(open, close), volume NaN. So that indicators have
    their lookback, the last `warmup + 252` REAL rows of the frame precede the synthetic rows (the
    last real row IS the path's column 0); only the synthetic rows' returns are scored. One extra
    synthetic row is appended so all `horizon` open-to-open returns are defined.
    Ruin = path max drawdown >= mode_params["ruin_drawdown"] (default MC_RUIN_DRAWDOWN = 0.5)."""
    from core.types import log_returns
    from engines.registry import get_engine
    base = registry.validate_params(strategy, params)
    engine = get_engine(mp["engine"])
    if getattr(engine, "multi_asset", False):
        raise ValueError(f"engine {mp['engine']!r} is multi-asset and not usable for mc_paths")
    n_paths, horizon, fit_bars = int(mp["n_paths"]), int(mp["horizon"]), int(mp["fit_bars"])
    adj = frame["adj_close"].astype(float)
    hist_fit = adj.iloc[-fit_bars:]
    rets = log_returns(hist_fit)
    rets.attrs["periods_per_year"] = ppy
    fit = engine.fit(rets)
    s0 = float(adj.iloc[-1])
    sim_seed = int(np.random.SeedSequence(seed).generate_state(1)[0])
    _check(cancel)
    sim = engine.simulate(fit, s0, horizon, n_paths, sim_seed)
    paths = np.asarray(sim.paths, dtype=float)
    if paths.shape != (n_paths, horizon + 1):
        raise ValueError(f"engine returned paths of shape {paths.shape}")
    warns = list(fit.warnings) + list(sim.warnings)
    warm = int(strategy.warmup(base))
    H = min(len(frame), warm + 252)
    hist = frame.iloc[-H:]
    freq = "D" if asset_class == "crypto" else "B"
    fut = pd.date_range(hist.index[-1], periods=horizon + 2, freq=freq)[1:]
    idx = hist.index.append(fut)
    h_open, h_high, h_low = (hist[c].to_numpy(float) for c in ("open", "high", "low"))
    h_close, h_adj = hist["close"].to_numpy(float), hist["adj_close"].to_numpy(float)
    h_vol = hist["volume"].to_numpy(float) if "volume" in hist else np.full(H, np.nan)
    nan_tail = np.full(horizon + 1, np.nan)
    R = np.empty((n_paths, horizon))
    for i in range(n_paths):
        _check(cancel)
        p = paths[i]
        o = p[:horizon + 1]                         # open of synthetic row j = path[j]
        c = np.append(p[1:], p[-1])                 # close of synthetic row j = path[j+1]; last row repeats
        df = pd.DataFrame({
            "open": np.concatenate([h_open, o]),
            "high": np.concatenate([h_high, np.maximum(o, c)]),
            "low": np.concatenate([h_low, np.minimum(o, c)]),
            "close": np.concatenate([h_close, c]),
            "adj_close": np.concatenate([h_adj, c]),
            "volume": np.concatenate([h_vol, nan_tail]),
        }, index=idx)
        o_ = run_strategy(df, strategy, base, costs, ppy, asset_class, allow_short, sizing, sizing_params)
        R[i] = o_.returns.to_numpy(dtype=float)[H:H + horizon]
        if (i + 1) % 10 == 0 or i + 1 == n_paths:
            _prog(progress, 100.0 * (i + 1) / n_paths, f"path {i + 1}/{n_paths}")
    eq = _cum_equity(R)
    dd = _max_dd_rows(eq)
    sh = _sharpe_rows(R, ppy)
    main = run_strategy(frame, strategy, base, costs, ppy, asset_class, allow_short, sizing, sizing_params)
    main.meta.update({"mode": "mc_paths", "mc_engine": mp["engine"], "mc_history_rows": H})
    return ModeResult(
        main=main, sharpe_distribution=[float(x) for x in sh[np.isfinite(sh)]],
        sharpe_distribution_kind="mc_paths",
        ruin_probability=float(np.mean(dd >= float(mp.get("ruin_drawdown", MC_RUIN_DRAWDOWN)))),
        drawdown_quantiles=_quantiles(dd), equity_bands=_equity_bands(eq), warnings=warns)


def _stress(frame, strategy, params, mp, *, benchmark, costs, sizing, sizing_params, allow_short, ppy,
            asset_class, progress, cancel) -> ModeResult:
    """Per preset window: the strategy's FULL-frame run sliced to the window (positions entered
    before the window carry in), net returns compounded inside it. benchmark_return: the `benchmark`
    simple-return series if given, else the asset's open-to-open buy & hold."""
    base = registry.validate_params(strategy, params)
    out = run_strategy(frame, strategy, base, costs, ppy, asset_class, allow_short, sizing, sizing_params)
    idx = frame.index
    naive = idx.tz_convert("UTC").tz_localize(None) if idx.tz is not None else idx
    names = list(mp.get("scenarios") or []) or scenarios.overlapping(idx, asset_class)
    bad = [s for s in names if s not in scenarios.SCENARIOS]
    if bad:
        raise ValueError(f"unknown stress scenarios {bad}; known: {list(scenarios.SCENARIOS)}")
    net = out.returns.to_numpy(dtype=float)
    bh = open_to_open_returns(frame)
    bm = None if benchmark is None else benchmark.reindex(idx)
    rows, warns = [], []
    for i, name in enumerate(names):
        _check(cancel)
        spec = scenarios.SCENARIOS[name]
        start = pd.Timestamp(spec["start"])
        end = pd.Timestamp(spec["end"])
        m = np.asarray((naive >= start) & (naive < end + pd.Timedelta(days=1)))
        nb = int(m.sum())
        if nb < scenarios.MIN_ROWS:
            warns.append(f"stress window {name!r} has only {nb} bars in the data and was skipped")
            continue
        w = net[m]
        eq = np.cumprod(1.0 + w)
        if bm is not None:
            b = bm.to_numpy(dtype=float)[m]
            b = b[np.isfinite(b)]
            b_ret = float(np.prod(1.0 + b) - 1.0) if b.size else None
        else:
            b_ret = float(np.prod(1.0 + bh.to_numpy()[m]) - 1.0)
        peak = np.maximum.accumulate(np.concatenate([[1.0], eq]))[1:]
        rows.append({"name": name, "start": start.date(), "end": end.date(),
                     "strategy_return": float(eq[-1] - 1.0), "benchmark_return": b_ret,
                     "max_drawdown": float((1.0 - eq / peak).max()), "n_bars": nb})
        _prog(progress, 100.0 * (i + 1) / len(names), f"stress {name}")
    if not rows:
        warns.append("No stress presets overlap the data")
    out.meta["mode"] = "stress"
    return ModeResult(main=out, stress=rows, warnings=warns)


def _event(frame, strategy, params, mp, *, costs, sizing, sizing_params, allow_short, ppy, asset_class,
           progress, cancel) -> ModeResult:
    base = registry.validate_params(strategy, params)
    _check(cancel)
    out = run_event(frame, strategy, base, costs, ppy, asset_class, allow_short, sizing, sizing_params,
                    stride=1,          # the literal bar-by-bar engine (O(n^2); background job)
                    cancel=cancel, progress=progress)
    out.meta["mode"] = "event"
    return ModeResult(main=out)


# ----------------------------------------------------------------------------- entry point
def run_mode(mode: str, frame: pd.DataFrame, strategy, params: dict, mode_params: dict, *,
             costs: CostModel, sizing: str = "fixed", sizing_params: Optional[dict] = None,
             allow_short: bool = False, ppy: int, asset_class: str, seed: int,
             benchmark: Optional[pd.Series] = None, progress=None, cancel=None) -> ModeResult:
    """Run one backtest mode. `strategy` is a Strategy object (or a registry name); `params` its
    parameters; `mode_params` the validated, default-filled dict of schemas.MODE_PARAMS[mode].
    `benchmark` (stress only): per-bar SIMPLE returns aligned to the frame's index."""
    if mode not in MODES:
        raise ValueError(f"unknown mode {mode!r}; known: {list(MODES)}")
    strat = _strategy(strategy)
    common = dict(costs=costs, sizing=sizing, sizing_params=sizing_params, allow_short=allow_short,
                  ppy=ppy, asset_class=asset_class, progress=progress, cancel=cancel)
    mp = dict(mode_params or {})
    _check(cancel)
    if mode == "split":
        return _split(frame, strat, params, mp, **common)
    if mode == "walk_forward":
        return _walk_forward(frame, strat, params, mp, **common)
    if mode == "purged_kfold":
        return _purged_kfold(frame, strat, params, mp, **common)
    if mode == "cpcv":
        return _cpcv(frame, strat, params, mp, **common)
    if mode == "mc_paths":
        return _mc_paths(frame, strat, params, mp, seed=seed, **common)
    if mode == "trade_bootstrap":
        return _trade_bootstrap(frame, strat, params, mp, seed=seed, **common)
    if mode == "permutation":
        return _permutation(frame, strat, params, mp, seed=seed, **common)
    if mode == "stress":
        return _stress(frame, strat, params, mp, benchmark=benchmark, **common)
    return _event(frame, strat, params, mp, **common)
