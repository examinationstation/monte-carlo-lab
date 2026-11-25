"""Tests for models.ensemble.Ensemble (linear pool weighted by out-of-sample CRPS)."""
from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from core.types import PRICE_COLUMNS
from metrics.forecast import crps_samples, score_records
from models import registry
from models.baselines import RandomWalk
from models.ensemble import Ensemble, _counts, crps_exp_weights, pool_crps, stacking_weights
from models.evaluate import origin_seed, rolling_origin
from models.registry import get_model


# --------------------------------------------------------------------------- helpers
def gbm_frame(n: int, seed: int, mu: float = 0.0005, sigma: float = 0.01) -> pd.DataFrame:
    """Prices from a geometric Brownian motion: iid N(mu, sigma^2) daily log returns."""
    rng = np.random.default_rng(seed)
    close = 100.0 * np.exp(np.cumsum(mu + sigma * rng.standard_normal(n)))
    idx = pd.bdate_range("2015-01-05", periods=n, tz="UTC")
    return pd.DataFrame({"open": close, "high": close, "low": close, "close": close,
                         "adj_close": close, "volume": np.full(n, 1e6)}, index=idx)[list(PRICE_COLUMNS)]


class _BadRW(RandomWalk):
    """Deliberately over-dispersed random walk: the fitted sigma is inflated 2.5x."""
    name = "bad_rw"

    def __init__(self):
        super().__init__()

    def _fit(self, returns, ppy):
        super()._fit(returns, ppy)
        self.sigma_ = self.sigma_ * 2.5


class _Boom:
    name = "boom"
    min_obs = 30
    uses_features = False

    def fit(self, frame, ppy):
        raise RuntimeError("boom")

    def predict(self, horizon, n_samples, seed):  # pragma: no cover
        raise RuntimeError("boom")


@pytest.fixture
def with_bad(monkeypatch):
    monkeypatch.setitem(registry._SPECS, "bad_rw", "test_models_ensemble:_BadRW")
    monkeypatch.setitem(registry._SPECS, "boom", "test_models_ensemble:_Boom")


def _mean_crps(records, h):
    return float(np.mean([crps_samples(r.samples[:, h - 1], r.actual[h - 1]) for r in records
                          if np.isfinite(r.actual[h - 1])]))


FAST = dict(calib_origins=12, calib_step=5, h_max=20)


# --------------------------------------------------------------------------- unit pieces
def test_counts_sum_to_n_and_round():
    for w in ([1 / 3] * 3, [0.5, 0.3, 0.2], [0.999, 0.0005, 0.0005], [1.0]):
        for n in (2, 7, 1000, 1001):
            c = _counts(np.array(w), n)
            assert c.sum() == n and (c >= 0).all()
            assert np.abs(c - np.array(w) * n).max() < 1.0 + 1e-9          # largest remainder: within 1


def test_crps_exp_weights_known_answer():
    c = np.array([1.0, 1.1, 2.0])                    # median 1.1, tau = 0.11
    w = crps_exp_weights(c)
    ref = np.exp(-np.array([1.0, 1.1, 2.0]) / 0.11)
    assert np.allclose(w, ref / ref.sum(), rtol=1e-9, atol=1e-300)
    assert np.isclose(w.sum(), 1.0)
    assert np.allclose(crps_exp_weights(np.array([2.0, 2.0])), 0.5)


def test_constructor_validation():
    with pytest.raises(ValueError):
        Ensemble(members=["drift", "ensemble"])
    with pytest.raises(ValueError):
        Ensemble(members=["drift"], method="bogus")
    with pytest.raises(ValueError):
        Ensemble(members=[])
    e = Ensemble()
    assert e.members == ["random_walk", "drift", "garch_vol", "bayes_drift", "arima"]
    assert e.min_obs == 501 + 10 * 5 + 60 and e.uses_features is False
    e2 = Ensemble(members=["drift", "random_walk"], calib_origins=20, calib_step=5, h_max=30)
    assert e2.min_obs == 30 + 100 + 30


