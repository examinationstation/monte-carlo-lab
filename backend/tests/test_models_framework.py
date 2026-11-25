"""Registry, shared helpers, features, make_supervised, rolling_origin, conformal."""
import json
import time

import numpy as np
import pandas as pd
import pytest

from core.types import FORECAST_QUANTILES, ForecastOut
from model_conformance import make_frame
from models import registry
from models._common import (
    ReturnsModel, check_fitted, forecast_from_samples, normal_path_samples, student_t_path_samples,
    target_paths,
)
from models.conformal import UNCALIBRATED_WARNING, conformalize
from models.evaluate import final_forecast, origin_seed, rolling_origin, select_origins
from models.features import (
    atr, build_features, feature_names, latest_features, macd_hist, make_supervised, rsi, volume_zscore,
)


# ------------------------------------------------------------------ registry
def test_registry_specs_and_errors():
    assert list(registry._SPECS) == [
        "random_walk", "drift", "hist_mean", "arima", "ets", "garch_vol", "bayes_drift", "hybrid_mc",
        "quantile_reg", "lightgbm", "random_forest", "ensemble", "lstm", "gru", "tft_lite"]
    with pytest.raises(KeyError, match="random_walk"):
        registry.get_model("nope")
    with pytest.raises(KeyError):
        registry.describe("nope")
    assert {"random_walk", "drift", "hist_mean"} <= set(registry.available())
    for name in registry._SPECS:
        if name not in registry.available():
            with pytest.raises(NotImplementedError, match="not implemented yet"):
                registry.get_model(name)


def test_registry_missing_class_and_cache(monkeypatch):
    monkeypatch.setitem(registry._SPECS, "ghost", "models.baselines:NoSuchClass")
    monkeypatch.setitem(registry._SPECS, "ghost2", "models.no_such_module:X")
    registry.available.cache_clear()
    try:
        assert "ghost" not in registry.available() and "ghost2" not in registry.available()
        for g in ("ghost", "ghost2"):
            with pytest.raises(NotImplementedError):
                registry.get_model(g)
            d = registry.describe(g)
            assert d["available"] is False and d["min_obs"] is None
    finally:
        monkeypatch.undo()
        registry.available.cache_clear()
    assert "ghost" not in registry.available()


def test_describe_available():
    d = registry.describe("random_walk")
    assert set(d) == {"name", "available", "uses_features", "min_obs", "description"}
    assert d["available"] and d["uses_features"] is False and d["min_obs"] == 30 and d["description"]
    assert registry.get_model("random_walk", window=100).window == 100
    json.dumps(d)


# ------------------------------------------------------------------ _common
def test_target_paths_known_answer():
    p = np.array([100.0, 110.0, 99.0, 99.0])
    t = target_paths(p, 2)
    assert t.shape == (4, 2) and t.dtype == np.float64
    assert t[0, 0] == pytest.approx(np.log(1.1)) and t[0, 1] == pytest.approx(np.log(0.99))
    assert t[1, 0] == pytest.approx(np.log(0.9)) and t[1, 1] == pytest.approx(np.log(0.9))
    assert t[2, 0] == 0.0 and np.isnan(t[2, 1]) and np.isnan(t[3]).all()
    with pytest.raises(ValueError):
        target_paths(p, 0)


def test_forecast_from_samples_keys_and_point():
    rng = np.random.default_rng(0)
    s = rng.standard_normal((500, 4))
    out = forecast_from_samples("m", s, notes={"a": np.float64(1.5), "b": np.arange(2)})
    assert list(out.quantiles) == list(FORECAST_QUANTILES)          # exact float keys
    for q in FORECAST_QUANTILES:
        assert np.array_equal(out.quantiles[q], np.quantile(s, q, axis=0))
    assert np.array_equal(out.point, out.quantiles[0.5]) and out.notes["point"] == "median"
    assert out.notes["a"] == 1.5 and out.notes["b"] == [0, 1]
    json.dumps(out.notes)
    mean = forecast_from_samples("m", s, point="mean")
    assert np.allclose(mean.point, s.mean(0)) and mean.notes["point"] == "mean"
    with pytest.raises(ValueError):
        forecast_from_samples("m", np.array([[np.nan, 1.0], [0.0, 1.0]]))


