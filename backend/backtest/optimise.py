"""Parameter optimiser with an overfitting-aware read-out.

run_optimise sweeps a parameter space (grid / random / optuna TPE) over the IN-SAMPLE rows
[0, is_end) of the frame and scores the best configuration once on the held-out tail.

* Signals are computed once per config on the FULL frame (causal by conformance) and the per-bar
  net returns sliced: in-sample rows are [0, n - n_oos - LABEL_SPAN) (the last LABEL_SPAN rows before
  the tail are purged, because the P&L of those rows reaches into the tail's prices); the tail is
  [n - n_oos, n) with n_oos = round(oos_fraction * n). oos_fraction = 0 -> no held-out score.
* Every config evaluated is a trial. ``trial_matrix`` holds each config's per-bar net returns over
  ALL rows (columns in trial order) so PBO can be computed by the caller.
* deflated_sharpe: DSR (Bailey & Lopez de Prado 2014) of the best config on the in-sample rows with
  n_trials = number of trials and the variance of the trials' per-bar Sharpes.
  ``probabilistic_sharpe`` is the matching PSR (vs 0); DSR <= PSR always.
* objective "deflated_sharpe": random/optuna are GUIDED by the annualised Sharpe (the DSR of a trial
  needs all trials); every trial is then re-scored by DSR and the best is chosen by DSR.
  oos_value for this objective is the PSR (vs 0) of the best config on the tail (one trial, so
  nothing to deflate).
* surface: z[y][x] = best objective over the hidden parameters ("projection") at each (x, y) cell.
  grid: cells are the parameter values; random/optuna: the two parameters are cut into <= 10 bins
  each (centres in xs/ys), z = best trial in the bin (None when empty). One-parameter spaces have
  no surface (surface = None) but plateau_score still uses the 1-D neighbours.
* plateau_score: median over the best cell's radius-1 neighbours (<= 8 on a 2-D surface; edges use
  the neighbours that exist and are defined) of objective / best; None if best <= 0 or no neighbour.
* overfit_warning: plateau_score < 0.5 (a spike), or the held-out value < 0 while the in-sample best
  > 0 (for deflated_sharpe the Sharpe sign is used).
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any, Callable, Optional

import numpy as np
import pandas as pd

from backtest import Cancelled
from backtest.engine import run_strategy
from backtest.modes import _score_matrix, expand_grid
from backtest.strategies import registry
from core.types import LABEL_SPAN, CostModel, TrialMatrix
from metrics import backtest as _bm

OBJECTIVES = ("sharpe", "sortino", "calmar", "cagr", "deflated_sharpe")
METHODS = ("grid", "random", "optuna")
MAX_BINS = 10
PLATEAU_SPIKE = 0.5
MIN_IS_ROWS = 20


@dataclass
class OptimiseOut:
    trials: list[dict[str, Any]]            # [{"params": {...}, "value": float | None}]
    best_params: dict[str, Any]
    best_value: Optional[float]             # in-sample objective of the best config
    oos_value: Optional[float]              # same objective on the held-out tail (None if oos_fraction=0)
    surface: Optional[dict[str, Any]]       # {x_param, y_param, xs, ys, z[y][x]} or None
    plateau_score: Optional[float]
    overfit_warning: bool
    deflated_sharpe: Optional[float]        # DSR of the best config (in-sample), None if undefined
    probabilistic_sharpe: Optional[float]   # PSR (vs 0) of the best config (in-sample)
    trial_matrix: TrialMatrix
    n_trials: int = 0
    warnings: list[str] = field(default_factory=list)
    best_returns: Optional[pd.Series] = None   # best config's net returns over the in-sample rows
    oos_returns: Optional[pd.Series] = None    # its net returns on the held-out tail (None if oos_fraction=0)


# ----------------------------------------------------------------------------- pure helpers
def plateau_score(z: np.ndarray) -> Optional[float]:
    """Median over the best cell's radius-1 neighbours of z / best. z is 2-D, NaN = undefined."""
    z = np.asarray(z, dtype=float)
    if z.ndim == 1:
        z = z[None, :]
    if z.size == 0 or not np.isfinite(z).any():
        return None
    best = float(np.nanmax(z))
    if best <= 0:
        return None
    iy, ix = np.unravel_index(int(np.nanargmax(z)), z.shape)
    ratios = []
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if dy == 0 and dx == 0:
                continue
            y, x = iy + dy, ix + dx
            if 0 <= y < z.shape[0] and 0 <= x < z.shape[1] and np.isfinite(z[y, x]):
                ratios.append(z[y, x] / best)
    if not ratios:
        return None
    return float(np.median(ratios))


def _py(v: Any) -> Any:
    if isinstance(v, np.generic):
        return v.item()
    return v


