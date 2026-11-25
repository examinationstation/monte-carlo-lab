"""Glue: data -> backtest.modes.run_mode / backtest.optimise.run_optimise -> BacktestResult /
OptimiseResult (contract rev 5).

Honesty rules: every number comes from code that ran; the trial log (api.store.trials) counts
every configuration ever tried for a symbol+strategy so the deflated Sharpe and PBO can punish
selection; non-finite floats become None. run_mode / run_optimise are imported lazily (they are
built separately); a missing module is a 501 before any run row exists.
"""
from __future__ import annotations

import gzip
import json
import math
import os
import time
from datetime import date
from math import comb, prod
from typing import Any, Callable, Optional

import numpy as np
import pandas as pd
from fastapi import HTTPException

from api import jobs
from api.schemas import (
    MODE_PARAMS, BacktestRequest, BacktestResult, Candles, FoldResult, Metrics,
    OptimiseRequest, OptimiseResult, StressWindow, Surface, TimeSeries, TradeMark,
)
from api.services.simulate import data_info, err_text, load_or_http
from backtest import Cancelled
from backtest.scenarios import SCENARIOS
from backtest.strategies import registry as strategies
from core.align import open_to_open_returns
from core.types import CostModel, ProgressFn, TrialMatrix, periods_per_year
from metrics.backtest import monthly_returns, perf_metrics, pbo_cscv, rolling_sharpe

SYNC_MAX_SECONDS = 30.0
MAX_CANDLES = 5000
MAX_TRADES = 2000
MIN_BARS = 100
ROLLING_WINDOW = 63
TRIALS_SUFFIX = ".backtest_trials.json.gz"

MODE_DESCRIPTIONS = {
    "split": "Single train/test split. Least trustworthy: one lucky split proves nothing.",
    "walk_forward": "Re-select parameters on each train window, trade the next test block; stitched out-of-sample.",
    "purged_kfold": "K-fold with purge + embargo; per-fold selection on the purged train set.",
    "cpcv": "Combinatorial purged CV: many backtest paths, a Sharpe distribution and the probability of overfitting (PBO).",
    "mc_paths": "Fit a simulation engine, run the strategy on synthetic price paths: equity bands, ruin, drawdown quantiles.",
    "trade_bootstrap": "Resample trades or blocks of returns: Sharpe distribution, ruin probability.",
    "permutation": "Null distribution from permuted market returns against the same positions: p-value for the edge.",
    "stress": "Strategy vs benchmark inside historical stress windows.",
    "event": "Bar-by-bar event engine (must equal the vectorised engine); the plain single run.",
}


# ------------------------------------------------------------------ small helpers
def _f(v: Any) -> Optional[float]:
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if math.isfinite(x) else None


def _fl(vals) -> list[float]:
    """Finite floats only (non-finite entries dropped)."""
    out = []
    for v in vals:
        x = _f(v)
        if x is not None:
            out.append(x)
    return out


def _jsonable(v: Any) -> Any:
    if isinstance(v, dict):
        return {str(k): _jsonable(x) for k, x in v.items()}
    if isinstance(v, np.ndarray):
        return _jsonable(v.tolist())
    if isinstance(v, (list, tuple)):
        return [_jsonable(x) for x in v]
    if isinstance(v, (float, np.floating)):
        return _f(v)
    if isinstance(v, np.integer):
        return int(v)
    if isinstance(v, np.bool_):
        return bool(v)
    if isinstance(v, (pd.Timestamp, date)):
        return v.isoformat()
    return v


def _dates(index: pd.Index) -> list[date]:
    return list(pd.DatetimeIndex(index).date)


def _series(s: pd.Series) -> TimeSeries:
    ok = np.isfinite(s.to_numpy(dtype=float))
    s = s[ok]
    return TimeSeries(dates=_dates(s.index), values=[float(x) for x in s.to_numpy()])


def _safe_weights(strategy_name: str):
    try:
        return strategies.get(strategy_name)
    except KeyError as e:
        raise HTTPException(422, str(e).strip("'\"")) from e