def test_path_samples_moments():
    rng = np.random.default_rng(1)
    n, h, mu, sd = 200_000, 5, 0.001, 0.02
    for f in (normal_path_samples, student_t_path_samples):
        s = f(mu, sd, h, n, rng)
        assert s.shape == (n, h) and s.dtype == np.float64
        k = np.arange(1, h + 1)
        # SE of a mean: sd*sqrt(k)/sqrt(n) ~ 1e-4; allow 5 SE
        assert np.all(np.abs(s.mean(0) - mu * k) < 5 * sd * np.sqrt(k) / np.sqrt(n))
        # var(y_k) = k sd^2 ; SE of a variance ~ var*sqrt(2/n) (more for t): 3% tolerance
        assert np.allclose(s.var(0), k * sd**2, rtol=0.03)
    s = normal_path_samples(np.full(3, 0.01), np.array([0.0, 0.0, 0.0]), 3, 4, rng)   # per-step arrays
    assert np.allclose(s, np.cumsum(np.full((4, 3), 0.01), axis=1))
    with pytest.raises(ValueError):
        student_t_path_samples(0, 0.01, 3, 10, rng, df=2.0)
    with pytest.raises(ValueError):
        normal_path_samples(0, np.ones(2), 3, 10, rng)


def test_check_fitted_and_base_class():
    class M(ReturnsModel):
        name, min_obs = "m", 5

        def _fit(self, r, ppy):
            self.k = len(r)

        def _predict(self, h, n, rng):
            return forecast_from_samples(self.name, rng.standard_normal((n, h)))

    m = M()
    with pytest.raises(ValueError, match="before fit"):
        m.predict(3, 10, 0)
    with pytest.raises(ValueError, match="need >= 5"):
        m.fit(make_frame(4), 252)
    assert m.fit(make_frame(50), 252).predict(3, 10, 0).samples.shape == (10, 3)
    with pytest.raises(ValueError):
        check_fitted(object())


# ------------------------------------------------------------------ features
def test_rsi_hand_computed():
    # closes 10, 11, 10.5, 11.5, 11, 12 ; n = 3 ; diffs +1, -.5, +1, -.5, +1
    # t=3: avgU = (1+0+1)/3 = 2/3, avgD = .5/3 = 1/6 -> RS 4 -> RSI 80
    # t=4: avgU = (2/3*2+0)/3 = 4/9, avgD = (1/6*2+.5)/3 = 5/18 -> RS 1.6 -> RSI 100-100/2.6
    # t=5: avgU = (4/9*2+1)/3 = 17/27, avgD = (5/18*2+0)/3 = 5/27 -> RS 3.4 -> RSI 100-100/4.4
    c = pd.Series([10, 11, 10.5, 11.5, 11, 12.0])
    r = rsi(c, 3)
    assert r.iloc[:3].isna().all()
    assert r.iloc[3] == pytest.approx(80.0)
    assert r.iloc[4] == pytest.approx(100 - 100 / 2.6)
    assert r.iloc[5] == pytest.approx(100 - 100 / 4.4)
    assert rsi(pd.Series(np.arange(1.0, 30.0)), 14).iloc[-1] == 100.0        # only gains
    assert rsi(pd.Series(np.ones(30)), 14).iloc[-1] == 50.0                  # flat


def test_macd_matches_independent_ema_loop():
    f = make_frame(300)
    c = f["adj_close"].to_numpy()

    def ema(x, span):                      # textbook recursion, started at the first value
        a, out = 2.0 / (span + 1), np.empty(len(x))
        out[0] = x[0]
        for t in range(1, len(x)):
            out[t] = a * x[t] + (1 - a) * out[t - 1]
        return out

    macd = ema(c, 12) - ema(c, 26)
    hist = macd - ema(macd, 9)
    got = build_features(f, 252)["macd_hist"].to_numpy()
    assert np.isnan(got[:33]).all() and np.isfinite(got[33:]).all()
    assert np.allclose(got[33:], (hist / c)[33:], rtol=1e-10, atol=1e-12)


