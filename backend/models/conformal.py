"""Online (expanding-window) conformal recalibration of forecast intervals, CQR-style.

Romano, Patterson & Candes (2019), "Conformalized Quantile Regression". The base interval for
horizon k is [q_lo, q_hi] = [q0.05, q0.95] (a nominal 90% interval); the miscoverage target is
`alpha` (0.10 matches those bands; other alphas still target 1-alpha coverage of the widened band).

For origin i and horizon k the calibration set is
    C_k(i) = { j : row_j + k <= row_i  and  actual_j[k] is finite }
i.e. ONLY forecasts whose realised y_k was already observable at origin i (the purge rule: an
origin j made `k` rows ago has its horizon-k outcome known only after k rows). Scores use the
RAW (un-recalibrated) base forecasts:
    s_j = max(q_lo_j - y_j, y_j - q_hi_j)
    qhat = the ceil((n+1)(1-alpha))/n empirical quantile of {s_j}  (= the (1-alpha)(1+1/n) level,
           capped at the maximum score)
New band = [q_lo - qhat, q_hi + qhat] (qhat may be negative: intervals can shrink, floored so the
band keeps >= 10% of its half-width on each side of the median).

CONSISTENT SAMPLES: the recalibration is applied to the whole forecast as a monotone
piecewise-affine map about the median m (per horizon):
    x -> m + f_lo (x - m)   for x < m,        x -> m + f_hi (x - m)   for x >= m
    f_lo = (m - q_lo + qhat) / (m - q_lo),    f_hi = (q_hi + qhat - m) / (q_hi - m)
Quantiles of the transformed samples equal the transformed quantiles (monotone map), q0.05 / q0.95
become exactly q_lo - qhat / q_hi + qhat, the median and point are unchanged, so CRPS and PIT
computed from the new samples reflect the recalibration.

Origins with fewer than `min_calib` calibration points at a horizon are left unchanged at that
horizon; a record with no calibrated horizon gets the warning UNCALIBRATED_WARNING.

`index` (the frame's DatetimeIndex) maps origin dates to row numbers. Without it a conservative
fallback is used (business-day counts, which never exceed the true row distance, so a score is
never used earlier than allowed; it may delay some for crypto).
"""
from __future__ import annotations

import dataclasses
from typing import Any

import numpy as np
import pandas as pd

from core.types import FORECAST_QUANTILES, OriginRecord

UNCALIBRATED_WARNING = "conformal: not applied (fewer than min_calib known outcomes)"
_Q_LO, _Q_MED, _Q_HI = FORECAST_QUANTILES[0], FORECAST_QUANTILES[2], FORECAST_QUANTILES[-1]


def _rows(origins: list[pd.Timestamp], index: pd.DatetimeIndex | None) -> np.ndarray:
    if index is not None:
        pos = index.get_indexer(pd.DatetimeIndex(origins))
        if (pos < 0).any():
            raise ValueError("some record origins are not in `index`")
        return pos.astype(int)
    days = pd.DatetimeIndex(origins).tz_localize(None) if pd.DatetimeIndex(origins).tz is not None \
        else pd.DatetimeIndex(origins)
    d0 = days[0].to_datetime64().astype("datetime64[D]")
    return np.array([int(np.busday_count(d0, d.to_datetime64().astype("datetime64[D]"))) for d in days])


def conformalize(records: list[OriginRecord], alpha: float = 0.10, min_calib: int = 20,
                 index: pd.DatetimeIndex | None = None) -> tuple[list[OriginRecord], dict[str, Any]]:
    """Return (new_records, info). `records` must be one model's rolling_origin output, ascending
    by origin. Inputs are not modified.

    info = {"applied_from_origin": ISO str | None  (first origin where any horizon was recalibrated),
            "widen_factors_by_h": [mean(new width / old width) per horizon, None if never applied],
            "n_applied": records recalibrated at >= 1 horizon, "n_records", "alpha", "min_calib"}."""
    if not 0.0 < alpha < 1.0:
        raise ValueError("alpha must be in (0, 1)")
    info: dict[str, Any] = {"applied_from_origin": None, "widen_factors_by_h": [], "n_applied": 0,
                            "n_records": len(records), "alpha": alpha, "min_calib": int(min_calib)}
    if not records:
        return [], info
    R, h = len(records), len(records[0].actual)
    rows = _rows([r.origin for r in records], index)
    if (np.diff(rows) <= 0).any():
        raise ValueError("records must be strictly ascending by origin")
    lo = np.stack([r.quantiles[_Q_LO] for r in records])
    med = np.stack([r.quantiles[_Q_MED] for r in records])
    hi = np.stack([r.quantiles[_Q_HI] for r in records])
    y = np.stack([r.actual for r in records])
    with np.errstate(invalid="ignore"):
        S = np.maximum(lo - y, y - hi)                           # NaN where y is NaN
    ks = np.arange(1, h + 1)
    cols = np.arange(h)
    qhat = np.zeros((R, h))
    active = np.zeros((R, h), dtype=bool)
    for i in range(1, R):
        known = (rows[:i, None] + ks[None, :] <= rows[i]) & np.isfinite(S[:i])
        n = known.sum(axis=0)
        ok = n >= max(int(min_calib), 1)
        if not ok.any():
            continue
        srt = np.sort(np.where(known, S[:i], np.inf), axis=0)    # unknowns sort to the end
        idx = np.minimum(np.ceil((n + 1) * (1.0 - alpha)).astype(int) - 1, np.maximum(n - 1, 0))
        qhat[i] = np.where(ok, srt[idx, cols], 0.0)
        active[i] = ok
    # keep the band from inverting: |shrink| <= 90% of the smaller half-width
    floor = -0.9 * np.minimum(med - lo, hi - med)
    qhat = np.where(active, np.maximum(qhat, floor), 0.0)

    new: list[OriginRecord] = []
    ratios: list[list[float]] = [[] for _ in range(h)]
    for i, r in enumerate(records):
        if not active[i].any():
            new.append(dataclasses.replace(r, warnings=list(r.warnings) + [UNCALIBRATED_WARNING]))
            continue
        m, q = med[i], qhat[i]
        dl, dh = m - lo[i], hi[i] - m
        with np.errstate(divide="ignore", invalid="ignore"):
            f_lo = np.where(dl > 0, (dl + q) / dl, 1.0)
            f_hi = np.where(dh > 0, (dh + q) / dh, 1.0)

        def warp(a: np.ndarray) -> np.ndarray:
            d = a - m
            return m + np.where(d < 0, f_lo * d, f_hi * d)

        quantiles = {k: (warp(v) if k != _Q_MED else v.copy()) for k, v in r.quantiles.items()}
        new.append(dataclasses.replace(r, quantiles=quantiles, samples=warp(r.samples),
                                       point=r.point.copy(), warnings=list(r.warnings)))
        width = hi[i] - lo[i]
        for k in range(h):
            if active[i, k] and width[k] > 0:
                ratios[k].append((width[k] + 2 * q[k]) / width[k])
    applied = active.any(axis=1)
    info["n_applied"] = int(applied.sum())
    if applied.any():
        info["applied_from_origin"] = pd.Timestamp(records[int(np.argmax(applied))].origin).isoformat()
    info["widen_factors_by_h"] = [float(np.mean(v)) if v else None for v in ratios]
    return new, info
