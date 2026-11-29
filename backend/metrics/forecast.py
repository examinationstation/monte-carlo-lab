"""Forecast evaluation metrics: CRPS, pinball, PIT, coverage, Winkler, point errors, Diebold-Mariano.

All forecast targets are cumulative log returns y_k = log(P[t+k] / P[t]). Functions are pure
numpy/scipy and shared by every model, so models are scored on equal terms.
"""
from __future__ import annotations

import math
from typing import Any, Optional, Sequence

import numpy as np
from scipy import stats

from core.types import FORECAST_QUANTILES, OriginRecord

__all__ = [
    "crps_samples", "crps_normal", "pinball", "pinball_by_level", "pit", "pit_hist", "coverage",
    "winkler", "per_origin_losses", "rmse", "mae", "mape_price", "directional_accuracy", "hac_long_run_variance",
    "diebold_mariano", "score_records",
]


# --------------------------------------------------------------------------- CRPS
def crps_samples(samples, y):
    """Fair (unbiased) ensemble CRPS, O(n log n).

    CRPS = E|X - y| - 1/2 E|X - X'|, with E|X - X'| estimated WITHOUT the i == j zero terms:
        CRPS_fair = (1/n) sum_i |x_i - y| - 1/(2 n (n-1)) sum_{i != j} |x_i - x_j|.
    With sorted samples x_(1) <= ... <= x_(n):
        sum_{i,j} |x_i - x_j| = 2 sum_i (2i - n - 1) x_(i)
    so the second term equals sum_i (2i - n - 1) x_(i) / (n (n-1)).
    Refs: Ferro (2014), "Fair scores for ensemble forecasts", QJRMS 140; Zamo & Naveau (2018),
    "Estimation of the CRPS for ensemble forecasts", Math. Geosci. 50; Gneiting & Raftery (2007) JASA 102.

    samples (n,) with scalar y -> float; samples (n, h) with y (h,) -> (h,) array.
    """
    x = np.asarray(samples, dtype=np.float64)
    yy = np.asarray(y, dtype=np.float64)
    if x.ndim == 1:
        if yy.ndim != 0:
            raise ValueError("samples (n,) requires scalar y")
        return float(crps_samples(x[:, None], yy.reshape(1))[0])
    if x.ndim != 2:
        raise ValueError("samples must be (n,) or (n, h)")
    n, h = x.shape
    if n < 2:
        raise ValueError("need at least 2 samples")
    if yy.shape != (h,):
        raise ValueError(f"y must have shape ({h},)")
    term1 = np.abs(x - yy[None, :]).mean(axis=0)
    xs = np.sort(x, axis=0)
    w = (2.0 * np.arange(1, n + 1) - n - 1.0)[:, None]
    term2 = (w * xs).sum(axis=0) / (n * (n - 1.0))
    return term1 - term2


def crps_normal(mu, sigma, y):
    """Closed-form CRPS of N(mu, sigma^2): sigma * [ z (2 Phi(z) - 1) + 2 phi(z) - 1/sqrt(pi) ],
    z = (y - mu) / sigma. Gneiting & Raftery (2007), JASA 102, eq. (21). Broadcasts over arrays."""
    mu = np.asarray(mu, dtype=np.float64)
    sigma = np.asarray(sigma, dtype=np.float64)
    y = np.asarray(y, dtype=np.float64)
    degenerate = sigma <= 0.0                      # point forecast: CRPS is the absolute error
    safe = np.where(degenerate, 1.0, sigma)
    z = (y - mu) / safe
    out = safe * (z * (2.0 * stats.norm.cdf(z) - 1.0) + 2.0 * stats.norm.pdf(z) - 1.0 / math.sqrt(math.pi))
    out = np.where(degenerate, np.abs(y - mu), out)
    return float(out) if np.ndim(out) == 0 else out


# --------------------------------------------------------------------------- pinball
def pinball_by_level(quantiles: dict, y) -> dict:
    """Pinball (check) loss per level: mean over horizons of max(tau (y - q), (tau - 1)(y - q)).
    Koenker & Bassett (1978); Gneiting (2011), JASA 106. quantiles: level -> (h,) array; y (h,)."""
    yy = np.atleast_1d(np.asarray(y, dtype=np.float64))
    out = {}
    for tau, q in quantiles.items():
        d = yy - np.atleast_1d(np.asarray(q, dtype=np.float64))
        out[tau] = float(np.mean(np.maximum(tau * d, (tau - 1.0) * d)))
    return out


