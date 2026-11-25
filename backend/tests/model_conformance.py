"""Reusable conformance harness for forecasting models (contract rev 4).

    from model_conformance import run_model_conformance, make_frame
    run_model_conformance("random_walk")

Every model in `models.registry.available()` must pass every check (tests/test_model_conformance.py
parametrises over the registry).
"""
from __future__ import annotations

import json

import numpy as np
import pandas as pd

from core.types import FORECAST_QUANTILES, PRICE_COLUMNS, ForecastOut
from models.evaluate import origin_seed, rolling_origin
from models.features import build_features
from models.registry import get_model

N_ROWS = 1500
H, N = 10, 1000


def make_frame(n: int = N_ROWS, seed: int = 0, ppy: int = 252) -> pd.DataFrame:
    """Realistic synthetic OHLCV: GARCH(1,1)-t daily returns (long-run vol ~1.2%), small drift,
    overnight gaps, intraday range, lognormal volume. Equity: business days; ppy=365: calendar days."""
    rng = np.random.default_rng(seed)
    idx = (pd.date_range("2016-01-01", periods=n, freq="D", tz="UTC") if ppy == 365
           else pd.bdate_range("2016-01-04", periods=n, tz="UTC"))
    df_t = 6.0
    eps = rng.standard_t(df_t, n) * np.sqrt((df_t - 2) / df_t)
    omega, alpha, beta = 0.012 ** 2 * 0.05, 0.08, 0.87
    r = np.empty(n)
    var = omega / (1 - alpha - beta)
    for t in range(n):
        r[t] = 0.0003 + np.sqrt(var) * eps[t]
        var = omega + alpha * (r[t] - 0.0003) ** 2 + beta * var
    close = 100.0 * np.exp(np.cumsum(r))
    prev = np.concatenate([[100.0], close[:-1]])
    opn = prev * np.exp(rng.normal(0, 0.002, n))
    rng_amp = np.abs(r) + 0.004 * np.abs(rng.standard_normal(n))
    high = np.maximum(opn, close) * np.exp(rng_amp * rng.uniform(0.2, 1.0, n))
    low = np.minimum(opn, close) * np.exp(-rng_amp * rng.uniform(0.2, 1.0, n))
    vol = np.exp(rng.normal(15.0, 0.4, n)) * (1 + 20 * np.abs(r))
    return pd.DataFrame({"open": opn, "high": high, "low": low, "close": close, "adj_close": close,
                         "volume": vol}, index=idx)[list(PRICE_COLUMNS)]


def _sample_cdf_check(samples: np.ndarray, vals: np.ndarray, p: float, tag: str, k_se: float = 4.0):
    """|F_hat(vals) - p| in probability space vs the binomial SE. Returns the per-horizon z."""
    n = samples.shape[0]
    se = np.sqrt(p * (1 - p) / n)
    F = np.mean(samples <= vals[None, :] + 1e-12, axis=0)
    z = np.abs(F - p) / se
    return z


def _check_forecast(out: ForecastOut, name: str, h: int, n: int, tag: str) -> None:
    assert isinstance(out, ForecastOut), f"{tag}: predict must return ForecastOut"
    s = out.samples
    assert isinstance(s, np.ndarray) and s.dtype == np.float64, f"{tag}: samples must be float64 ndarray"
    assert s.shape == (n, h), f"{tag}: samples shape {s.shape}, need {(n, h)}"
    assert np.isfinite(s).all(), f"{tag}: non-finite samples"
    assert out.point.shape == (h,) and out.point.dtype == np.float64 and np.isfinite(out.point).all(), \
        f"{tag}: point must be finite float64 ({h},)"
    assert set(out.quantiles) == set(FORECAST_QUANTILES), \
        f"{tag}: quantile keys {sorted(out.quantiles)} != {FORECAST_QUANTILES}"
    prev = None
    for q in FORECAST_QUANTILES:                      # exact float keys, ascending
        v = out.quantiles[q]
        assert v.shape == (h,) and v.dtype == np.float64 and np.isfinite(v).all(), \
            f"{tag}: quantile {q} must be finite float64 ({h},)"
        if prev is not None:
            assert (v >= prev - 1e-12).all(), f"{tag}: quantiles not monotone at {q}"
        prev = v
    assert out.model == name, f"{tag}: ForecastOut.model {out.model!r} != {name!r}"
    assert isinstance(out.warnings, list) and all(isinstance(w, str) for w in out.warnings)
    json.dumps(out.notes, allow_nan=False)            # JSON-safe
    assert out.notes.get("point") in ("median", "mean"), f"{tag}: notes['point'] must be 'median' or 'mean'"
    # quantiles consistent with samples: in probability space, 4 SE each and >= 85% within 2 SE
    zs = np.concatenate([_sample_cdf_check(s, out.quantiles[q], q, tag) for q in FORECAST_QUANTILES])
    assert zs.max() <= 4.0, f"{tag}: quantile inconsistent with samples (max z {zs.max():.2f} > 4)"
    assert (zs <= 2.0).mean() >= 0.85, f"{tag}: quantiles drift from samples ({(zs <= 2).mean():.2f} within 2 SE)"
    # point consistency
    if out.notes["point"] == "median":
        z = _sample_cdf_check(s, out.point, 0.5, tag)
        assert z.max() <= 5.0 and (z <= 2.0).mean() >= 0.85, f"{tag}: point is not the sample median"
    else:
        se = s.std(axis=0, ddof=1) / np.sqrt(n)
        z = np.abs(s.mean(axis=0) - out.point) / np.where(se > 0, se, 1.0)
        assert z.max() <= 5.0 and (z <= 2.0).mean() >= 0.85, f"{tag}: point is not the sample mean"


