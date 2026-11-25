"""Tests for metrics.forecast. Anchors are independent: closed forms, brute force, statsmodels, known DGPs."""
import json
import math

import numpy as np
import pandas as pd
import pytest
import statsmodels.api as sm
from scipy import stats

from core.types import FORECAST_QUANTILES, OriginRecord
from metrics import forecast as mf


def brute_crps(x, y):
    x = np.asarray(x)
    n = len(x)
    t1 = np.abs(x - y).mean()
    t2 = np.abs(x[:, None] - x[None, :]).sum() / (n * (n - 1))  # i != j pairs (diagonal is 0)
    return t1 - 0.5 * t2


# ---------------------------------------------------------------- 1. CRPS
def test_crps_matches_bruteforce_exactly():
    rng = np.random.default_rng(1)
    x = rng.standard_normal(300)
    for y in (-2.0, 0.0, 0.3, 4.0):
        assert abs(mf.crps_samples(x, y) - brute_crps(x, y)) < 1e-12
    # 2-D form: columns independent
    X = rng.standard_normal((300, 3))
    yv = np.array([0.1, -1.0, 2.0])
    got = mf.crps_samples(X, yv)
    assert got.shape == (3,)
    for j in range(3):
        assert abs(got[j] - brute_crps(X[:, j], yv[j])) < 1e-12


def test_crps_vs_closed_form_normal():
    # SE of the sampled CRPS estimator ~ sd(|X-y|)/sqrt(n) < 1/sqrt(2e5) ~ 0.0022 (sigma=1); closed
    # form values are 0.2-1.0, so 1% relative tolerance is a few SE at worst; seeds are fixed.
    rng = np.random.default_rng(2)
    mu, sig = 0.5, 2.0
    x = rng.normal(mu, sig, 200_000)
    for y in (-3.0, 0.0, 0.5, 1.5, 5.0):
        cf = mf.crps_normal(mu, sig, y)
        assert abs(mf.crps_samples(x, y) - cf) / cf < 0.01


def test_crps_normal_known_value():
    # CRPS(N(0,1), 0) = 2 phi(0) - 1/sqrt(pi) = sqrt(2/pi) - 1/sqrt(pi)  (G&R 2007)
    assert mf.crps_normal(0, 1, 0) == pytest.approx(2 / math.sqrt(2 * math.pi) - 1 / math.sqrt(math.pi), abs=1e-14)


def test_crps_propriety():
    # E[CRPS] is minimised by the true distribution. Mean over 2000 y draws; the true-vs-wrong gaps
    # are ~0.1+ (shift 0.5: gap ~0.06+, scale 2: ~0.1) vs SE ~ 0.4/sqrt(2000) ~ 0.01 (paired).
    rng = np.random.default_rng(3)
    ys = rng.standard_normal(2000)
    def avg(shift, scale):
        r = np.random.default_rng(4)
        return np.mean([mf.crps_samples(shift + scale * r.standard_normal(500), y) for y in ys])
    true = avg(0, 1)
    assert true < avg(0.5, 1) - 0.03
    assert true < avg(0, 2.0) - 0.03
    assert true < avg(0, 0.4) - 0.03


# ---------------------------------------------------------------- 3. PIT
def test_pit_uniform_under_truth_and_ushaped_when_overconfident():
    rng = np.random.default_rng(5)
    n = 2000
    ys = rng.standard_normal(n)
    good = np.array([mf.pit(rng.standard_normal(1000), y, seed=i) for i, y in enumerate(ys)])
    assert stats.kstest(good, "uniform").pvalue > 0.01
    bad = np.array([mf.pit(0.4 * rng.standard_normal(1000), y, seed=i) for i, y in enumerate(ys)])
    h = mf.pit_hist(bad, 10)
    assert sum(h) == n
    assert (h[0] + h[-1]) / 2 > 1.5 * np.mean(h[4:6])


def test_pit_ties_randomized_and_seeded():
    x = np.zeros(100)
    p1 = mf.pit(x, 0.0, seed=7)
    assert p1 == mf.pit(x, 0.0, seed=7)
    assert 0.0 <= p1 <= 1.0
    assert mf.pit(x, 1.0) == 1.0 and mf.pit(x, -1.0) == 0.0
    # many seeds -> uniform
    ps = [mf.pit(x, 0.0, seed=s) for s in range(1000)]
    assert stats.kstest(ps, "uniform").pvalue > 0.01