def pinball(quantiles: dict, y) -> float:
    """Mean pinball loss over all levels and horizons (see pinball_by_level for per-level)."""
    per = pinball_by_level(quantiles, y)
    return float(np.mean(list(per.values())))


# --------------------------------------------------------------------------- PIT
def pit(samples, y, seed: int = 0):
    """Randomized probability integral transform for sample forecasts:
        PIT = F_lt + U * F_eq,  F_lt = frac(X < y), F_eq = frac(X == y),  U ~ Uniform(0,1)
    (Gneiting & Ranjan 2013; Czado, Gneiting & Held 2009, randomized PIT for ties).
    Uniform on [0,1] iff the forecast is probabilistically calibrated. U uses default_rng(seed).
    samples (n,) + scalar y -> float; samples (n,h) + y (h,) -> (h,)."""
    x = np.asarray(samples, dtype=np.float64)
    yy = np.asarray(y, dtype=np.float64)
    scalar = x.ndim == 1
    if scalar:
        x = x[:, None]
        yy = yy.reshape(1)
    lt = (x < yy[None, :]).mean(axis=0)
    eq = (x == yy[None, :]).mean(axis=0)
    u = np.random.default_rng(seed).random(yy.shape)
    out = lt + u * eq
    return float(out[0]) if scalar else out


def pit_hist(pits, bins: int = 10) -> list:
    """Counts of PIT values in `bins` equal-width bins on [0, 1] (1.0 falls in the last bin)."""
    p = np.asarray(pits, dtype=np.float64)
    p = p[np.isfinite(p)]
    counts, _ = np.histogram(p, bins=bins, range=(0.0, 1.0))
    return [int(c) for c in counts]


# --------------------------------------------------------------------------- intervals
def coverage(lo, hi, y) -> float:
    """Empirical coverage: fraction of y with lo <= y <= hi."""
    lo, hi, y = (np.asarray(a, dtype=np.float64) for a in (lo, hi, y))
    return float(np.mean((y >= lo) & (y <= hi)))


def winkler(lo, hi, y, alpha: float) -> float:
    """Mean Winkler interval score for a central (1 - alpha) interval [l, u]:
        S = (u - l) + (2/alpha)(l - y) 1{y < l} + (2/alpha)(y - u) 1{y > u}.
    Winkler (1972), JASA 67; Gneiting & Raftery (2007) eq. (43). Lower is better."""
    lo, hi, y = (np.asarray(a, dtype=np.float64) for a in (lo, hi, y))
    s = (hi - lo) + (2.0 / alpha) * np.maximum(lo - y, 0.0) + (2.0 / alpha) * np.maximum(y - hi, 0.0)
    return float(np.mean(s))


# --------------------------------------------------------------------------- point metrics
def rmse(point, actual) -> float:
    """sqrt(mean((yhat - y)^2))."""
    d = np.asarray(point, dtype=np.float64) - np.asarray(actual, dtype=np.float64)
    return float(np.sqrt(np.mean(d * d)))


def mae(point, actual) -> float:
    """mean(|yhat - y|)."""
    d = np.asarray(point, dtype=np.float64) - np.asarray(actual, dtype=np.float64)
    return float(np.mean(np.abs(d)))


def mape_price(point_logret, actual_logret) -> float:
    """MAPE on PRICE levels, in percent: mean(|exp(yhat) - exp(y)| / exp(y)) * 100.
    Both inputs are cumulative log returns from the same origin, so price = P_t * exp(.) and
    P_t cancels in the ratio."""
    p = np.asarray(point_logret, dtype=np.float64)
    a = np.asarray(actual_logret, dtype=np.float64)
    return float(np.mean(np.abs(np.exp(p) - np.exp(a)) / np.exp(a)) * 100.0)


def directional_accuracy(point, actual) -> Optional[float]:
    """Fraction with sign(yhat) == sign(y), excluding y == 0 and yhat == 0 (a zero point, e.g. the
    random walk, makes no directional call). None if no eligible observation."""
    p = np.asarray(point, dtype=np.float64)
    a = np.asarray(actual, dtype=np.float64)
    m = (a != 0) & (p != 0)
    if not m.any():
        return None
    return float(np.mean(np.sign(p[m]) == np.sign(a[m])))