# ------------------------------------------------------------------ lazy mode / optimiser import
def _run_mode_fn() -> Callable:
    try:
        from backtest.modes import run_mode
    except ImportError as e:
        raise HTTPException(501, f"backtest modes not implemented yet: {err_text(e)}") from e
    return run_mode


def _run_optimise_fn() -> Callable:
    try:
        from backtest.optimise import run_optimise
    except ImportError as e:
        raise HTTPException(501, f"optimiser not implemented yet: {err_text(e)}") from e
    return run_optimise


# ------------------------------------------------------------------ pre-validation
def check_backtest(req: BacktestRequest):
    """Cheap checks, no data load, no run row: strategy, strategy params, stress scenarios.
    Returns (strategy, validated params). 422 on any problem."""
    strat = _safe_weights(req.strategy)
    try:
        params = strategies.validate_params(strat, req.strategy_params)
    except ValueError as e:
        raise HTTPException(422, err_text(e)) from e
    if req.mode == "stress":
        bad = [s for s in req.mode_params.get("scenarios", []) if s not in SCENARIOS]
        if bad:
            raise HTTPException(422, f"unknown scenario {bad[0]!r}; known: {list(SCENARIOS)}")
    grid = req.mode_params.get("param_grid") or {}
    for k in grid:
        if k not in strat.defaults:
            raise HTTPException(422, f"param_grid key {k!r} is not a {strat.name} parameter; "
                                     f"allowed: {sorted(strat.defaults)}")
    return strat, params


def prepare_backtest(req: BacktestRequest):
    strat, params = check_backtest(req)
    return strat, params, _run_mode_fn()


def check_optimise(req: OptimiseRequest):
    strat = _safe_weights(req.strategy)
    for k in req.space:
        if k not in strat.defaults:
            raise HTTPException(422, f"space key {k!r} is not a {strat.name} parameter; "
                                     f"allowed: {sorted(strat.defaults)}")
    both = sorted(set(req.space) & set(req.strategy_params))
    if both:
        raise HTTPException(422, f"{both[0]!r} is in both space and strategy_params; "
                                 "strategy_params are the base values for keys NOT searched")
    try:
        strategies.validate_params(strat, req.strategy_params)
    except ValueError as e:
        raise HTTPException(422, err_text(e)) from e
    return strat


def prepare_optimise(req: OptimiseRequest):
    return check_optimise(req), _run_optimise_fn()


# ------------------------------------------------------------------ cost estimate (no data load)
def _strategy_factor(name: str) -> float:
    return 25.0 if name == "mc_signal" else 1.0


def _n_bars_guess(req_data) -> tuple[int, int]:
    start, end = req_data.resolved()
    crypto = "/" in req_data.symbol
    ppy = 365 if crypto else 252
    return max(int((end - start).days / 365.25 * ppy), 1), ppy


def _grid_size(grid: dict[str, list], strat) -> int:
    g = grid or strat.space
    return max(int(prod(max(len(v), 1) for v in g.values())), 1) if g else 1


def estimate_backtest(req: BacktestRequest) -> dict[str, Any]:
    """Rough cost with no data load. n_trials_added is what the trial log will grow by."""
    strat, _ = check_backtest(req)
    bars, _ppy = _n_bars_guess(req.data)
    per_run = 0.02 * (bars / 2500.0) * _strategy_factor(req.strategy) + 0.005
    mp = req.mode_params
    mode = req.mode
    n_cfg, est = 0, per_run
    if mode in ("walk_forward", "purged_kfold", "cpcv"):
        n_cfg = _grid_size(mp.get("param_grid") or {}, strat)
        if mode == "walk_forward":
            folds = max(bars - mp["train_bars"], 0) // max(mp["test_bars"], 1) + 1
        elif mode == "purged_kfold":
            folds = mp["n_splits"]
        else:
            folds = comb(mp["n_groups"], mp["n_test_groups"])
        est = n_cfg * (per_run + folds * 0.01) + per_run
    elif mode == "mc_paths":
        est = 1.0 + mp["n_paths"] * max(per_run * mp["horizon"] / max(bars, 1), 0.004)
    elif mode == "trade_bootstrap":
        est = per_run + 0.3 + mp["n_boot"] * bars / 2500.0 * 0.002
    elif mode == "permutation":
        est = per_run + 0.3 + mp["n_perm"] * bars / 2500.0 * 0.002
    elif mode == "event":
        # event engine, stride 1: about 7 s per 2,500 rows for cheap strategies (measured by w4-modes)
        est = per_run + 7.0 * bars / 2500.0 * (5.0 if req.strategy == "mc_signal" else 1.0)
    elif mode == "split":
        est = per_run * 2
    est += 0.2
    return {"mode": mode, "n_bars_est": bars, "n_configs": int(n_cfg),
            "n_trials_added": int(1 + n_cfg), "est_seconds": float(round(est, 3))}