# --------------------------------------------------------------------------- 1. weight sanity
def test_good_member_outweighs_bad_and_ensemble_between(with_bad):
    frame = gbm_frame(1300, seed=1)
    members = ["drift", "random_walk", "bad_rw"]
    h = 5
    ens = get_model("ensemble", members=members, calib_origins=15, calib_step=5, h_max=20).fit(frame, 252)
    out = ens.predict(h, 1000, 3)
    w = out.notes["weights"]
    assert w["bad_rw"] < w["drift"] and w["bad_rw"] < w["random_walk"]
    assert w["bad_rw"] < 0.05                         # CRPS gap ~ 25-50% => weight ~ e^-3 or less
    kw = dict(ppy=252, horizon=h, holdout_days=300, step=5, n_samples=400, seed=5, max_origins=60,
              keep_samples=400)
    scores = {n: _mean_crps(rolling_origin(frame, model_name=n, **kw), h) for n in members}
    s_ens = _mean_crps(rolling_origin(frame, model_name="ensemble", model_options=dict(
        members=members, calib_origins=15, calib_step=5, h_max=20), **kw), h)
    assert scores["bad_rw"] > max(scores["drift"], scores["random_walk"])        # the bad one IS bad
    assert s_ens <= max(scores.values())
    # within noise of the best: the pool has ~zero weight on bad_rw, so it is a 50/50-ish mix of two
    # near-identical members. Mean CRPS over 60 origins has a few percent SE; allow 5%.
    assert s_ens <= 1.05 * min(scores.values()), (s_ens, scores)


# --------------------------------------------------------------------------- 2. pool moments
@pytest.mark.parametrize("method", ["crps_weights", "equal"])
def test_pool_mean_and_variance(with_bad, method):
    frame = gbm_frame(1000, seed=2, mu=0.002, sigma=0.01)       # strong drift: member means differ
    members = ["drift", "random_walk", "bad_rw"]
    ens = get_model("ensemble", members=members, method=method, calib_origins=12, calib_step=5,
                    h_max=20).fit(frame, 252)
    h, n = 10, 200_000
    out = ens.predict(h, n, 11)
    names, counts = out.notes["members"], out.notes["counts"]
    # closed-form member moments from the fitted parameters (independent of the pooled samples):
    # y_h ~ N(mu*h, sigma^2*h) for a normal random walk with drift
    mu = {"drift": ens.members_["drift"].mu_log_, "random_walk": 0.0, "bad_rw": 0.0}
    var = {k: ens.members_[k].sigma_ ** 2 * h for k in members}
    wt = np.array([counts[k] / n for k in names])
    m_i = np.array([mu[k] * h for k in names])
    v_i = np.array([var[k] for k in names])
    exp_mean = float(wt @ m_i)
    exp_var = float(wt @ (v_i + m_i ** 2) - exp_mean ** 2)             # law of total variance
    y = out.samples[:, h - 1]
    # SE of the mean = sd/sqrt(n) (stratified counts only make it smaller): 4 SE
    se_mean = np.sqrt(exp_var / n)
    assert abs(y.mean() - exp_mean) < 4 * se_mean
    # SE of the variance ~ var*sqrt((kurt-1)/n); the mixture is mildly leptokurtic (<= ~5), so use
    # var*sqrt(4/n) as the SE and 4 SE
    assert abs(y.var(ddof=1) - exp_var) < 4 * exp_var * np.sqrt(4.0 / n)
    assert sum(counts.values()) == n and out.samples.shape == (n, h)
    if method == "equal":
        assert all(abs(v - 1 / 3) < 1e-12 for v in out.notes["weights"].values())