def test_pit_hist_edges():
    assert mf.pit_hist([0.0, 0.05, 0.95, 1.0, 0.5], 10) == [2, 0, 0, 0, 0, 1, 0, 0, 0, 2]


# ---------------------------------------------------------------- 4. coverage
def test_coverage_normal_interval():
    rng = np.random.default_rng(6)
    n = 4000
    y = rng.standard_normal(n)
    z = stats.norm.ppf(0.95)
    c = mf.coverage(np.full(n, -z), np.full(n, z), y)
    se = math.sqrt(0.9 * 0.1 / n)
    assert abs(c - 0.9) < 3 * se


# ---------------------------------------------------------------- 5. Winkler
def test_winkler_hand():
    # widths 1; y inside -> 1; y=-0.5 -> 1 + (2/0.1)*0.5 = 11; y=1.5 -> 11; mean 23/3
    assert mf.winkler([0, 0, 0], [1, 1, 1], [0.5, -0.5, 1.5], 0.1) == pytest.approx(23 / 3)
    assert mf.winkler([0.0], [2.0], [1.0], 0.5) == pytest.approx(2.0)


# ---------------------------------------------------------------- 7. pinball
def test_pinball_hand():
    # tau .1: d=[2,.5] -> [.2,.05] mean .125 ; tau .9: d=[1,-.5] -> [.9,.05] mean .475 ; mean .3
    q = {0.1: np.array([0.0, 0.0]), 0.9: np.array([1.0, 1.0])}
    y = np.array([2.0, 0.5])
    per = mf.pinball_by_level(q, y)
    assert per[0.1] == pytest.approx(0.125) and per[0.9] == pytest.approx(0.475)
    assert mf.pinball(q, y) == pytest.approx(0.3)


def test_pinball_median_is_half_mae():
    rng = np.random.default_rng(8)
    y = rng.standard_normal(50)
    m = rng.standard_normal(50)
    assert mf.pinball({0.5: m}, y) == pytest.approx(0.5 * mf.mae(m, y))


# ---------------------------------------------------------------- point metrics
def test_point_metrics():
    p = np.array([0.1, -0.2, 0.3])
    a = np.array([0.0, -0.1, 0.5])
    assert mf.rmse(p, a) == pytest.approx(math.sqrt((0.01 + 0.01 + 0.04) / 3))
    assert mf.mae(p, a) == pytest.approx((0.1 + 0.1 + 0.2) / 3)
    exp = np.mean(np.abs(np.exp(p) - np.exp(a)) / np.exp(a)) * 100
    assert mf.mape_price(p, a) == pytest.approx(exp)
    assert mf.mape_price([math.log(1.1)], [0.0]) == pytest.approx(10.0)
    # y == 0 excluded; sign(0.1)!=sign(0)... only 2 eligible: (-.2,-.1) ok, (.3,.5) ok
    assert mf.directional_accuracy(p, a) == pytest.approx(1.0)
    assert mf.directional_accuracy([1, -1, 1, 1], [1, 1, -1, 0]) == pytest.approx(1 / 3)
    assert mf.directional_accuracy([1.0], [0.0]) is None
    # zero point (random walk) makes no call: excluded, not scored wrong
    assert mf.directional_accuracy([0.0, 0.0, 1.0], [1.0, -1.0, 1.0]) == pytest.approx(1.0)
    assert mf.directional_accuracy(np.zeros(5), np.ones(5)) is None


def test_per_origin_losses_reproduce_score_records(monkeypatch):
    rng = np.random.default_rng(21)
    recs = _make_records(rng, 60, 4, 1.0, nan_tail=2)
    base = _make_records(np.random.default_rng(21), 60, 4, 2.0, nan_tail=2)
    sc = mf.score_records(recs, base)
    po, pb = mf.per_origin_losses(recs), mf.per_origin_losses(base)
    assert len(po["origin"]) == len(po["crps"]) == len(po["pit"]) == sc["n_origins"] == 58
    assert po["pit"] == sc["pit_values"]
    assert po["crps"] and np.mean(po["crps"]) == pytest.approx(sc["crps"])
    st, p = mf.diebold_mariano(po["crps"], pb["crps"], 4)
    assert (st, p) == (sc["dm_stat"], sc["dm_pvalue"])
    json.dumps(po)
    assert mf.per_origin_losses([]) == {"origin": [], "crps": [], "pit": []}