# --------------------------------------------------------------------------- Diebold-Mariano
def hac_long_run_variance(d, lags: int) -> float:
    """Newey-West long-run variance of a series with Bartlett kernel:
        S = g0 + 2 sum_{k=1}^{L} (1 - k/(L+1)) g_k,   g_k = (1/T) sum_{t>k} (d_t - dbar)(d_{t-k} - dbar).
    The variance of the sample mean is S / T. Newey & West (1987), Econometrica 55."""
    d = np.asarray(d, dtype=np.float64)
    T = d.size
    e = d - d.mean()
    s = float(e @ e) / T
    for k in range(1, lags + 1):
        if k >= T:
            break
        s += 2.0 * (1.0 - k / (lags + 1.0)) * float(e[k:] @ e[:-k]) / T
    return s


def diebold_mariano(loss_a, loss_b, h: int = 1):
    """Diebold-Mariano (1995) test of equal expected loss, with the Harvey-Leybourne-Newbold (1997)
    small-sample correction. d_t = L_a,t - L_b,t;  DM = dbar / sqrt(S / T), where S is the Bartlett
    (Newey-West) long-run variance at lag h-1;  HLN = DM * sqrt((T + 1 - 2h + h(h-1)/T) / T),
    compared with Student t, T-1 df, two-sided p. POSITIVE stat means a has the HIGHER loss.
    Here `h` means the forecast OVERLAP in units of the series index (consecutive loss entries share
    information over `h` entries): HAC lag = h-1. For a series indexed by rolling origins `step`
    rows apart and horizon H rows, h = ceil(H / step), NOT H.
    Returns (None, None) if T < 3, zero variance, or any non-finite/degenerate quantity."""
    a = np.asarray(loss_a, dtype=np.float64)
    b = np.asarray(loss_b, dtype=np.float64)
    if a.shape != b.shape or a.ndim != 1:
        raise ValueError("loss series must be 1-D and equal length")
    T = a.size
    h = int(h)
    if T < 3 or h < 1:
        return None, None
    d = a - b
    if not np.all(np.isfinite(d)) or np.ptp(d) == 0.0:
        return None, None
    S = hac_long_run_variance(d, h - 1)
    if not np.isfinite(S) or S <= 0.0:
        return None, None
    dm = float(d.mean()) / math.sqrt(S / T)
    corr = (T + 1 - 2 * h + h * (h - 1) / T) / T
    if corr <= 0.0:
        return None, None
    stat = dm * math.sqrt(corr)
    p = float(2.0 * stats.t.sf(abs(stat), df=T - 1))
    if not (math.isfinite(stat) and math.isfinite(p)):
        return None, None
    return float(stat), p


# --------------------------------------------------------------------------- score_records
def _f(x: Any) -> Optional[float]:
    """float or None if non-finite."""
    if x is None:
        return None
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    return v if math.isfinite(v) else None


def _crps_at(rec: OriginRecord, k: int) -> float:
    return float(crps_samples(np.asarray(rec.samples, dtype=np.float64)[:, k], float(rec.actual[k])))


def _valid_losses(recs: Sequence[OriginRecord], hi: int):
    """Origins with a finite actual at horizon index hi, with their CRPS and randomized PIT
    (PIT seed = position among the valid origins). Single source for score_records and
    per_origin_losses, so persisted values reproduce the served DM and PIT exactly."""
    valid = [r for r in recs if np.isfinite(r.actual[hi])]
    crps_vals = np.array([_crps_at(r, hi) for r in valid], dtype=np.float64)
    pits = np.array([pit(np.asarray(r.samples)[:, hi], float(r.actual[hi]), seed=i)
                     for i, r in enumerate(valid)], dtype=np.float64)
    return valid, crps_vals, pits


def per_origin_losses(records: Sequence[OriginRecord], horizon_index: int = -1) -> dict:
    """Exact per-origin DM and PIT inputs used by score_records: {"origin": [ISO strings],
    "crps": [float], "pit": [float]}, over origins with a finite actual at horizon_index."""
    recs = list(records)
    if not recs:
        return {"origin": [], "crps": [], "pit": []}
    h = len(recs[0].actual)
    hi = horizon_index % h if h else 0
    valid, c, p = _valid_losses(recs, hi)
    return {"origin": [pd_iso(r.origin) for r in valid], "crps": [float(v) for v in c],
            "pit": [float(v) for v in p]}


def pd_iso(ts) -> str:
    try:
        return ts.isoformat()
    except AttributeError:
        return str(ts)