# --------------------------------------------------------------------------- 3. stacking
def test_stacking_reduces_pooled_crps_and_matches_brute_force(with_bad):
    frame = gbm_frame(1000, seed=3)
    members = ["drift", "random_walk", "bad_rw"]
    ens = get_model("ensemble", members=members, method="stacking", calib_origins=15, calib_step=5,
                    h_max=20).fit(frame, 252)
    out = ens.predict(5, 1000, 1)
    w = np.array([out.notes["weights"][k] for k in out.notes["members"]])
    assert abs(w.sum() - 1) < 1e-9 and (w >= 0).all()
    assert out.notes["calib_pool_crps"] <= out.notes["calib_pool_crps_equal"] + 1e-12
    # the optimum must give the mis-specified member little weight
    assert out.notes["weights"]["bad_rw"] < 1 / 3
    # independent estimator: pool the calibration samples in proportion to w and score with the fair
    # sample CRPS; compare with the closed-form pooled CRPS. The two differ by subsampling (100 of
    # 200 samples) and the fair correction, both O(1/n) effects: 3% tolerance.
    names = out.notes["members"]
    recs = ens.calib_records_
    h = 5
    for ww, ref in ((np.full(len(names), 1 / len(names)), out.notes["calib_pool_crps_equal"]),
                    (w, out.notes["calib_pool_crps"])):
        cnt = _counts(ww, 600)
        vals = []
        for j in range(len(recs[names[0]])):
            pool = np.concatenate([recs[nm][j].samples[:, h - 1][np.linspace(0, 199, c).round().astype(int)]
                                   for nm, c in zip(names, cnt) if c > 0])
            vals.append(crps_samples(pool, recs[names[0]][j].actual[h - 1]))
        assert abs(np.mean(vals) - ref) < 0.03 * ref, (np.mean(vals), ref)
    # the simplex minimiser really is a minimum: random simplex points do not beat it
    rng = np.random.default_rng(0)
    A, D = ens._pool_A, ens._pool_D
    best = pool_crps(stacking_weights(A, D), A, D)
    for _ in range(200):
        assert pool_crps(rng.dirichlet(np.ones(A.shape[0])), A, D) >= best - 1e-10


# --------------------------------------------------------------------------- 4. calibration
@pytest.mark.slow
def test_calibration_gbm_coverage_and_pit():
    frame = gbm_frame(1400, seed=4, mu=0.0003, sigma=0.01)
    opts = dict(members=["random_walk", "drift", "bayes_drift"], calib_origins=12, calib_step=5, h_max=10)
    h = 5
    # step 5 = h: non-overlapping targets, so origins are independent. 130 origins.
    recs = rolling_origin(frame, 252, "ensemble", h, holdout_days=655, step=5, n_samples=500, seed=9,
                          max_origins=130, model_options=opts, keep_samples=500)
    sc = score_records(recs)
    n = sc["n_origins"]
    assert n >= 100
    # binomial SE of coverage at p = 0.9: sqrt(.09/n) = 2.6% at n = 130; the band [0.84, 0.96] is
    # +-2.3 SE. Members ignore parameter uncertainty (drift SE: ~14% of sigma*sqrt(h) at h=5), which
    # biases coverage down by < 1%.
    assert 0.84 <= sc["coverage90"] <= 0.96, sc["coverage90"]
    # mean PIT of a uniform: SE = sqrt(1/12/n) = 2.5% at n = 130; 3 SE = 0.076
    pit = np.array(sc["pit_values"], dtype=float)
    assert abs(pit.mean() - 0.5) < 3 * np.sqrt(1 / 12 / len(pit))