def _moments(R: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """(skew, non-excess kurtosis) per column, population moments; NaN where variance is 0."""
    d = R - R.mean(axis=0)
    m2 = np.mean(d * d, axis=0)
    with np.errstate(invalid="ignore", divide="ignore"):
        skew = np.mean(d ** 3, axis=0) / m2 ** 1.5
        kurt = np.mean(d ** 4, axis=0) / (m2 * m2)
    ok = m2 > 1e-300
    return np.where(ok, skew, np.nan), np.where(ok, kurt, np.nan)


def _sr_bar(R: np.ndarray) -> np.ndarray:
    sd = R.std(axis=0, ddof=1)
    with np.errstate(invalid="ignore", divide="ignore"):
        s = R.mean(axis=0) / sd
    return np.where(sd > 1e-15, s, np.nan)


def _psr_dsr(R: np.ndarray, n_trials: int, var_sr: Optional[float]) -> tuple[np.ndarray, np.ndarray]:
    """(PSR vs 0, DSR) per column of R, NaN where undefined."""
    n = R.shape[0]
    sr = _sr_bar(R)
    sk, ku = _moments(R)
    ok = np.isfinite(sr) & np.isfinite(sk) & np.isfinite(ku)
    p = np.full(R.shape[1], np.nan)
    d = np.full(R.shape[1], np.nan)
    if ok.any():
        p[ok] = np.asarray(_bm.psr(sr[ok], n, sk[ok], ku[ok], 0.0), dtype=float)
        d[ok] = np.asarray(_bm.dsr(sr[ok], n, sk[ok], ku[ok], n_trials, var_sr), dtype=float)
    return p, d


def _opt(x: float) -> Optional[float]:
    return float(x) if np.isfinite(x) else None


# ----------------------------------------------------------------------------- surface
def _axis_grid(values: list[Any]) -> tuple[list[Any], dict[Any, int]]:
    uniq = list(dict.fromkeys(values))
    try:
        uniq = sorted(uniq, key=float)
    except (TypeError, ValueError):
        pass
    return uniq, {v: i for i, v in enumerate(uniq)}


def _bins(lo: float, hi: float, integer: bool) -> tuple[np.ndarray, Callable[[float], int]]:
    if integer and hi - lo + 1 <= MAX_BINS:
        centres = np.arange(lo, hi + 1, dtype=float)
        return centres, lambda v: int(min(max(round(v) - lo, 0), len(centres) - 1))
    edges = np.linspace(lo, hi, MAX_BINS + 1)
    centres = (edges[:-1] + edges[1:]) / 2
    return centres, lambda v: int(min(max(np.searchsorted(edges, v, side="right") - 1, 0), MAX_BINS - 1))


def _surface(cells, vals, space, method, x, y):
    """-> (xs, ys, z (ny, nx) NaN = undefined). ys = [0.0] when there is no y parameter."""
    def best_into(z, iy, ix, v):
        if np.isfinite(v) and (not np.isfinite(z[iy, ix]) or v > z[iy, ix]):
            z[iy, ix] = v

    if method == "grid":
        xs, xi = _axis_grid(list(space[x]))
        ys, yi = _axis_grid(list(space[y])) if y else ([0.0], {0.0: 0})
        z = np.full((len(ys), len(xs)), np.nan)
        for c, v in zip(cells, vals):
            best_into(z, yi[c[y]] if y else 0, xi[c[x]], v)
        return xs, ys, z
    xc, xf = _bins(float(space[x][0]), float(space[x][1]), all(isinstance(b, (int, np.integer)) for b in space[x]))
    if y:
        yc, yf = _bins(float(space[y][0]), float(space[y][1]), all(isinstance(b, (int, np.integer)) for b in space[y]))
    else:
        yc, yf = np.array([0.0]), (lambda v: 0)
    z = np.full((len(yc), len(xc)), np.nan)
    for c, v in zip(cells, vals):
        best_into(z, yf(float(c[y])) if y else 0, xf(float(c[x])), v)
    return list(xc), list(yc), z


def _numeric(vs) -> bool:
    try:
        [float(v) for v in vs]
        return all(not isinstance(v, (bool, str)) for v in vs)
    except (TypeError, ValueError):
        return False


# ----------------------------------------------------------------------------- main
def run_optimise(frame: pd.DataFrame, strategy, space: dict[str, list[Any]], method: str, n_iter: int,
                 objective: str, oos_fraction: float, *, costs: CostModel, ppy: int, asset_class: str,
                 seed: int, x_param: Optional[str] = None, y_param: Optional[str] = None,
                 progress=None, cancel=None, base_params: Optional[dict] = None,
                 allow_short: bool = False, sizing: str = "fixed",
                 sizing_params: Optional[dict] = None) -> OptimiseOut:
    if method not in METHODS:
        raise ValueError(f"method must be one of {list(METHODS)}, got {method!r}")
    if objective not in OBJECTIVES:
        raise ValueError(f"objective must be one of {list(OBJECTIVES)}, got {objective!r}")
    if not space:
        raise ValueError("space is empty")
    strat = registry.get(strategy) if isinstance(strategy, str) else strategy
    unknown = sorted(set(space) - set(strat.defaults))
    if unknown:
        raise ValueError(f"space keys {unknown} are not parameters of {strat.name}; "
                         f"allowed: {sorted(strat.defaults)}")
    for k, v in space.items():
        if not v:
            raise ValueError(f"space[{k!r}] is empty")
        if method != "grid" and not (len(v) == 2 and _numeric(v) and v[0] < v[1]):
            raise ValueError(f"space[{k!r}] must be [lo, hi] with lo < hi for {method}")
    keys = list(space)
    x = x_param or keys[0]
    y = y_param if y_param is not None else (keys[1] if len(keys) > 1 else None)
    for p in (x, y):
        if p is not None and p not in space:
            raise ValueError(f"{p!r} not in space")
    if y is not None and y == x:
        raise ValueError("x_param and y_param must differ")
    if not (0.0 <= oos_fraction < 1.0):
        raise ValueError("oos_fraction must be in [0, 1)")

    base = registry.validate_params(strat, base_params or {})
    n = len(frame)
    n_oos = int(round(oos_fraction * n))
    is_end = n - n_oos - (LABEL_SPAN if n_oos else 0)
    if is_end < MIN_IS_ROWS:
        raise ValueError(f"only {is_end} in-sample rows; need >= {MIN_IS_ROWS}")
    guide = "sharpe" if objective == "deflated_sharpe" else objective
    warnings: list[str] = []

    cells: list[dict[str, Any]] = []
    cols: list[np.ndarray] = []
    search_vals: list[float] = []
    skipped = 0
    duplicates = 0
    seen: dict[tuple, Optional[float]] = {}     # config -> objective value: a repeat is not a new trial

    def _key(cell: dict[str, Any]) -> tuple:
        return tuple((k, _py(cell[k])) for k in sorted(cell))

    def evaluate(cell: dict[str, Any]) -> Optional[float]:
        if cancel is not None and cancel():
            raise Cancelled("optimise cancelled")
        out = run_strategy(frame, strat, registry.validate_params(strat, {**base, **cell}), costs, ppy,
                           asset_class, allow_short, sizing, sizing_params)
        r = out.returns.to_numpy(dtype=float)
        v = float(_score_matrix(r[:is_end], guide, ppy)[0])
        cells.append({k: _py(vv) for k, vv in cell.items()})
        cols.append(r)
        search_vals.append(v)
        seen[_key(cell)] = _opt(v)
        return _opt(v)

    def valid(cell) -> bool:
        try:
            registry.validate_params(strat, {**base, **cell})
            return True
        except ValueError:
            return False

    if method == "grid":
        todo = expand_grid(space)
        for i, cell in enumerate(todo):
            if valid(cell):
                evaluate(cell)
            else:
                skipped += 1
            if progress is not None and (i % 5 == 0 or i + 1 == len(todo)):
                progress(95.0 * (i + 1) / len(todo), f"config {i + 1}/{len(todo)}")
    elif method == "random":
        rng = np.random.default_rng(seed)
        attempts = 0
        while len(cells) < n_iter and attempts < 10 * n_iter:
            attempts += 1
            cell = {}
            for k in keys:
                lo, hi = space[k]
                if isinstance(lo, (int, np.integer)) and isinstance(hi, (int, np.integer)):
                    cell[k] = int(rng.integers(lo, hi + 1))
                else:
                    cell[k] = float(rng.uniform(lo, hi))
            if not valid(cell):
                skipped += 1
                continue
            if _key(cell) in seen:
                duplicates += 1
                continue
            evaluate(cell)
            if progress is not None:
                progress(95.0 * len(cells) / n_iter, f"trial {len(cells)}/{n_iter}")
    else:
        import optuna
        prev = optuna.logging.get_verbosity()
        optuna.logging.set_verbosity(optuna.logging.WARNING)
        try:
            study = optuna.create_study(direction="maximize", sampler=optuna.samplers.TPESampler(seed=seed))

            def obj(trial):
                cell = {}
                for k in keys:
                    lo, hi = space[k]
                    if isinstance(lo, (int, np.integer)) and isinstance(hi, (int, np.integer)):
                        cell[k] = trial.suggest_int(k, int(lo), int(hi))
                    else:
                        cell[k] = trial.suggest_float(k, float(lo), float(hi))
                if not valid(cell):
                    raise optuna.TrialPruned()
                if _key(cell) in seen:                  # repeat: reuse the value, not a new trial
                    nonlocal duplicates
                    duplicates += 1
                    cached = seen[_key(cell)]
                    return -1e3 if cached is None else cached
                v = evaluate(cell)
                if progress is not None:
                    progress(95.0 * min(len(cells), n_iter) / n_iter, f"trial {len(cells)}/{n_iter}")
                return -1e3 if v is None else v          # undefined objective: sentinel far below any real score

            study.optimize(obj, n_trials=n_iter, show_progress_bar=False, gc_after_trial=False)
        finally:
            optuna.logging.set_verbosity(prev)
        skipped = n_iter - len(cells) - duplicates
    if duplicates:
        warnings.append(f"{duplicates} repeated configuration(s) were not re-evaluated; "
                        f"the trial count is the {len(cells)} distinct configurations")
    if skipped:
        warnings.append(f"{skipped} configuration(s) were rejected by the strategy (invalid combination) and skipped")
    if not cells:
        raise ValueError("no valid configuration was evaluated")

    R = np.column_stack(cols)                               # (n, M)
    M = R.shape[1]
    Ris = R[:is_end]
    sr = _sr_bar(Ris)
    fin = sr[np.isfinite(sr)]
    var_sr = float(np.var(fin, ddof=1)) if fin.size >= 2 else None
    psr_v, dsr_v = _psr_dsr(Ris, M, var_sr)
    vals = dsr_v.copy() if objective == "deflated_sharpe" else np.array(search_vals, dtype=float)

    best = int(np.nanargmax(vals)) if np.isfinite(vals).any() else 0
    best_value = _opt(vals[best])
    trials = [{"params": c, "value": _opt(v)} for c, v in zip(cells, vals)]

    # held-out score of the best config
    oos_value = None
    oos_sig = None            # sign test used by the overfit rule
    is_sig = float(search_vals[best]) if np.isfinite(search_vals[best]) else None
    if n_oos:
        tail = R[n - n_oos:, best:best + 1]
        oos_sharpe = float(_score_matrix(tail, "sharpe", ppy)[0])
        oos_sig = _opt(oos_sharpe)
        if objective == "deflated_sharpe":
            oos_value = _opt(_psr_dsr(tail, 1, None)[0][0])
        else:
            oos_value = _opt(float(_score_matrix(tail, objective, ppy)[0]))
    else:
        warnings.append("oos_fraction = 0: no held-out score, overfit detection is limited to the plateau test")

    # surface and plateau
    xs, ys, z = _surface(cells, vals, space, method, x, y)
    plateau = plateau_score(z)
    surface = None
    if y is not None and _numeric(xs) and _numeric(ys):
        surface = {"x_param": x, "y_param": y, "xs": [float(v) for v in xs], "ys": [float(v) for v in ys],
                   "z": [[None if not np.isfinite(c) else float(c) for c in row] for row in z]}
    if method != "grid":
        warnings.append("random/optuna surface is binned (max 10 bins per axis); plateau_score is rougher "
                        "than on a grid")
    if len(keys) > 2:
        warnings.append("space has more than 2 parameters: the surface shows the best value over the hidden ones")

    spike = plateau is not None and plateau < PLATEAU_SPIKE
    sig_best = is_sig if objective == "deflated_sharpe" else best_value
    oos_bad = (oos_sig if objective == "deflated_sharpe" else oos_value)
    degraded = (oos_bad is not None and oos_bad < 0 and sig_best is not None and sig_best > 0)
    overfit = bool(spike or degraded)
    if spike:
        warnings.append("The best configuration sits on a spike: its neighbours score far lower "
                        f"(plateau score {plateau:.2f} < {PLATEAU_SPIKE}). Likely overfit.")
    if degraded:
        warnings.append("The best in-sample configuration loses money on the held-out tail.")

    if progress is not None:
        progress(100.0, "done")
    df = pd.DataFrame(R, index=frame.index, columns=list(range(M)))
    return OptimiseOut(
        trials=trials, best_params=dict(cells[best]), best_value=best_value, oos_value=oos_value,
        surface=surface, plateau_score=plateau, overfit_warning=overfit,
        deflated_sharpe=_opt(dsr_v[best]), probabilistic_sharpe=_opt(psr_v[best]),
        trial_matrix=TrialMatrix(returns=df, params=[{**base, **c} for c in cells]),
        n_trials=M, warnings=warnings,
        best_returns=df[best].iloc[:is_end].rename("best"),
        oos_returns=df[best].iloc[n - n_oos:].rename("oos") if n_oos else None)