def test_atr_hand_computed_and_volume_z():
    h = pd.Series([11.0, 12, 13, 12.5]); l = pd.Series([9.0, 10, 11, 11.0]); c = pd.Series([10.0, 11, 12, 12.0])
    # TR: 2, max(2,|12-10|,|10-10|)=2, max(2,|13-11|,|11-11|)=2, max(1.5,|12.5-12|,|11-12|)=1.5; n=3
    a = atr(h, l, c, 3)
    assert a.iloc[:2].isna().all() and a.iloc[2] == pytest.approx(2.0)
    assert a.iloc[3] == pytest.approx((2.0 * 2 + 1.5) / 3)
    assert (volume_zscore(pd.Series(np.zeros(50))).dropna() == 0).all()
    v = pd.Series(np.r_[np.full(30, 100.0), [1000.0]])
    z = volume_zscore(v)
    assert z.iloc[-1] > 3 and z.iloc[:20].isna().all()


def test_features_shape_columns_and_calendars():
    f = make_frame(400)
    X = build_features(f, 252)
    assert list(X.columns) == feature_names(252) and X.index.equals(f.index) and (X.dtypes == np.float64).all()
    assert "dow_0" in X and "weekend" not in X and (X[[f"dow_{i}" for i in range(5)]].sum(axis=1) == 1).all()
    assert X.iloc[300:].notna().all().all()
    fc = make_frame(400, ppy=365)
    Xc = build_features(fc, 365)
    assert "weekend" in Xc and "dow_0" not in Xc
    assert np.array_equal(Xc["weekend"].to_numpy(), (fc.index.day_of_week >= 5).astype(float))
    z = f.copy()
    z["volume"] = 0.0
    assert (build_features(z, 252)["vol_z_21"].iloc[30:] == 0).all()
    assert feature_names(365) != feature_names(252)


def test_features_are_causal():
    f = make_frame(500)
    t = 300
    g = f.copy()
    rng = np.random.default_rng(0)
    for col in ("open", "high", "low", "close", "adj_close", "volume"):
        g.iloc[t + 1:, g.columns.get_loc(col)] *= np.exp(rng.normal(0, 0.3, len(g) - t - 1))
    a, b = build_features(f, 252), build_features(g, 252)
    pd.testing.assert_frame_equal(a.iloc[: t + 1], b.iloc[: t + 1], check_exact=True)
    assert not a.iloc[t + 1:].equals(b.iloc[t + 1:])               # the test can fail
    # features at the origin of a truncated frame equal the full-frame row
    pd.testing.assert_series_equal(latest_features(f.iloc[: t + 1], 252), a.iloc[t], check_names=False)
    with pytest.raises(ValueError, match="NaN"):
        latest_features(f.iloc[:30], 252)


def test_make_supervised_purge():
    f = make_frame(600)
    h, origin = 7, 449
    frame = f.iloc[: origin + 1]
    X, Y = make_supervised(frame, 252, h)
    rows = f.index.get_indexer(X.index)
    assert rows.max() <= origin - h                                 # t + h <= origin
    assert list(Y.columns) == [f"y_{k}" for k in range(1, h + 1)] and X.index.equals(Y.index)
    assert not X.isna().any().any() and not Y.isna().any().any()
    # targets equal the realised paths computed independently from the prices
    lp = np.log(f["adj_close"].to_numpy())
    r = rows[-1]
    assert np.allclose(Y.iloc[-1].to_numpy(), lp[r + 1: r + h + 1] - lp[r])
    # modifying prices AFTER the origin cannot change X, Y built from the truncated frame
    g = f.copy()
    g.iloc[origin + 1:, g.columns.get_loc("adj_close")] *= 3.0
    X2, Y2 = make_supervised(g.iloc[: origin + 1], 252, h)
    pd.testing.assert_frame_equal(X, X2)
    pd.testing.assert_frame_equal(Y, Y2)
    # whereas the full-frame version would leak: its last training rows reach past the origin
    Xl, Yl = make_supervised(g, 252, h)
    assert f.index.get_indexer(Xl.index).max() > origin - h


