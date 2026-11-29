"""Engine-agnostic summary of path matrices into SimResult numbers (pure numpy/scipy).

The per-step quantile fan and the terminal statistics (VaR/CVaR/p_up/touch probabilities/
drawdowns/histogram/convergence) all use ALL paths, so the fan p05/p95 and VaR come from the same
sample (about 1.5 s for 100k paths x 501 steps). Only the variance fan (volatility chart) is computed
on a deterministic random subsample of at most SUBSAMPLE_PATHS paths.

Convergence standard error: `std_error` is std/sqrt(k) of the first k terminal prices, an iid
approximation. With antithetic or QMC sampling it is only approximate (the draws are not iid), so
the service adds a warning when either is on.
"""
from __future__ import annotations

import numpy as np
from scipy.stats import gaussian_kde

_LEVELS = {"p01": 0.01, "p05": 0.05, "p25": 0.25, "p50": 0.50, "p75": 0.75, "p95": 0.95, "p99": 0.99}
_VAR_LEVELS = {"p05": 0.05, "p25": 0.25, "p50": 0.50, "p75": 0.75, "p95": 0.95}
_CHUNK_CELLS = 2_000_000
_KDE_MAX = 20_000
_KDE_POINTS = 256
SUBSAMPLE_PATHS = 20_000