def _same(a: ForecastOut, b: ForecastOut) -> bool:
    return (np.array_equal(a.samples, b.samples) and np.array_equal(a.point, b.point)
            and all(np.array_equal(a.quantiles[q], b.quantiles[q]) for q in FORECAST_QUANTILES))


def run_model_conformance(name: str, options: dict | None = None) -> dict:
    """Run every check for registry model `name`; raises AssertionError on the first violation."""
    opts = dict(options or {})
    checks: list[str] = []
    frame = make_frame()
    ppy = 252
    model = get_model(name, **opts)
    assert model.name == name, f"model.name {model.name!r} != registry name {name!r}"
    assert isinstance(model.min_obs, int) and model.min_obs >= 2
    assert isinstance(model.uses_features, bool)

    # predict before fit / frame shorter than min_obs
    try:
        get_model(name, **opts).predict(H, 10, 0)
    except ValueError:
        checks.append("predict-before-fit")
    else:
        raise AssertionError("predict before fit must raise ValueError")
    try:
        get_model(name, **opts).fit(frame.iloc[: model.min_obs - 1], ppy)
    except ValueError:
        checks.append("short-frame")
    else:
        raise AssertionError(f"fit on {model.min_obs - 1} rows (< min_obs) must raise ValueError")

    # shapes / dtypes / quantiles / point
    assert model.fit(frame, ppy) is model, "fit must return self"
    out = model.predict(H, N, 7)
    _check_forecast(out, name, H, N, "base")
    checks.append("shapes+quantiles+point")

    # determinism: same seed identical (same object and a fresh fit), different seed differs
    assert _same(out, model.predict(H, N, 7)), "same seed on the same fitted model must be identical"
    fresh = get_model(name, **opts).fit(frame, ppy).predict(H, N, 7)
    assert _same(out, fresh), "fit must be deterministic: fresh fit + same seed must be identical"
    other = model.predict(H, N, 8)
    assert not np.array_equal(out.samples, other.samples), "a different seed must change the samples"
    checks.append("determinism")

    # other horizons / sample counts
    for h2, n2 in ((1, 200), (30, 300)):
        _check_forecast(model.predict(h2, n2, 3), name, h2, n2, f"h={h2}")
    checks.append("horizons")

    # LOOKAHEAD via rolling_origin: (a) matches a manual slice, (b) unchanged if future rows change
    kw = dict(ppy=ppy, model_name=name, horizon=5, holdout_days=60, step=20, n_samples=200, seed=11,
              max_origins=3, model_options=opts, keep_samples=200)
    recs = rolling_origin(frame, **kw)
    assert len(recs) >= 2, "expected >= 2 origins in the lookahead check"
    for rec in recs:
        i = frame.index.get_loc(rec.origin)
        man = get_model(name, **opts).fit(frame.iloc[: i + 1], ppy).predict(5, 200, origin_seed(11, i))
        assert np.array_equal(rec.samples, man.samples) and np.array_equal(rec.point, man.point), \
            "rolling_origin record differs from a manual fit on frame[:origin+1]"
    i0 = frame.index.get_loc(recs[0].origin)
    fut = frame.copy()
    # replace the future by its MIRROR image (returns negated): realistic scale, different path
    lp = np.log(frame["adj_close"].to_numpy())
    mirror = lp[i0] - (lp[i0 + 1:] - lp[i0])
    ratio = np.exp(mirror - lp[i0 + 1:])
    for col in ("open", "high", "low", "close", "adj_close"):
        fut.iloc[i0 + 1:, fut.columns.get_loc(col)] *= ratio
    fut.iloc[i0 + 1:, fut.columns.get_loc("volume")] *= 7.0
    assert not np.allclose(fut["adj_close"].to_numpy()[i0 + 1:], frame["adj_close"].to_numpy()[i0 + 1:])
    recs2 = rolling_origin(fut, **kw)
    assert recs2[0].origin == recs[0].origin
    assert np.array_equal(recs[0].samples, recs2[0].samples) and np.array_equal(recs[0].point, recs2[0].point) \
        and all(np.array_equal(recs[0].quantiles[q], recs2[0].quantiles[q]) for q in FORECAST_QUANTILES), \
        "LOOKAHEAD: forecast at an origin changed when rows AFTER the origin were altered"
    checks.append("lookahead")

    # features are causal (only for models that use them)
    if model.uses_features:
        a = build_features(frame, ppy)
        b = build_features(fut, ppy)
        pd.testing.assert_frame_equal(a.iloc[: i0 + 1], b.iloc[: i0 + 1], check_exact=True)
        checks.append("feature-shift")
    return {"model": name, "checks": checks}