# ------------------------------------------------------------------ rolling_origin
def _kw(**over):
    d = dict(ppy=252, model_name="random_walk", horizon=5, holdout_days=100, step=5, n_samples=300,
             seed=3, max_origins=100)
    d.update(over)
    return d


def test_select_origins():
    o = select_origins(1000, 100, 10, 100, 30)
    assert o[-1] == 998 and o[0] >= 900 and np.all(np.diff(o) == 10)
    c = select_origins(1000, 100, 1, 10, 30)
    assert len(c) == 10 and c[-1] == 998 and c[0] == 900
    assert len(select_origins(40, 1000, 1, 100, 30)) == 10      # min_obs binds: rows 29..38
    assert select_origins(40, 1000, 1, 100, 30)[0] == 29
    assert len(select_origins(10, 100, 1, 100, 30)) == 0


def test_rolling_origin_basic_and_actuals():
    f = make_frame(600)
    recs = rolling_origin(f, **_kw())
    assert len(recs) == 19 and recs[0].model == "random_walk"
    lp = np.log(f["adj_close"].to_numpy())
    for r in recs:
        i = f.index.get_loc(r.origin)
        want = np.full(5, np.nan)
        m = min(5, len(f) - 1 - i)
        want[:m] = lp[i + 1: i + 1 + m] - lp[i]
        assert np.array_equal(r.actual, want, equal_nan=True)
        assert r.samples.shape == (300, 5) and r.fit_seconds >= 0 and set(r.quantiles) == set(FORECAST_QUANTILES)
    assert recs[-1].origin == f.index[-1 - 5]                       # last origin has a full h=5 target
    assert all(np.isfinite(r.actual).all() for r in recs)            # D4: no NaN actuals
    assert select_origins(1000, 100, 1, 10, 30, horizon=20)[-1] == 979
    assert len(rolling_origin(f, **_kw(keep_samples=50))[0].samples) == 50
    assert len(rolling_origin(f, **_kw(max_origins=4))) == 4
    ticks = []
    rolling_origin(f, **_kw(progress=lambda p, s: ticks.append(p)))
    assert ticks[-1] == 100.0 and len(ticks) <= 52
    with pytest.raises(ValueError, match="no valid origins"):
        rolling_origin(f.iloc[:10], **_kw())


def test_rolling_origin_deterministic_and_seeded():
    f = make_frame(600)
    a, b = rolling_origin(f, **_kw()), rolling_origin(f, **_kw())
    c = rolling_origin(f, **_kw(seed=4))
    for x, y in zip(a, b):
        assert np.array_equal(x.samples, y.samples) and np.array_equal(x.quantiles[0.95], y.quantiles[0.95])
    assert not np.array_equal(a[0].samples, c[0].samples)
    assert origin_seed(3, 10) == origin_seed(3, 10) != origin_seed(3, 11) != origin_seed(4, 10)
    # same origin, different holdout window -> same record (seed depends only on (seed, row))
    d = rolling_origin(f, **_kw(holdout_days=60, step=5))
    by_o = {x.origin: x for x in a}
    shared = [r for r in d if r.origin in by_o]
    assert shared and all(np.array_equal(r.samples, by_o[r.origin].samples) for r in shared)


def test_rolling_origin_no_lookahead_future_edit():
    f = make_frame(600)
    a = rolling_origin(f, **_kw(model_name="drift"))
    g = f.copy()
    i3 = f.index.get_loc(a[3].origin)
    g.iloc[i3 + 1:, g.columns.get_loc("adj_close")] *= np.exp(np.random.default_rng(0).normal(0, 0.2, len(g) - i3 - 1))
    b = rolling_origin(g, **_kw(model_name="drift"))
    for x, y in zip(a[:4], b[:4]):                    # origins <= i3 are unaffected
        assert np.array_equal(x.samples, y.samples) and np.array_equal(x.point, y.point)
    assert not np.array_equal(a[5].point, b[5].point) or not np.array_equal(a[5].actual, b[5].actual)