def test_dm_overlap_uses_origin_step(monkeypatch):
    rng = np.random.default_rng(22)
    h = 20
    recs = _make_records(rng, 40, h, 1.0)
    base = _make_records(np.random.default_rng(22), 40, h, 2.0)
    seen = []
    real = mf.diebold_mariano
    monkeypatch.setattr(mf, "diebold_mariano", lambda a, b, h: (seen.append(h), real(a, b, h))[1])
    mf.score_records(recs, base, step=1)    # fully overlapping origins: lag h-1
    mf.score_records(recs, base, step=10)   # ceil(20/10) = 2 -> lag 1
    mf.score_records(recs, base, step=20)   # non-overlapping -> lag 0
    mf.score_records(recs, base, step=50)   # step > h still >= 1
    assert seen == [20, 2, 1, 1]


def test_dm_wrong_bandwidth_changes_pvalue_materially():
    # Loss differences from origins 10 rows apart with a 20-row horizon follow an MA(1) (overlap 2).
    # Using the row-based lag 19 instead of 1 over-smooths the variance: larger p (the D1 effect).
    rng = np.random.default_rng(23)
    e = rng.standard_normal(321)
    d = 0.3 + e[1:] + 0.9 * e[:-1]  # MA(1), strong positive autocorrelation
    z = np.zeros_like(d)
    _, p_right = mf.diebold_mariano(d, z, 2)
    _, p_wrong = mf.diebold_mariano(d, z, 20)
    assert p_wrong > 1.5 * p_right  # measured ratio ~1.95 at this seed (fixed)


# ---------------------------------------------------------------- 6. Diebold-Mariano
@pytest.mark.parametrize("h", [1, 3, 5])
def test_hac_variance_matches_statsmodels(h):
    rng = np.random.default_rng(9)
    e = rng.standard_normal(400)
    d = e + 0.5 * np.roll(e, 1) + 0.2  # serially dependent
    res = sm.OLS(d, np.ones_like(d)).fit(cov_type="HAC", cov_kwds={"maxlags": h - 1})
    var_mean_sm = float(res.bse[0] ** 2)
    var_mean_mine = mf.hac_long_run_variance(d, h - 1) / len(d)
    assert abs(var_mean_mine - var_mean_sm) < 1e-8
    # the DM stat before HLN equals mean / se; check final stat consistent with correction
    stat, p = mf.diebold_mariano(d + 1.0, np.ones_like(d), h)
    T = len(d)
    raw = d.mean() / math.sqrt(var_mean_sm)
    corr = math.sqrt((T + 1 - 2 * h + h * (h - 1) / T) / T)
    assert stat == pytest.approx(raw * corr, rel=1e-9)
    assert p == pytest.approx(2 * stats.t.sf(abs(raw * corr), T - 1), rel=1e-9)


def test_dm_null_uniform_pvalues():
    # 500 sims, T=200, iid equal-mean losses. Rejection rate SE = sqrt(.05*.95/500) = 0.0097.
    rng = np.random.default_rng(10)
    ps = np.array([mf.diebold_mariano(rng.chisquare(3, 200), rng.chisquare(3, 200), 1)[1] for _ in range(500)])
    assert stats.kstest(ps, "uniform").pvalue > 0.01
    se = math.sqrt(0.05 * 0.95 / 500)
    assert abs(np.mean(ps < 0.05) - 0.05) < 3 * se


def test_dm_power_and_sign():
    rng = np.random.default_rng(11)
    rej, stat_sum = 0, 0.0
    for _ in range(200):
        a = rng.standard_normal(500) + 0.3  # a has the higher loss by 0.3 sigma
        b = rng.standard_normal(500)
        s, p = mf.diebold_mariano(a, b, 1)
        rej += p < 0.05
        stat_sum += s
    assert rej / 200 > 0.8
    assert stat_sum > 0  # positive => a worse


def test_dm_degenerate():
    assert mf.diebold_mariano([1.0, 2.0], [1.0, 3.0], 1) == (None, None)
    assert mf.diebold_mariano(np.ones(10), np.ones(10), 1) == (None, None)
    assert mf.diebold_mariano(np.arange(10.0), np.arange(10.0) + 1.0, 1) == (None, None)  # constant d
    assert mf.diebold_mariano([1, 2, np.nan, 4], [1, 2, 3, 5], 1) == (None, None)
    assert mf.diebold_mariano([], [], 1) == (None, None)
    # HLN factor nonpositive when h too large relative to T
    assert mf.diebold_mariano(np.arange(4.0) ** 2, np.zeros(4), 4) == (None, None)  # h = T -> factor 0


