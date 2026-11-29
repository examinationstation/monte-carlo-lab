"""Rolling-origin evaluation harness (the only place models are scored on a holdout).

NO LOOKAHEAD BY CONSTRUCTION: for origin row i the model object is created fresh, receives
`frame.iloc[:i + 1]` in fit() and nothing else. The realised y_k are read from the full frame only
AFTER predict() returned, and only to fill OriginRecord.actual.

Public API
----------
origin_seed(seed, origin_index) -> int          deterministic per-origin seed
select_origins(n_rows, holdout_days, step, max_origins, min_rows) -> np.ndarray of row indices
rolling_origin(frame, ppy, model_name, horizon, holdout_days, step, n_samples, seed, max_origins,
               model_options=None, progress=None, keep_samples=500) -> list[OriginRecord]
final_forecast(frame, ppy, model_name, horizon, n_samples, seed, model_options=None) -> ForecastOut
"""
from __future__ import annotations

import time

import numpy as np
import pandas as pd

from core.types import DEFAULT_N_SAMPLES, ForecastOut, OriginRecord, ProgressFn

from ._common import cancel_hook, check_cancel, target_paths
from .registry import get_model


def origin_seed(seed: int, origin_index: int) -> int:
    """Seed for the origin at row `origin_index`: SeedSequence([seed, origin_index]) -> uint32.
    Depends only on (seed, row), so a record is reproducible by hand from frame.iloc[:i+1]."""
    return int(np.random.SeedSequence([int(seed), int(origin_index)]).generate_state(1)[0])


def select_origins(n_rows: int, holdout_days: int, step: int, max_origins: int, min_rows: int,
                   horizon: int = 1) -> np.ndarray:
    """Row indices of the origins, ascending.

    Candidates: rows in the last `holdout_days` rows, every `step` counted back from the latest
    usable row n_rows-2 (an origin at the last row has no realised target), restricted to
    i + 1 >= min_rows (the model's min_obs). If more than max_origins remain, keep max_origins
    evenly spaced ones including the most recent."""
    if step < 1 or max_origins < 1:
        raise ValueError("step and max_origins must be >= 1")
    last = n_rows - 1 - int(horizon)
    first = max(n_rows - int(holdout_days), min_rows - 1, 0)
    if last < first:
        return np.empty(0, dtype=int)
    idx = np.arange(last, first - 1, -int(step))[::-1]
    if len(idx) > max_origins:
        sel = np.unique(np.round(np.linspace(0, len(idx) - 1, int(max_origins))).astype(int))
        idx = idx[sel]
    return idx.astype(int)


def rolling_origin(frame: pd.DataFrame, ppy: int, model_name: str, horizon: int, holdout_days: int,
                   step: int, n_samples: int = DEFAULT_N_SAMPLES, seed: int = 0, max_origins: int = 60,
                   model_options: dict | None = None, progress: ProgressFn | None = None,
                   keep_samples: int = 500, cancel=None) -> list[OriginRecord]:
    """Fit/predict a fresh model at each origin and attach the realised path.

    Every origin has a fully observed target (origin <= n_rows-1-horizon).
    NOTE on OriginRecord: quantiles and point come from ALL n_samples draws of the model,
    while samples is an evenly spaced subsample of at most keep_samples rows; CRPS and PIT
    (computed from samples) therefore use the subsample, interval/pinball metrics the full set.
    Records are ordered by origin. record.origin is frame.index[i]; actual is NaN beyond the end
    of the frame; samples are an evenly spaced subsample of at most `keep_samples` rows;
    fit_seconds times fit() only. Raises KeyError / NotImplementedError from get_model, and
    ValueError if the frame leaves no valid origin. `cancel` (callable -> bool) is polled before
    every origin and, through the ambient hook, once per epoch inside deep-model training; when it
    returns True backtest.Cancelled is raised."""
    with cancel_hook(cancel):
        return _rolling_origin(frame, ppy, model_name, horizon, holdout_days, step, n_samples, seed,
                               max_origins, model_options, progress, keep_samples)


def _rolling_origin(frame, ppy, model_name, horizon, holdout_days, step, n_samples, seed, max_origins,
                    model_options, progress, keep_samples):
    opts = dict(model_options or {})
    h = int(horizon)
    probe = get_model(model_name, **opts)
    origins = select_origins(len(frame), holdout_days, step, max_origins, int(probe.min_obs), h)
    if len(origins) == 0:
        raise ValueError(f"no valid origins: {len(frame)} rows, holdout_days={holdout_days}, "
                         f"min_obs={probe.min_obs}")
    targets = target_paths(frame["adj_close"].to_numpy(), h)       # read only after predict
    records: list[OriginRecord] = []
    every = max(1, len(origins) // 50)
    for j, i in enumerate(origins):
        check_cancel()
        train = frame.iloc[: i + 1]                                 # the ONLY rows the model sees
        model = get_model(model_name, **opts)
        t0 = time.perf_counter()
        model.fit(train, ppy)
        fit_s = time.perf_counter() - t0
        out = model.predict(h, int(n_samples), origin_seed(seed, int(i)))
        s = np.asarray(out.samples, dtype=np.float64)
        if len(s) > keep_samples:
            s = s[np.linspace(0, len(s) - 1, int(keep_samples)).round().astype(int)]
        records.append(OriginRecord(
            model=model_name, origin=frame.index[i], actual=targets[i].copy(),
            point=np.asarray(out.point, dtype=np.float64).copy(),
            quantiles={q: np.asarray(v, dtype=np.float64).copy() for q, v in out.quantiles.items()},
            samples=s.copy(), fit_seconds=fit_s, warnings=list(out.warnings)))
        if progress is not None and (j % every == 0 or j == len(origins) - 1):
            progress(100.0 * (j + 1) / len(origins), f"{model_name}: origin {j + 1}/{len(origins)}")
    return records


def final_forecast(frame: pd.DataFrame, ppy: int, model_name: str, horizon: int,
                   n_samples: int = DEFAULT_N_SAMPLES, seed: int = 0, model_options: dict | None = None) -> ForecastOut:
    """Fit on ALL rows of `frame` and forecast forward from its last row (the chart forecast)."""
    model = get_model(model_name, **dict(model_options or {}))
    model.fit(frame, ppy)
    return model.predict(int(horizon), int(n_samples), int(seed))