def test_registry_names_and_final_forecast_options():
    assert registry.names() == list(registry._SPECS) and len(registry.names()) == 15
    f = make_frame(300)
    a = final_forecast(f, 252, 'random_walk', 5, 200, 1, model_options={'dist': 'bootstrap'})
    assert a.notes['dist'] == 'bootstrap'
    assert final_forecast(f, 252, 'random_walk', 5).samples.shape == (1000, 5)


def test_final_forecast_and_unknown_model(monkeypatch):
    f = make_frame(300)
    out = final_forecast(f, 252, "random_walk", 10, 500, 1)
    assert isinstance(out, ForecastOut) and out.samples.shape == (500, 10)
    assert np.array_equal(out.samples, final_forecast(f, 252, "random_walk", 10, 500, 1).samples)
    with pytest.raises(KeyError):
        rolling_origin(f, **_kw(model_name="nope"))
    # a declared model whose module is missing -> NotImplementedError (works with or without torch)
    monkeypatch.setitem(registry._SPECS, "lstm", "models._no_such_module:LSTM")
    with pytest.raises(NotImplementedError):
        final_forecast(f, 252, "lstm", 5, 10, 0)


def test_rolling_origin_speed_60_origins():
    f = make_frame(2500, seed=2) if False else make_frame(1500)
    t0 = time.perf_counter()
    recs = rolling_origin(f, 252, "random_walk", 20, holdout_days=700, step=10, n_samples=1000, seed=0,
                          max_origins=60)
    dt = time.perf_counter() - t0
    print(f"rolling_origin random_walk: {len(recs)} origins, h=20, n=1000 -> {dt:.3f}s")
    assert len(recs) == 60 and dt < 2.0


# ------------------------------------------------------------------ conformal
def _iid_frame(n, sigma, mu=0.0, seed=0):
    rng = np.random.default_rng(seed)
    idx = pd.bdate_range("2010-01-04", periods=n, tz="UTC")
    c = 100 * np.exp(np.cumsum(mu + sigma * rng.standard_normal(n)))
    return pd.DataFrame({"open": c, "high": c, "low": c, "close": c, "adj_close": c, "volume": 1.0}, index=idx)


class OverConfident(ReturnsModel):
    """Zero-drift normal model whose sigma is HALF the window's std (true sigma = 2x the model's)."""
    name, min_obs = "overconf", 30

    def _fit(self, r, ppy):
        self.s = 0.5 * r[-252:].std(ddof=1)

    def _predict(self, h, n, rng):
        return forecast_from_samples(self.name, normal_path_samples(0.0, self.s, h, n, rng))


def _cover(recs, k):
    y = np.array([r.actual[k] for r in recs])
    lo = np.array([r.quantiles[0.05][k] for r in recs])
    hi = np.array([r.quantiles[0.95][k] for r in recs])
    ok = np.isfinite(y)
    return float(np.mean((y[ok] >= lo[ok]) & (y[ok] <= hi[ok]))), int(ok.sum())