def score_records(records: Sequence[OriginRecord], baseline_records: Optional[Sequence[OriginRecord]] = None,
                  horizon_index: int = -1, step: int = 1) -> dict:
    """Aggregate OriginRecords into ModelScore fields (api.schemas.ModelScore, minus conformal_applied).

    Point/interval/PIT/CRPS metrics use horizon `horizon_index` (default last). Origins whose actual
    at that horizon is NaN (near the data end) are skipped and counted in `warnings`;
    crps_by_horizon masks NaNs per horizon. DM uses the per-origin CRPS at horizon_index of the
    model (a) vs the baseline (b), matched on origin. Origins are `step` rows apart, so consecutive
    losses overlap by overlap = max(ceil((horizon_index + 1) / step), 1) origins; that is the DM
    "h" (HAC lag overlap - 1). Positive stat means the model is worse. beats_random_walk = model mean CRPS < baseline mean CRPS on the
    matched origins. Non-finite results become None. All values are JSON-safe Python types."""
    recs = list(records)
    out: dict[str, Any] = {
        "model": recs[0].model if recs else "", "n_origins": 0, "rmse": None, "mae": None, "mape": None,
        "directional_accuracy": None, "crps": None, "pinball": None, "coverage90": None, "coverage50": None,
        "winkler90": None, "crps_by_horizon": [], "beats_random_walk": None, "dm_stat": None,
        "dm_pvalue": None, "pit_values": [], "pit_hist": [], "warnings": [],
    }
    if not recs:
        out["warnings"].append("no origin records")
        return out
    h = len(recs[0].actual)
    hi = horizon_index % h if h else 0
    valid = [r for r in recs if np.isfinite(r.actual[hi])]
    n_skip = len(recs) - len(valid)
    if n_skip:
        out["warnings"].append(f"skipped {n_skip} origin(s) with NaN actual at horizon index {hi}")
    out["n_origins"] = len(valid)

    # crps by horizon: per-horizon NaN mask
    by_h = []
    for k in range(h):
        vals = [_crps_at(r, k) for r in recs if np.isfinite(r.actual[k])]
        v = _f(np.mean(vals)) if vals else None
        by_h.append(v if v is not None else float("nan"))
    out["crps_by_horizon"] = [v if math.isfinite(v) else None for v in by_h]
    if not valid:
        return out

    act = np.array([r.actual[hi] for r in valid], dtype=np.float64)
    pt = np.array([r.point[hi] for r in valid], dtype=np.float64)
    out["rmse"] = _f(rmse(pt, act))
    out["mae"] = _f(mae(pt, act))
    out["mape"] = _f(mape_price(pt, act))
    out["directional_accuracy"] = _f(directional_accuracy(pt, act))

    _, crps_vals, pits = _valid_losses(recs, hi)
    out["crps"] = _f(crps_vals.mean())

    q = {t: np.array([r.quantiles[t][hi] for r in valid], dtype=np.float64) for t in FORECAST_QUANTILES
         if all(t in r.quantiles for r in valid)}
    if q:
        out["pinball"] = _f(pinball(q, act))
    if 0.05 in q and 0.95 in q:
        out["coverage90"] = _f(coverage(q[0.05], q[0.95], act))
        out["winkler90"] = _f(winkler(q[0.05], q[0.95], act, 0.10))
    if 0.25 in q and 0.75 in q:
        out["coverage50"] = _f(coverage(q[0.25], q[0.75], act))

    out["pit_values"] = [float(v) for v in pits]
    out["pit_hist"] = pit_hist(pits, 10)

    if baseline_records:
        base = {pd_key(r.origin): r for r in baseline_records}
        la, lb = [], []
        for r, c in zip(valid, crps_vals):
            b = base.get(pd_key(r.origin))
            if b is None or len(b.actual) <= hi or not np.isfinite(b.actual[hi]):
                continue
            la.append(float(c))
            lb.append(_crps_at(b, hi))
        if len(la) >= 1:
            out["beats_random_walk"] = bool(np.mean(la) < np.mean(lb))
        if len(la) >= 3:
            stat, p = diebold_mariano(np.array(la), np.array(lb), h=max(math.ceil((hi + 1) / max(int(step), 1)), 1))
            out["dm_stat"], out["dm_pvalue"] = _f(stat), _f(p)
        if len(la) < len(valid):
            out["warnings"].append(f"{len(valid) - len(la)} origin(s) had no matching baseline record")
    return out


def pd_key(ts) -> Any:
    """Hashable origin key (pandas Timestamp is hashable; normalise via value if available)."""
    try:
        return ts.value
    except AttributeError:
        return ts