def _rows_per_chunk(width: int) -> int:
    return max(1, _CHUNK_CELLS // max(1, width))


def _subsample(paths: np.ndarray, seed: int) -> tuple[np.ndarray, bool]:
    n = paths.shape[0]
    if n <= SUBSAMPLE_PATHS:
        return paths, False
    idx = np.sort(np.random.default_rng(seed).choice(n, SUBSAMPLE_PATHS, replace=False))
    return paths[idx], True


def _col_quantiles(paths: np.ndarray, qs: list[float]) -> np.ndarray:
    """Quantiles over axis 0, shape (len(qs), width), computed in column blocks (bounded memory)."""
    n, w = paths.shape
    out = np.empty((len(qs), w))
    cols = max(1, _CHUNK_CELLS // max(1, n))
    for a in range(0, w, cols):
        # float32 in, no float64 copy: same quantiles (linear interpolation), about 35% faster, so the
        # fan can use every path (audit E7) within the 100k x 500 budget.
        out[:, a:a + cols] = np.quantile(paths[:, a:a + cols], qs, axis=0)
    return out


def _quantiles(paths: np.ndarray, seed: int, notes: list[str]) -> dict[str, list[float]]:
    out = _col_quantiles(paths, list(_LEVELS.values()))
    out = np.maximum.accumulate(out, axis=0)  # guard monotonicity against fp noise
    return {k: [float(v) for v in out[i]] for i, k in enumerate(_LEVELS)}


def _display(paths: np.ndarray, term: np.ndarray, k: int, seed: int) -> list[list[float]]:
    n = paths.shape[0]
    k = min(max(0, k), n)
    if k == 0:
        return []
    med_idx = int(np.argmin(np.abs(term - np.median(term))))
    rng = np.random.default_rng(seed)
    others = np.delete(np.arange(n), med_idx)
    pick = rng.permutation(others)[: k - 1]
    idx = np.sort(np.concatenate([[med_idx], pick]).astype(int))
    return [[float(v) for v in paths[i].astype(np.float64)] for i in idx]


def _hist(term: np.ndarray) -> dict:
    n = term.size
    lo, hi = float(term.min()), float(term.max())
    if hi <= lo:
        eps = max(abs(lo) * 1e-6, 1e-9)
        return {"bin_edges": [lo - eps, lo + eps], "counts": [int(n)]}
    q75, q25 = np.percentile(term, [75, 25])
    iqr = float(q75 - q25)
    nb = 60
    if iqr > 0 and n > 1:
        width = 2.0 * iqr * n ** (-1.0 / 3.0)
        nb = int(np.ceil((hi - lo) / width)) if width > 0 else 60
    nb = int(min(60, max(10, nb)))
    counts, edges = np.histogram(term, bins=nb, range=(lo, hi))
    return {"bin_edges": [float(e) for e in edges], "counts": [int(c) for c in counts]}


def _kde(term: np.ndarray, seed: int) -> dict:
    empty = {"x": [], "y": []}
    if term.size < 2 or float(term.std()) == 0.0:
        return empty
    if term.size > _KDE_MAX:
        term = np.random.default_rng(seed).choice(term, _KDE_MAX, replace=False)
    try:
        kde = gaussian_kde(term)
    except (np.linalg.LinAlgError, ValueError):
        return empty
    x = np.linspace(float(term.min()), float(term.max()), _KDE_POINTS)
    y = kde(x)
    if not np.isfinite(y).all():
        return empty
    return {"x": [float(v) for v in x], "y": [float(v) for v in y]}


def _tail(R: np.ndarray, alpha: float) -> tuple[float, float]:
    q = float(np.quantile(R, alpha))
    tail = R[R <= q]
    return -q, -float(tail.mean())


def _max_drawdown(paths: np.ndarray) -> np.ndarray:
    """Per-path max drawdown as a positive fraction (running-max, chunked, native dtype)."""
    n, w = paths.shape
    out = np.empty(n)
    rows = _rows_per_chunk(w)
    for a in range(0, n, rows):
        blk = paths[a:a + rows]
        run = np.maximum.accumulate(blk, axis=1)
        np.divide(blk, run, out=run)
        out[a:a + rows] = 1.0 - run.min(axis=1)
    return out


def _convergence(term: np.ndarray) -> list[dict]:
    n = term.size
    ns = []
    m = 100
    while m < n:
        ns.append(m)
        m *= 2
    ns.append(n)
    pts = []
    for k in ns:
        x = term[:k]
        se = float(x.std(ddof=1) / np.sqrt(k)) if k > 1 else 0.0
        pts.append({"n": int(k), "mean": float(x.mean()), "std_error": se})
    return pts


def _stats(paths: np.ndarray, S0: float, target: float | None, stop: float | None) -> dict:
    term = paths[:, -1].astype(np.float64)
    R = term / S0 - 1.0
    var95, cvar95 = _tail(R, 0.05)
    var99, cvar99 = _tail(R, 0.01)
    d05, d50, d95 = (float(v) for v in np.quantile(_max_drawdown(paths), [0.05, 0.5, 0.95]))
    return {
        "mean_terminal": float(term.mean()),
        "median_terminal": float(np.median(term)),
        "std_terminal": float(term.std(ddof=1)) if term.size > 1 else 0.0,
        "expected_return": float(R.mean()),
        "var95": float(var95),
        "cvar95": float(cvar95),
        "var99": float(var99),
        "cvar99": float(cvar99),
        "p_up": float((term > S0).mean()),
        "p_touch_target": None if target is None else float((paths.max(axis=1) >= target).mean()),
        "p_touch_stop": None if stop is None else float((paths.min(axis=1) <= stop).mean()),
        "max_drawdown_quantiles": {"p05": d05, "p50": d50, "p95": d95},
    }


def summarise(
    paths: np.ndarray,
    S0: float,
    target: float | None = None,
    stop: float | None = None,
    display_paths: int = 300,
    seed: int = 0,
) -> dict:
    """Summary of a 2-D (n_paths, horizon+1) price matrix.

    Keys: quantiles, display_paths, terminal_hist, terminal_kde, stats, convergence, notes."""
    paths = np.asarray(paths)
    if paths.ndim == 3:
        raise ValueError("3-D paths: use summarise_assets (or summarise(paths[0], ...))")
    if paths.ndim != 2 or paths.shape[0] < 1 or paths.shape[1] < 2:
        raise ValueError("paths must be 2-D with shape (n_paths>=1, horizon+1>=2)")
    S0 = float(S0)
    notes: list[str] = []
    term = paths[:, -1].astype(np.float64)
    return {
        "quantiles": _quantiles(paths, seed, notes),
        "display_paths": _display(paths, term, display_paths, seed),
        "terminal_hist": _hist(term),
        "terminal_kde": _kde(term, seed),
        "stats": _stats(paths, S0, target, stop),
        "convergence": _convergence(term),
        "notes": notes,
    }


def summarise_assets(
    paths3d: np.ndarray,
    S0s,
    names: list[str],
    weights=None,
    display_paths: int = 300,
    seed: int = 0,
    portfolio_paths: np.ndarray | None = None,
    target: float | None = None,
    stop: float | None = None,
) -> dict:
    """Multi-asset summary for paths of shape (n_assets, n_paths, horizon+1).

    Returns {"assets": [{name, S0, quantiles, stats}, ...] (every asset incl. primary),
             "portfolio": {name: "portfolio", S0: 1.0, quantiles, stats},
             "primary": summarise() dict of asset 0 (target/stop apply to it),
             "weights": [...], "notes": [...]}.
    The portfolio is the value of 1.0 invested at t0, buy-and-hold with `weights` (default equal;
    normalised to sum 1), unless `portfolio_paths` (n_paths, horizon+1) is supplied."""
    paths3d = np.asarray(paths3d)
    if paths3d.ndim != 3:
        raise ValueError("paths3d must have shape (n_assets, n_paths, horizon+1)")
    A = paths3d.shape[0]
    S0s = np.asarray(S0s, dtype=float).reshape(-1)
    if S0s.size != A or len(names) != A:
        raise ValueError("S0s and names must have one entry per asset")
    if weights is None:
        w = np.full(A, 1.0 / A)
    else:
        w = np.asarray(weights, dtype=float).reshape(-1)
        if w.size != A or not np.isfinite(w).all() or w.sum() <= 0:
            raise ValueError("weights must be finite, positive-sum, one per asset")
        w = w / w.sum()

    notes: list[str] = []
    primary = summarise(paths3d[0], S0s[0], target, stop, display_paths, seed)
    notes.extend(primary["notes"])
    assets = []
    for i in range(A):
        q = primary["quantiles"] if i == 0 else _quantiles(paths3d[i], seed, notes)
        st = primary["stats"] if i == 0 else _stats(paths3d[i], float(S0s[i]), None, None)
        assets.append({"name": str(names[i]), "S0": float(S0s[i]), "quantiles": q, "stats": st})

    if portfolio_paths is not None:
        port = np.asarray(portfolio_paths)
    else:
        port = np.zeros(paths3d.shape[1:], dtype=np.float32)
        for i in range(A):
            port += (w[i] / S0s[i]).astype(np.float32) * paths3d[i]
    portfolio = {
        "name": "portfolio",
        "S0": 1.0,
        "quantiles": _quantiles(port, seed, notes),
        "stats": _stats(port, 1.0, None, None),
    }
    return {
        "assets": assets,
        "portfolio": portfolio,
        "primary": primary,
        "weights": [float(x) for x in w],
        "notes": list(dict.fromkeys(notes)),
    }


def variance_fan(variance_paths: np.ndarray, periods_per_year: int) -> dict[str, list[float]]:
    """Quantiles p05/p25/p50/p75/p95 per step of annualised vol sqrt(daily variance * ppy)."""
    v = np.asarray(variance_paths)
    if v.ndim != 2:
        raise ValueError("variance_paths must be 2-D (n_paths, horizon+1)")
    sub, _ = _subsample(v, 0)
    q = _col_quantiles(sub, list(_VAR_LEVELS.values()))
    q = np.sqrt(np.maximum(q, 0.0) * float(periods_per_year))
    return {k: [float(x) for x in q[i]] for i, k in enumerate(_VAR_LEVELS)}


def regime_share(regime_paths: np.ndarray, n_states: int) -> list[list[float]]:
    """Per-step fraction of paths in each state: result[state][step], rows sum to 1 per step."""
    r = np.asarray(regime_paths)
    if r.ndim != 2:
        raise ValueError("regime_paths must be 2-D (n_paths, horizon+1)")
    if r.size and (r.min() < 0 or r.max() >= n_states):
        raise ValueError(f"regime ids must be in [0, {n_states})")
    return [[float(x) for x in (r == s).mean(axis=0)] for s in range(n_states)]