def test_conformal_fixes_overconfident_model(monkeypatch):
    monkeypatch.setitem(registry._SPECS, "overconf", "test_models_framework:OverConfident")
    f = _iid_frame(1200, 0.01)
    recs = rolling_origin(f, 252, "overconf", 5, holdout_days=1000, step=1, n_samples=400, seed=1,
                          max_origins=1000, keep_samples=400)
    assert len(recs) >= 300
    # P(|Z| < 1.645/2) = 0.589, so raw coverage ~0.6 (SE ~ 1.6% at n~1000 incl. window noise)
    for k in (0, 4):
        raw, n = _cover(recs, k)
        assert 0.52 <= raw <= 0.68, (k, raw)
    new, info = conformalize(recs, alpha=0.10, min_calib=20, index=f.index)
    applied = [r for r in new if UNCALIBRATED_WARNING not in r.warnings]
    assert len(applied) >= 300 and info["n_applied"] == len(applied) and info["applied_from_origin"]
    # coverage over the applied origins; binomial SE ~1.2% at n~950 (overlap for k=4 inflates it)
    for k in (0, 4):
        cov, n = _cover(new[len(new) - len(applied):], k)
        print(f"conformal k={k + 1}: raw {_cover(recs, k)[0]:.3f} -> {cov:.3f} (n={n})")
        assert 0.85 <= cov <= 0.95, (k, cov)
    wf = info["widen_factors_by_h"]
    assert len(wf) == 5 and all(1.5 < w < 2.5 for w in wf)             # ~2x widening
    # records before min_calib flagged and untouched
    first = new[0]
    assert UNCALIBRATED_WARNING in first.warnings and np.array_equal(first.samples, recs[0].samples)
    # samples are warped consistently: sample quantile ~ recalibrated quantile; median and point fixed
    r_old, r_new = recs[-1], new[-1]
    assert np.array_equal(r_old.point, r_new.point) and np.array_equal(r_old.quantiles[0.5], r_new.quantiles[0.5])
    assert np.allclose(np.quantile(r_new.samples, 0.95, axis=0), r_new.quantiles[0.95], rtol=0.05, atol=2e-3)
    assert (r_new.quantiles[0.95] - r_new.quantiles[0.05] > r_old.quantiles[0.95] - r_old.quantiles[0.05]).all()
    for q in FORECAST_QUANTILES:
        assert np.all(np.diff(np.stack([r_new.quantiles[x] for x in FORECAST_QUANTILES]), axis=0) >= 0)
    # input untouched
    assert recs[-1].quantiles[0.95] is not new[-1].quantiles[0.95]


def test_conformal_uses_only_known_outcomes(monkeypatch):
    """Origin j's horizon-k outcome counts only when row_j + k <= row_i: poison outcomes that
    become known AFTER origin i and check they cannot change the result at i."""
    monkeypatch.setitem(registry._SPECS, "overconf", "test_models_framework:OverConfident")
    f = _iid_frame(700, 0.01, seed=5)
    recs = rolling_origin(f, 252, "overconf", 5, holdout_days=300, step=1, n_samples=200, seed=1,
                          max_origins=300, keep_samples=200)
    i = 150
    import copy
    rows = f.index.get_indexer([r.origin for r in recs])
    poisoned = copy.deepcopy(recs)
    n_poison = 0
    for j, r in enumerate(poisoned):
        for k in range(5):
            if rows[j] + (k + 1) > rows[i]:              # outcome NOT yet observable at origin i
                r.actual[k] *= 100.0
                n_poison += 1
    assert n_poison > 0
    a, _ = conformalize(recs, index=f.index)
    b, _ = conformalize(poisoned, index=f.index)
    for q in FORECAST_QUANTILES:
        assert np.array_equal(a[i].quantiles[q], b[i].quantiles[q])
    assert np.array_equal(a[i].samples, b[i].samples)
    # control: poisoning an OBSERVABLE outcome does change origin i
    c = copy.deepcopy(recs)
    for j in range(i - 60, i - 10):                    # enough large scores to move the 90% quantile
        c[j].actual[0] *= 100.0
    d, _ = conformalize(c, index=f.index)
    assert not np.array_equal(a[i].quantiles[0.95][0], d[i].quantiles[0.95][0])    # edge cases
    assert conformalize([])[0] == []
    short, info = conformalize(recs[:10], min_calib=20, index=f.index)
    assert info["n_applied"] == 0 and info["applied_from_origin"] is None
    assert all(UNCALIBRATED_WARNING in r.warnings for r in short)
    fb, _ = conformalize(recs)                           # business-day fallback without an index
    assert len(fb) == len(recs)