def estimate_optimise(req: OptimiseRequest) -> dict[str, Any]:
    check_optimise(req)
    bars, _ = _n_bars_guess(req.data)
    n = _grid_size(req.space, None) if req.method == "grid" else req.n_iter
    per = 0.02 * (bars / 2500.0) * _strategy_factor(req.strategy) + 0.005
    if req.method == "optuna":
        per += 0.01
    return {"method": req.method, "n_bars_est": bars, "n_configs": int(n),
            "n_trials_added": int(n), "est_seconds": float(round(n * per + 0.2, 3))}


# ------------------------------------------------------------------ persistence of the trial matrix
def trials_path(run_id: str):
    from api import store
    return store.results_dir() / f"{run_id}{TRIALS_SUFFIX}"


def write_trials(run_id: str, tm: TrialMatrix) -> None:
    p = trials_path(run_id)
    p.parent.mkdir(parents=True, exist_ok=True)
    arr = tm.returns.to_numpy(dtype=float)
    payload = {
        "run_id": run_id,
        "index": [d.isoformat() for d in _dates(tm.returns.index)],
        "params": _jsonable(tm.params),
        "returns": _jsonable(arr.T),          # one list per trial column
    }
    tmp = p.with_name(p.name + ".tmp")
    with gzip.open(tmp, "wt", encoding="utf-8") as f:
        json.dump(payload, f, allow_nan=False)
    os.replace(tmp, p)


def read_trials(run_id: str) -> dict[str, Any]:
    p = trials_path(run_id)
    if not p.exists():
        raise HTTPException(404, f"no trial matrix for run {run_id}")
    with gzip.open(p, "rt", encoding="utf-8") as f:
        return json.load(f)


MAX_FULL_CELLS = 2_000_000


def trials_page(run_id: str, offset: int = 0, limit: int = 100, full: bool = False) -> dict[str, Any]:
    """Compact view of a run's persisted trial matrix: params and per-bar Sharpe per column,
    paginated by column. full=True adds the per-bar returns of the page's columns (cell-capped)."""
    p = read_trials(run_id)
    n_cols = len(p["params"])
    n_bars = len(p["index"])
    sel = range(offset, min(offset + limit, n_cols))
    if full and len(sel) * n_bars > MAX_FULL_CELLS:
        raise HTTPException(422, f"full=true would return {len(sel) * n_bars} values; "
                                 f"lower limit (max {MAX_FULL_CELLS // max(n_bars, 1)} columns per page)")
    out: dict[str, Any] = {
        "run_id": run_id, "n_trials": n_cols, "n_bars": n_bars,
        "first": p["index"][0] if n_bars else None, "last": p["index"][-1] if n_bars else None,
        "offset": offset, "limit": limit,
        "params": [p["params"][j] for j in sel],
        "sharpe_bar": [_sharpe_bar(np.array([np.nan if v is None else v for v in p["returns"][j]]))
                       for j in sel],
    }
    if full:
        out["index"] = p["index"]
        out["returns"] = [p["returns"][j] for j in sel]
    return out


# ------------------------------------------------------------------ mapping pieces
def _per_bar_sharpes(M: np.ndarray) -> np.ndarray:
    mu = M.mean(axis=0)
    sd = M.std(axis=0, ddof=1) if M.shape[0] > 1 else np.zeros(M.shape[1])
    out = np.full(M.shape[1], np.nan)
    ok = sd > 1e-12
    out[ok] = mu[ok] / sd[ok]
    return out[np.isfinite(out)]