# --------------------------------------------------------------------------- 5. no lookahead
def test_no_lookahead_in_calibration(with_bad):
    frame = gbm_frame(900, seed=5)
    opts = dict(members=["drift", "random_walk", "bad_rw"], method="stacking", calib_origins=10,
                calib_step=5, h_max=10)
    i0 = 700
    poisoned = frame.copy()
    rng = np.random.default_rng(1)
    for col in ("open", "high", "low", "close", "adj_close"):
        poisoned.iloc[i0 + 1:, poisoned.columns.get_loc(col)] *= np.exp(rng.normal(0, 1.0, len(frame) - i0 - 1))
    h = 5
    a = get_model("ensemble", **opts).fit(frame.iloc[: i0 + 1], 252)
    b = get_model("ensemble", **opts).fit(poisoned.iloc[: i0 + 1], 252)
    oa, ob = a.predict(h, 500, 2), b.predict(h, 500, 2)
    assert np.array_equal(oa.samples, ob.samples) and oa.notes["weights"] == ob.notes["weights"]
    # every calibration target lies inside the fit frame: origin + h <= last row of the frame
    last = frame.index[i0]
    pos = {t: k for k, t in enumerate(frame.index)}
    for nm, rs in a.calib_records_.items():
        for r in rs:
            assert pos[r.origin] + h <= i0 and np.isfinite(r.actual[h - 1])
            assert r.origin < last
    # through the harness: the record at an origin is unchanged when the future rows change
    kw = dict(ppy=252, model_name="ensemble", horizon=h, holdout_days=40, step=20, n_samples=200, seed=7,
              max_origins=2, model_options=opts, keep_samples=200)
    r1 = rolling_origin(frame, **kw)
    j = frame.index.get_loc(r1[0].origin)                      # poison everything AFTER the first origin
    poisoned = frame.copy()
    for col in ("open", "high", "low", "close", "adj_close"):
        poisoned.iloc[j + 1:, poisoned.columns.get_loc(col)] *= np.exp(rng.normal(0, 1.0, len(frame) - j - 1))
    r2 = rolling_origin(poisoned, **kw)
    assert r1[0].origin == r2[0].origin
    assert np.array_equal(r1[0].samples, r2[0].samples)


# --------------------------------------------------------------------------- robustness
def test_determinism_and_equal_needs_no_calibration():
    frame = gbm_frame(500, seed=6)
    opts = dict(members=["drift", "random_walk", "bayes_drift"], calib_origins=8, calib_step=5, h_max=10)
    a = get_model("ensemble", **opts).fit(frame, 252)
    o1, o2 = a.predict(5, 400, 4), a.predict(5, 400, 4)
    o3 = get_model("ensemble", **opts).fit(frame, 252).predict(5, 400, 4)
    assert np.array_equal(o1.samples, o2.samples) and np.array_equal(o1.samples, o3.samples)
    assert not np.array_equal(o1.samples, a.predict(5, 400, 5).samples)
    e = get_model("ensemble", method="equal", **opts).fit(frame, 252)
    assert e.predict(5, 100, 1).notes["calib_crps"] == {} and not hasattr(e, "calib_records_")


def test_failed_member_dropped_and_all_failed_raises(with_bad):
    frame = gbm_frame(500, seed=7)
    e = get_model("ensemble", members=["drift", "boom"], calib_origins=6, calib_step=5, h_max=10).fit(frame, 252)
    out = e.predict(5, 100, 1)
    assert out.notes["members"] == ["drift"] and any("boom" in w for w in out.warnings)
    with pytest.raises(ValueError):
        get_model("ensemble", members=["boom"], calib_origins=6, calib_step=5, h_max=10).fit(frame, 252)


def test_short_frame_errors_and_long_horizon_fallback():
    frame = gbm_frame(500, seed=8)
    opts = dict(members=["drift", "random_walk"], calib_origins=6, calib_step=5, h_max=10)
    e = get_model("ensemble", **opts)
    assert e.min_obs == 30 + 30 + 10
    with pytest.raises(ValueError):
        e.fit(frame.iloc[: e.min_obs - 1], 252)
    with pytest.raises(ValueError):
        get_model("ensemble", **opts).predict(5, 100, 1)                # before fit
    short = get_model("ensemble", **opts).fit(frame.iloc[: e.min_obs], 252)
    out = short.predict(40, 100, 1)                                     # h >> h_max, too short to calibrate
    assert any("equal weights" in w for w in out.warnings)
    assert out.samples.shape == (100, 40)