# ---------------------------------------------------------------- 8. score_records
def _make_records(rng, n_orig, h, scale_fc, sigma=0.02, n_keep=400, nan_tail=0, shift=0.0, model="m"):
    """Truth: y_k = cumsum of N(0, sigma^2) steps. Forecast samples: same family with sigma*scale_fc."""
    recs = []
    for i in range(n_orig):
        steps = rng.normal(0, sigma, h)
        actual = np.cumsum(steps)
        if i >= n_orig - nan_tail:
            actual[h - (n_orig - i):] = np.nan  # horizons beyond data end
        s = np.cumsum(rng.normal(shift, sigma * scale_fc, (n_keep, h)), axis=1)
        qs = {t: np.quantile(s, t, axis=0) for t in FORECAST_QUANTILES}
        recs.append(OriginRecord(model=model, origin=pd.Timestamp("2020-01-01", tz="UTC") + pd.Timedelta(days=i),
                                 actual=actual, point=np.median(s, axis=0), quantiles=qs, samples=s))
    return recs


def test_score_records_known_model():
    rng = np.random.default_rng(12)
    h, n = 5, 400
    good = _make_records(rng, n, h, 1.0, nan_tail=4, model="good")
    base = _make_records(np.random.default_rng(12), n, h, 3.0, nan_tail=4, model="rw")  # same actuals, wide
    sc = mf.score_records(good, base)
    # 4 origins have NaN at the last horizon
    assert sc["n_origins"] == n - 4
    assert any("skipped 4" in w for w in sc["warnings"])
    assert len(sc["crps_by_horizon"]) == h and len(sc["pit_values"]) == n - 4
    assert sum(sc["pit_hist"]) == n - 4 and len(sc["pit_hist"]) == 10
    # 396 origins: coverage90 SE ~1.5% => +-3SE = 4.5%; +- slack for quantile noise
    assert abs(sc["coverage90"] - 0.9) < 0.05
    assert abs(sc["coverage50"] - 0.5) < 0.08
    # known model against an over-dispersed (3x) baseline: lower CRPS, significant DM, negative stat
    assert sc["beats_random_walk"] is True
    assert sc["dm_stat"] < 0 and sc["dm_pvalue"] < 0.01
    # CRPS ~ closed form at last horizon: sigma_h = 0.02*sqrt(5)
    # Expected CRPS of the true N(0, s^2) forecast = s / sqrt(pi) (closed form); mean over 396
    # origins has relative SE ~ 0.5/sqrt(396) ~ 3%, so rel=0.1 is > 3 SE.
    assert sc["crps"] == pytest.approx(0.02 * math.sqrt(h) / math.sqrt(math.pi), rel=0.1)
    # first-horizon crps uses all 400 origins (NaNs only in the tail horizons)
    assert sc["crps_by_horizon"][0] < sc["crps_by_horizon"][-1]
    # JSON safe
    json.dumps(sc, allow_nan=False)
    assert all(type(sc[k]) in (float, type(None)) for k in ("rmse", "mae", "mape", "crps", "pinball", "winkler90"))
    # reversed roles: the wide model is worse
    sc2 = mf.score_records(base, good)
    assert sc2["beats_random_walk"] is False and sc2["dm_stat"] > 0


def test_score_records_edge_cases():
    sc = mf.score_records([])
    assert sc["n_origins"] == 0 and sc["crps"] is None
    json.dumps(sc, allow_nan=False)
    rng = np.random.default_rng(13)
    recs = _make_records(rng, 2, 3, 1.0)
    sc = mf.score_records(recs, None, horizon_index=0)  # tiny, no baseline
    assert sc["n_origins"] == 2 and sc["dm_stat"] is None and sc["beats_random_walk"] is None
    # all NaN actuals
    for r in recs:
        r.actual[:] = np.nan
    sc = mf.score_records(recs)
    assert sc["n_origins"] == 0 and sc["rmse"] is None
    assert sc["crps_by_horizon"] == [None, None, None]
    json.dumps(sc, allow_nan=False)