def params_hash(params: dict, sizing: str = "fixed", sizing_params: Optional[dict] = None) -> tuple[str, str]:
    """Canonical (hash, json) of one configuration: sorted JSON of params + sizing + sizing_params."""
    import hashlib
    canon = json.dumps({"params": _jsonable(params), "sizing": sizing,
                        "sizing_params": _jsonable(sizing_params or {})},
                       sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(canon.encode("utf-8")).hexdigest(), canon


def _sharpe_bar(x: np.ndarray) -> Optional[float]:
    x = np.asarray(x, dtype=float)
    x = x[np.isfinite(x)]
    if x.size < 2:
        return None
    sd = float(x.std(ddof=1))
    return float(x.mean() / sd) if sd > 1e-12 else None


def _log_rows(base: dict, sizing: str, sizing_params: dict, headline: Optional[pd.Series],
              tm: Optional[TrialMatrix]) -> list[tuple[str, str, Optional[float], int]]:
    """One row per distinct config: the headline run plus every TrialMatrix column (its params are
    overlaid on the validated base params). Dict keeps the last entry per hash."""
    rows: dict[str, tuple[str, str, Optional[float], int]] = {}
    if headline is not None:
        h, pj = params_hash(base, sizing, sizing_params)
        rows[h] = (h, pj, _sharpe_bar(headline.to_numpy()), int(len(headline)))
    if tm is not None:
        M = tm.returns.to_numpy(dtype=float)
        for j, p in enumerate(tm.params):
            h, pj = params_hash({**base, **dict(p)}, sizing, sizing_params)
            rows[h] = (h, pj, _sharpe_bar(M[:, j]), int(M.shape[0]))
    return list(rows.values())


MIN_LOGGED_FOR_VARIANCE = 5


def _variance_source(tm: Optional[TrialMatrix], symbol: str, strategy: str, n_trials: int,
                     warns: list[str]) -> tuple[Optional[np.ndarray], bool]:
    """Per-bar Sharpes whose variance feeds the deflated Sharpe. Preferred: this run's trial matrix
    columns (one sample, one frame). Fallback: the logged Sharpes of all distinct configs, only when
    >= 5 exist (they mix frames, date ranges and modes, so the variance is only a rough estimate).
    Returns (sharpes | None, dsr_undefined)."""
    from api import store

    if tm is not None and tm.returns.shape[1] >= 2:
        ts = _per_bar_sharpes(tm.returns.to_numpy(dtype=float))
        if ts.size >= 2:
            return ts, False
    logged = store.trial_sharpes(symbol, strategy)
    if len(logged) >= MIN_LOGGED_FOR_VARIANCE:
        if n_trials > 1:
            warns.append(
                f"Deflated Sharpe uses the variance of {len(logged)} logged per-bar Sharpes for this "
                "symbol and strategy as its trial variance. Caveat: those configs were measured on "
                "different frames, date ranges and modes, so the variance mixes samples and the DSR "
                "is only a rough guide.")
        return np.asarray(logged, dtype=float), False
    if n_trials > 1:
        warns.append(
            f"Deflated Sharpe not computed: {n_trials} trials were declared or logged, but fewer than "
            f"{MIN_LOGGED_FOR_VARIANCE} logged configurations have a Sharpe and this run has no trial "
            "matrix, so the variance across trials is unknown. Run a parameter-selection mode or "
            "more configurations so it can be estimated.")
        return None, True
    return None, False


def _contiguous(idx: np.ndarray) -> list[tuple[int, int]]:
    if idx.size == 0:
        return []
    cuts = np.flatnonzero(np.diff(idx) > 1)
    starts = np.concatenate([[0], cuts + 1])
    ends = np.concatenate([cuts, [idx.size - 1]])
    return [(int(idx[a]), int(idx[b])) for a, b in zip(starts, ends)]


def _folds(mr, frame: pd.DataFrame, main_returns: pd.Series) -> list[FoldResult]:
    index = frame.index
    n = len(index)
    sharpes = list(getattr(mr, "fold_sharpes", []) or [])
    fold_params = getattr(mr, "fold_params", None)
    out: list[FoldResult] = []
    for i, fd in enumerate(mr.folds):
        tr = np.asarray(fd.train_idx, dtype=np.int64)
        te = np.asarray(fd.test_idx, dtype=np.int64)
        tr, te = tr[(tr >= 0) & (tr < n)], te[(te >= 0) & (te < n)]
        if te.size == 0:
            continue
        ranges = [(index[a].date(), index[b].date()) for a, b in _contiguous(tr)]
        net_ret = None
        if not fd.test_groups:          # CPCV folds overlap across paths: no honest per-fold return
            r = main_returns.reindex(index[te])
            if r.notna().all():
                net_ret = _f(float(np.prod(1.0 + r.to_numpy())) - 1.0)
        params = getattr(fd, "params", None)
        if params is None and fold_params is not None and i < len(fold_params):
            params = fold_params[i]
        out.append(FoldResult(
            fold=int(fd.fold),
            train_start=ranges[0][0] if ranges else index[te[0]].date(),
            train_end=ranges[-1][1] if ranges else index[te[0]].date(),
            test_start=index[te[0]].date(), test_end=index[te[-1]].date(),
            train_ranges=ranges, test_groups=[int(g) for g in fd.test_groups],
            params=_jsonable(params or {}),
            sharpe=_f(sharpes[i]) if i < len(sharpes) and sharpes[i] is not None else None,
            net_return=net_ret))
    return out


def _candles(frame: pd.DataFrame, index: pd.Index) -> Optional[Candles]:
    f = frame.reindex(index)[["open", "high", "low", "adj_close"]].astype(float)
    f = f[np.isfinite(f.to_numpy()).all(axis=1)]
    n = len(f)
    if n == 0:
        return None
    k = max(math.ceil(n / MAX_CANDLES), 1)
    o, h, lo, c = (f[col].to_numpy() for col in ("open", "high", "low", "adj_close"))
    starts = np.arange(0, n, k)
    return Candles(
        dates=_dates(f.index[starts]), open=[float(x) for x in o[starts]],
        high=[float(x) for x in np.maximum.reduceat(h, starts)],
        low=[float(x) for x in np.minimum.reduceat(lo, starts)],
        close=[float(x) for x in c[np.minimum(starts + k - 1, n - 1)]])


def _trade_marks(trades: pd.DataFrame, warns: list[str]) -> list[TradeMark]:
    if trades is None or len(trades) == 0:
        return []
    t = trades.reset_index(drop=True)
    if len(t) > MAX_TRADES:
        keep = np.unique(np.linspace(0, len(t) - 1, MAX_TRADES).round().astype(int))
        warns.append(f"{len(t)} trades; showing an evenly spaced {len(keep)} of them")
        t = t.iloc[keep]
    out = []
    for time_, side, qty, price in zip(t["time"], t["side"], t["qty"], t["price"]):
        p, q = _f(price), _f(qty)
        if p is None or q is None:
            continue
        out.append(TradeMark(date=pd.Timestamp(time_).date(), side=side, price=p, qty=q))
    return out


def _monthly(r: pd.Series) -> dict[str, dict[str, float]]:
    out: dict[str, dict[str, float]] = {}
    for key, v in monthly_returns(r).items():
        y, m = key.split("-")
        x = _f(v)
        if x is not None:
            out.setdefault(y, {})[m] = x
    return out


def _stress(items: list[dict[str, Any]]) -> list[StressWindow]:
    out = []
    for d in items:
        d = dict(d)
        for k in ("strategy_return", "benchmark_return", "max_drawdown"):
            d[k] = _f(d.get(k))
        out.append(StressWindow.model_validate(d))
    return out


def _bands(bands: dict[str, Any]) -> tuple[dict[str, list[float]], list[int]]:
    if not bands:
        return {}, []
    out = {k: [float(x) if math.isfinite(float(x)) else float("nan") for x in np.asarray(v, dtype=float)]
           for k, v in bands.items()}
    # NaN is not allowed in the response; replace by carrying the previous finite value (display only)
    for k, v in out.items():
        last = 1.0
        for i, x in enumerate(v):
            if math.isfinite(x):
                last = x
            else:
                v[i] = last
    n = len(next(iter(out.values())))
    return out, list(range(n))


def _benchmark_returns(req: BacktestRequest, pdata, warns: list[str]) -> Optional[pd.Series]:
    if req.benchmark is None:
        return None
    frame = pdata.frame
    sym = req.benchmark
    if sym == "auto":
        sym = "BTC/USD" if pdata.asset_class == "crypto" else "SPY"
    try:
        if sym == pdata.symbol:
            bf = frame
        else:
            start, end = req.data.resolved()
            bpd = load_or_http(sym, start, end, req.data.source)
            bf = bpd.frame
            if bpd.is_sample and not pdata.is_sample:
                warns.append(f"benchmark {sym} is SAMPLE data")
        r = open_to_open_returns(bf)
        return r.reindex(frame.index)
    except Exception as e:  # noqa: BLE001 - a missing benchmark must not sink the run
        warns.append(f"benchmark {sym} unavailable ({type(e).__name__}: {err_text(e)}); continuing without it")
        return None


def _scaled(progress: Optional[ProgressFn], lo: float, hi: float):
    if progress is None:
        return None

    def cb(pct: float, stage: str) -> None:
        progress(lo + (hi - lo) * max(0.0, min(100.0, float(pct))) / 100.0, stage)
    return cb


# ------------------------------------------------------------------ /backtest
def run_backtest(req: BacktestRequest, progress: Optional[ProgressFn] = None,
                 run_id: Optional[str] = None) -> BacktestResult:
    from api import store

    t0 = time.perf_counter()
    run_id = run_id or store.new_run_id()
    strat, params, run_mode = prepare_backtest(req)
    warns: list[str] = []

    start, end = req.data.resolved()
    if progress:
        progress(1.0, "loading data")
    pdata = load_or_http(req.data.symbol, start, end, req.data.source)
    frame = pdata.frame
    ppy = periods_per_year(pdata.asset_class)
    if len(frame) < MIN_BARS:
        raise HTTPException(422, f"only {len(frame)} bars available; need >= {MIN_BARS}. Widen the date range.")
    if req.allow_short and not getattr(strat, "uses_short", False):
        warns.append(f"{strat.name} never goes short; allow_short has no effect")
    bench = _benchmark_returns(req, pdata, warns)
    costs = CostModel(**req.costs.model_dump())
    cancel = lambda: jobs.is_cancelled(run_id)  # noqa: E731

    if progress:
        progress(3.0, "running mode")
    try:
        mr = run_mode(req.mode, frame, strat, params, req.mode_params, costs=costs, sizing=req.sizing,
                      sizing_params=dict(req.sizing_params), allow_short=req.allow_short, ppy=ppy,
                      asset_class=pdata.asset_class, seed=req.seed, benchmark=bench,
                      progress=_scaled(progress, 3.0, 90.0), cancel=cancel)
    except (Cancelled, HTTPException):
        raise
    except ValueError as e:
        raise HTTPException(422, err_text(e)) from e
    if progress:
        progress(91.0, "metrics")

    main = mr.main
    tm = mr.trials
    n_cfg = int(tm.returns.shape[1]) if tm is not None else 0
    logged = store.upsert_trials(
        pdata.symbol, strat.name,
        _log_rows(params, req.sizing, req.sizing_params, main.returns, tm))
    n_trials = max(req.n_trials, logged)

    trial_sharpes, no_var = _variance_source(tm, pdata.symbol, strat.name, n_trials, warns)
    pbo, logits = None, []
    if tm is not None and n_cfg >= 1:
        M = tm.returns.to_numpy(dtype=float)
        if n_cfg >= 2:
            try:
                pbo_v, lg = pbo_cscv(M)
                pbo, logits = _f(pbo_v), _fl(lg)
            except ValueError as e:
                warns.append(f"PBO not computed: {err_text(e)}")
        else:
            warns.append("PBO needs at least 2 trials; only 1 configuration was evaluated")
        write_trials(run_id, tm)

    m = perf_metrics(main.returns, main.gross_returns, main.costs, main.positions, main.trades,
                     ppy, req.risk_free_annual, bench, n_trials=n_trials, trial_sharpes=trial_sharpes)
    m["pbo"] = pbo
    if no_var:
        m["deflated_sharpe"] = None
    m = {k: (_f(v) if isinstance(v, (float, np.floating)) else v) for k, v in m.items()}
    metrics = Metrics(**m)

    net = main.returns
    eq = main.equity
    dd = 1.0 - eq.to_numpy(dtype=float) / np.maximum.accumulate(np.maximum(eq.to_numpy(dtype=float), 1.0))
    window = min(ROLLING_WINDOW, max(len(net) // 2, 2))
    rs = rolling_sharpe(net, window, ppy).dropna()
    bench_eq = None
    if bench is not None:
        b = bench.reindex(net.index)
        if b.notna().any():
            bench_eq = _series((1.0 + b.fillna(0.0)).cumprod())
    bands, band_x = _bands(mr.equity_bands)

    all_warns = list(pdata.warnings) + warns + list(mr.warnings) + list(main.meta.get("warnings", []))
    if main.n_nan_opens and not any("undefined open-to-open" in w for w in all_warns):
        all_warns.append(f"{main.n_nan_opens} bars had an undefined open-to-open return and were treated as flat")
    return BacktestResult(
        run_id=run_id, request=req, data=data_info(pdata), strategy=req.strategy, mode=req.mode,
        metrics=metrics, equity=_series(eq), benchmark_equity=bench_eq,
        drawdown=_series(pd.Series(dd, index=eq.index)), rolling_sharpe=_series(rs),
        monthly_returns=_monthly(net), trades=_trade_marks(main.trades, all_warns),
        candles=_candles(frame, net.index), folds=_folds(mr, frame, net),
        sharpe_distribution=_fl(mr.sharpe_distribution),
        sharpe_distribution_kind=getattr(mr, "sharpe_distribution_kind", "") or "",
        pbo_logits=logits,
        p_value=_f(mr.p_value), ruin_probability=_f(mr.ruin_probability),
        drawdown_quantiles={str(k): x for k, v in mr.drawdown_quantiles.items()
                            if (x := _f(v)) is not None},
        equity_bands=bands, equity_band_x=band_x, stress=_stress(mr.stress),
        n_trials_logged=int(logged), warnings=list(dict.fromkeys(all_warns)),
        runtime_ms=(time.perf_counter() - t0) * 1000.0)


# ------------------------------------------------------------------ /optimise
def run_optimise_request(req: OptimiseRequest, progress: Optional[ProgressFn] = None,
                         run_id: Optional[str] = None) -> OptimiseResult:
    from api import store

    t0 = time.perf_counter()
    run_id = run_id or store.new_run_id()
    strat, run_optimise = prepare_optimise(req)

    start, end = req.data.resolved()
    if progress:
        progress(1.0, "loading data")
    pdata = load_or_http(req.data.symbol, start, end, req.data.source)
    frame = pdata.frame
    ppy = periods_per_year(pdata.asset_class)
    if len(frame) < MIN_BARS:
        raise HTTPException(422, f"only {len(frame)} bars available; need >= {MIN_BARS}. Widen the date range.")
    costs = CostModel(**req.costs.model_dump())
    cancel = lambda: jobs.is_cancelled(run_id)  # noqa: E731
    try:
        out = run_optimise(frame, strat, req.space, req.method, req.n_iter, req.objective,
                           req.oos_fraction, costs=costs, ppy=ppy, asset_class=pdata.asset_class,
                           seed=req.seed, x_param=req.x_param, y_param=req.y_param,
                           progress=_scaled(progress, 3.0, 92.0), cancel=cancel,
                           base_params=dict(req.strategy_params))
    except (Cancelled, HTTPException):
        raise
    except ValueError as e:
        raise HTTPException(422, err_text(e)) from e
    if progress:
        progress(93.0, "persisting")

    warns = list(pdata.warnings) + list(getattr(out, "warnings", []) or [])
    tm = getattr(out, "trial_matrix", None)
    base = strategies.validate_params(strat, req.strategy_params)
    if tm is not None:
        rows = _log_rows(base, "fixed", {}, None, tm)
        write_trials(run_id, tm)
    else:  # no per-bar returns: log the configs without a Sharpe
        rows = []
        for t in out.trials:
            h, pj = params_hash({**base, **dict(t["params"])})
            rows.append((h, pj, None, 0))
    logged = store.upsert_trials(pdata.symbol, strat.name, rows)
    n_trials = max(req.n_trials, logged)

    # PSR / MinTRL / DSR of the BEST config with ITS returns, deflated by every distinct config tried
    best_r = getattr(out, "best_returns", None)
    if best_r is None and tm is not None:
        want = {**base, **dict(out.best_params)}
        for j, p in enumerate(tm.params):
            if {**base, **dict(p)} == want:
                best_r = tm.returns.iloc[:, j]
                break
    psr_v = mintrl = dsr_v = None
    if best_r is not None and len(best_r) > 2:
        ts, no_var = _variance_source(tm, pdata.symbol, strat.name, n_trials, warns)
        r = np.asarray(best_r, dtype=float)
        pm = perf_metrics(r, r, np.zeros_like(r), np.zeros_like(r), None, ppy, 0.0, None,
                          n_trials=n_trials, trial_sharpes=ts)
        psr_v, mintrl = pm["probabilistic_sharpe"], pm["min_track_record_length"]
        dsr_v = None if no_var else pm["deflated_sharpe"]
    else:
        warns.append("Best config's returns unavailable: PSR / MinTRL / DSR not computed")
    pbo, logits = None, []
    if tm is not None:
        if tm.returns.shape[1] >= 2:
            try:
                pbo_v, lg = pbo_cscv(tm.returns.to_numpy(dtype=float))
                pbo, logits = _f(pbo_v), _fl(lg)
            except ValueError as e:
                warns.append(f"PBO not computed: {err_text(e)}")
        else:
            warns.append("PBO needs at least 2 trials")

    trials = [{"params": _jsonable(t["params"]), "value": _f(t.get("value"))} for t in out.trials]
    surface = None
    if out.surface:
        s = out.surface
        surface = Surface(
            x_param=s["x_param"], y_param=s["y_param"],
            xs=[float(x) for x in s["xs"]], ys=[float(y) for y in s["ys"]],
            z=[[_f(v) for v in row] for row in np.asarray(s["z"], dtype=float)])
    if out.overfit_warning:
        warns.append("Overfit warning: the best parameters look like a spike rather than a plateau, "
                     "or they do not hold out of sample. Do not trust the in-sample optimum.")
    return OptimiseResult(
        run_id=run_id, request=req, data=data_info(pdata), trials=trials,
        best_params=_jsonable(out.best_params), best_value=_f(out.best_value),
        oos_value=_f(out.oos_value), surface=surface, plateau_score=_f(out.plateau_score),
        overfit_warning=bool(out.overfit_warning), deflated_sharpe=_f(dsr_v),
        probabilistic_sharpe=_f(psr_v), min_track_record_length=_f(mintrl),
        pbo=pbo, pbo_logits=logits, n_trials=int(n_trials), n_trials_logged=int(logged), warnings=list(dict.fromkeys(warns)),
        runtime_ms=(time.perf_counter() - t0) * 1000.0)


# ------------------------------------------------------------------ catalogues
def describe_modes() -> list[dict[str, Any]]:
    return [{"name": name, "description": MODE_DESCRIPTIONS.get(name, ""),
             "params": cls().model_dump(), "schema": cls.model_json_schema()}
            for name, cls in MODE_PARAMS.items()]


def describe_strategies() -> list[dict[str, Any]]:
    out = []
    for n in strategies.names():
        s = strategies.get(n)
        desc = getattr(s, "description", None) or (type(s).__doc__ or "").strip().split("\n")[0]
        out.append({"name": s.name, "description": desc, "defaults": _jsonable(s.defaults),
                    "space": _jsonable(s.space), "uses_short": bool(s.uses_short)})
    return out


def describe_scenarios() -> list[dict[str, Any]]:
    return [{"name": n, **spec} for n, spec in SCENARIOS.items()]
