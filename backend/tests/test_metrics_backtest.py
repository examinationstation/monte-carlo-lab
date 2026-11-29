"""Backtest metrics: PSR / DSR / MinTRL / PBO / perf_metrics.

Anchors are independent of the implementation: Monte Carlo from known DGPs, numerical quadrature,
a brute-force itertools/rankdata CSCV, and hand arithmetic. No published worked example is used
(none could be re-derived independently here).
"""
from __future__ import annotations

import itertools
import json
import math

import numpy as np
import pandas as pd
import pytest
from scipy import integrate
from scipy.stats import norm, rankdata

from api.schemas import Metrics
from metrics.backtest import (
    dsr, drawdown, expected_max_sharpe, min_track_record_length, monthly_returns, pbo_cscv,
    perf_metrics, psr, rolling_sharpe, sharpe,
)


def _sr_skew_kurt(R: np.ndarray):
    """Row-wise per-bar Sharpe (ddof=1), skew, non-excess kurtosis; written independently."""
    mu = R.mean(axis=1)
    sd = R.std(axis=1, ddof=1)
    d = R - mu[:, None]
    m2 = (d ** 2).mean(axis=1)
    return mu / sd, (d ** 3).mean(axis=1) / m2 ** 1.5, (d ** 4).mean(axis=1) / m2 ** 2


# ---------------------------------------------------------------- PSR
def test_psr_null_is_uniform():
    # H0: iid normal with true SR = 0. PSR(0) is ~Uniform(0,1). 4000 sims:
    # SE(P(PSR>.95)) = sqrt(.05*.95/4000) = 0.0034; +plug-in skew/kurt bias -> tol 0.02.
    # SE(mean PSR) = 0.289/sqrt(4000) = 0.0046 -> tol 0.02.
    rng = np.random.default_rng(1)
    n = 250
    R = rng.normal(0.0, 0.01, size=(4000, n))
    sr, sk, ku = _sr_skew_kurt(R)
    p = psr(sr, n, sk, ku, 0.0)
    assert abs(np.mean(p > 0.95) - 0.05) < 0.02
    assert abs(np.mean(p) - 0.5) < 0.02
    assert abs(np.mean(p < 0.5) - 0.5) < 0.03


def test_psr_at_true_sr_is_uniform():
    # True per-bar SR = 0.1 (mu=.001, sd=.01), n = 400; PSR vs sr* = truth ~ U(0,1): P(PSR<.1) = .1.
    # SE = sqrt(.1*.9/4000) = 0.0047; tol 0.025 (normal approx of the SR sampling law).
    rng = np.random.default_rng(2)
    n = 400
    R = rng.normal(0.001, 0.01, size=(4000, n))
    sr, sk, ku = _sr_skew_kurt(R)
    p = psr(sr, n, sk, ku, 0.1)
    assert abs(np.mean(p < 0.1) - 0.1) < 0.025


def test_psr_properties():
    base = psr(0.1, 200, 0.0, 3.0)
    assert psr(0.1, 400, 0.0, 3.0) > base                  # more data
    assert psr(0.2, 200, 0.0, 3.0) > base                  # higher SR
    assert psr(0.1, 200, -1.0, 3.0) < base < psr(0.1, 200, 1.0, 3.0)   # skew helps, for SR > 0
    assert psr(0.1, 200, 0.0, 9.0) < base                  # fat tails hurt
    assert psr(0.0, 200, 0.0, 3.0) == pytest.approx(0.5)
    assert psr(0.1, 200, 0.0, 3.0, sr_star_bar=0.1) == pytest.approx(0.5)


# ---------------------------------------------------------------- expected max Sharpe
@pytest.mark.parametrize("N", [10, 100, 1000])
def test_expected_max_sharpe_vs_quadrature(N):
    # Exact E[max of N iid N(0,1)] = N * Int x phi(x) Phi(x)^(N-1) dx. The Bailey-LdP closed form is
    # an approximation, within ~0.03 over this range.
    exact, _ = integrate.quad(lambda x: N * x * norm.pdf(x) * norm.cdf(x) ** (N - 1), -10, 10)
    assert expected_max_sharpe(N, 1.0) == pytest.approx(exact, abs=0.04)
    assert expected_max_sharpe(N, 0.25) == pytest.approx(0.5 * expected_max_sharpe(N, 1.0))


def test_expected_max_sharpe_vs_simulated_sharpes():
    # Brute force: N=50 zero-skill strategies, T=250 iid bars; max of the per-bar Sharpe ESTIMATES,
    # with V = 1/T. 3000 reps; SD(max) ~ 0.4/sqrt(T) -> SE ~ 0.0003; formula approx err ~0.03/sqrt(T)
    # = 0.002. Tol 0.004.
    rng = np.random.default_rng(3)
    N, T, reps = 50, 250, 3000
    mx = np.empty(reps)
    for i in range(reps):
        R = rng.normal(0, 0.01, size=(N, T))
        mx[i] = (R.mean(axis=1) / R.std(axis=1, ddof=1)).max()
    assert expected_max_sharpe(N, 1.0 / T) == pytest.approx(mx.mean(), abs=0.004)


def test_expected_max_sharpe_edges():
    assert expected_max_sharpe(1, 0.5) == 0.0
    assert expected_max_sharpe(50, None) == 0.0
    assert expected_max_sharpe(50, 0.0) == 0.0
    assert expected_max_sharpe(100, 1.0) > expected_max_sharpe(10, 1.0) > 0


# ---------------------------------------------------------------- DSR
def test_dsr_reduces_to_psr():
    sr, n, sk, ku = 0.08, 500, -0.3, 5.0
    assert dsr(sr, n, sk, ku, 1, 0.01) == pytest.approx(psr(sr, n, sk, ku, 0.0))
    assert dsr(sr, n, sk, ku, 50, None) == pytest.approx(psr(sr, n, sk, ku, 0.0))
    v = 0.0004
    assert dsr(sr, n, sk, ku, 50, v) == pytest.approx(psr(sr, n, sk, ku, expected_max_sharpe(50, v)))
    assert dsr(sr, n, sk, ku, 200, v) < dsr(sr, n, sk, ku, 50, v) < dsr(sr, n, sk, ku, 1, v)


def test_dsr_controls_selection_bias():
    # Pure noise: pick the best of 50 trials. PSR(0) of the winner is "significant" almost always;
    # DSR should be far less often. 1000 reps (50x250 normals each).
    rng = np.random.default_rng(4)
    N, T, reps = 50, 250, 1000
    psr_hits = dsr_hits = 0
    for _ in range(reps):
        R = rng.normal(0, 0.01, size=(N, T))
        sr, sk, ku = _sr_skew_kurt(R)
        b = int(np.argmax(sr))
        psr_hits += psr(sr[b], T, sk[b], ku[b], 0.0) > 0.95
        dsr_hits += dsr(sr[b], T, sk[b], ku[b], N, float(np.var(sr, ddof=1))) > 0.95
    assert psr_hits / reps > 0.85
    # SE(rate) <= 0.01; the sr* approximation is a bit generous/strict -> allow up to 0.12.
    assert dsr_hits / reps < 0.12


# ---------------------------------------------------------------- MinTRL
def test_mintrl_hand_value_and_inverse():
    # Hand arithmetic: SR=.1, normal: 1 + (1 + .1^2/2) * (1.6448536/.1)^2 = 1 + 1.005*270.554 = 272.907
    assert min_track_record_length(0.1, 0.0, 3.0) == pytest.approx(272.907, abs=0.01)
    for sr, sk, ku, star, a in [(0.1, 0.0, 3.0, 0.0, 0.05), (0.05, -0.8, 7.0, 0.0, 0.05),
                                (0.2, 0.5, 4.0, 0.1, 0.01), (0.08, -0.2, 3.5, 0.02, 0.10)]:
        n = min_track_record_length(sr, sk, ku, star, a)
        assert psr(sr, n, sk, ku, star) == pytest.approx(1 - a, abs=1e-9)
    assert min_track_record_length(0.0, 0.0, 3.0) is None
    assert min_track_record_length(-0.1, 0.0, 3.0) is None


# ---------------------------------------------------------------- PBO
def _pbo_bruteforce(M, S):
    T, N = M.shape
    m = T // S
    blocks = [M[i * m:(i + 1) * m] for i in range(S)]
    logits = []
    for ins in itertools.combinations(range(S), S // 2):
        outs = [b for b in range(S) if b not in ins]
        IS = np.vstack([blocks[b] for b in ins])
        OOS = np.vstack([blocks[b] for b in outs])
        sr_is = IS.mean(axis=0) / IS.std(axis=0, ddof=1)
        sr_oos = OOS.mean(axis=0) / OOS.std(axis=0, ddof=1)
        star = int(np.argmax(sr_is))
        omega = rankdata(sr_oos)[star] / (N + 1)
        logits.append(math.log(omega / (1 - omega)))
    logits = np.array(logits)
    return float(np.mean(logits <= 0)), logits


def test_pbo_matches_bruteforce():
    rng = np.random.default_rng(5)
    M = rng.normal(0, 0.01, size=(63, 7))          # T=63, S=6 -> blocks of 10, last 3 rows dropped
    M[:, 2] += 0.002
    pbo, logits = pbo_cscv(M, n_splits=6)
    pbo_b, logits_b = _pbo_bruteforce(M, 6)
    assert logits.shape == (20,)                   # C(6,3)
    np.testing.assert_allclose(logits, logits_b, atol=1e-9)
    assert pbo == pytest.approx(pbo_b)


def test_pbo_noise_is_about_half():
    # Pure noise: logits are symmetric about 0, PBO ~ 0.5. The 70 combos per matrix are heavily
    # dependent (per-matrix SD ~0.15-0.2); the mean of 60 matrices has SE ~0.025 -> tol 0.1.
    rng = np.random.default_rng(6)
    vals = [pbo_cscv(rng.normal(0, 0.01, size=(400, 10)), n_splits=8)[0] for _ in range(60)]
    assert abs(np.mean(vals) - 0.5) < 0.1


def test_pbo_true_edge_is_near_zero():
    # One trial with true per-bar SR 0.25 among 9 noise trials, T=400: it is IS-best and also
    # OOS-best in virtually every split.
    rng = np.random.default_rng(7)
    vals = []
    for _ in range(20):
        M = rng.normal(0, 0.01, size=(400, 10))
        M[:, 3] += 0.0025
        vals.append(pbo_cscv(M, n_splits=8)[0])
    assert np.mean(vals) < 0.05


def test_pbo_edge_cases_and_default_splits():
    rng = np.random.default_rng(8)
    pbo, logits = pbo_cscv(rng.normal(size=(320, 5)))     # default S=16 -> 12870 combos
    assert logits.shape == (12870,) and 0.0 <= pbo <= 1.0 and np.all(np.isfinite(logits))
    with pytest.raises(ValueError):
        pbo_cscv(rng.normal(size=(100, 1)), 8)
    with pytest.raises(ValueError):
        pbo_cscv(rng.normal(size=(100, 3)), 7)
    with pytest.raises(ValueError):
        pbo_cscv(rng.normal(size=(10, 3)), 8)
    # constant (zero-variance) columns do not produce NaN
    M = np.zeros((80, 3))
    M[:, 0] = rng.normal(size=80)
    assert np.all(np.isfinite(pbo_cscv(M, 4)[1]))


# ---------------------------------------------------------------- perf_metrics
def _idx(n, start="2024-01-01"):
    return pd.date_range(start, periods=n, freq="D", tz="UTC")


def test_perf_metrics_keys_match_schema():
    rng = np.random.default_rng(9)
    n = 300
    ix = _idx(n)
    net = pd.Series(rng.normal(0.0004, 0.01, n), index=ix)
    held = pd.Series((rng.random(n) > 0.5).astype(float), index=ix)
    out = perf_metrics(net, net + 0.0001, pd.Series(0.0001, index=ix), held, pd.DataFrame(), 252,
                       benchmark=pd.Series(rng.normal(0, 0.01, n), index=ix))
    assert set(out) == set(Metrics.model_fields)
    Metrics(**out)                                   # validates types
    json.dumps(out, allow_nan=False)                 # no NaN/inf anywhere


def test_perf_metrics_hand_trades():
    held = np.array([0, 1, 1, 0, -1, -1, 0], dtype=float)
    net = np.array([0, .02, .01, 0, -.02, -.01, 0])
    out = perf_metrics(net, net, np.zeros(7), held, None, 252)
    assert out["n_trades"] == 2
    # trade 1: 1.02*1.01-1 = .0302 ; trade 2: .98*.99-1 = -.0298
    assert out["win_rate"] == pytest.approx(0.5)
    assert out["expectancy"] == pytest.approx((0.0302 - 0.0298) / 2)
    assert out["profit_factor"] == pytest.approx(0.0302 / 0.0298)
    assert out["exposure"] == pytest.approx(4 / 7)
    assert out["turnover"] == pytest.approx(4 / 7 * 252)         # |dpos| = 1,1,1,1 over 7 bars
    assert out["n_obs"] == 7


def test_trade_split_on_sign_flip_and_all_wins():
    out = perf_metrics(np.array([.01, .02, .01, .03]), np.array([.01, .02, .01, .03]), np.zeros(4),
                       np.array([1, 1, -1, -1.0]), None, 252)
    assert out["n_trades"] == 2 and out["win_rate"] == 1.0
    assert out["profit_factor"] is None                          # no losses: infinite -> None
    assert out["turnover"] == pytest.approx((1 + 2) / 4 * 252)


def test_trade_definition_same_sign_run():
    # size changes inside a same-sign run do NOT split a trade; trade return = compounded net.
    net = np.array([0.0, 0.01, 0.02, -0.005, 0.0])
    out = perf_metrics(net, net, np.zeros(5), np.array([0, 0.5, 0.7, 0.6, 0.0]), None, 252)
    assert out["n_trades"] == 1
    assert out["expectancy"] == pytest.approx(1.01 * 1.02 * 0.995 - 1)
    # 1, -1 is two trades (sign flip), going flat also ends a trade
    two = perf_metrics(np.array([.01, .01]), np.array([.01, .01]), np.zeros(2), np.array([1, -1.0]), None, 252)
    assert two["n_trades"] == 2
    gap = perf_metrics(np.zeros(3), np.zeros(3), np.zeros(3), np.array([1, 0, 1.0]), None, 252)
    assert gap["n_trades"] == 2


def test_perf_metrics_hand_values():
    r = np.array([0.01, 0.03])
    out = perf_metrics(r, r, np.array([0.001, 0.002]), np.ones(2), None, 252)
    assert out["sharpe"] == pytest.approx(math.sqrt(2) * math.sqrt(252))   # mean .02 / sd .0141421
    assert out["volatility"] == pytest.approx(0.0141421356 * math.sqrt(252))
    assert out["total_costs"] == pytest.approx(0.003)
    assert out["net_return"] == pytest.approx(1.01 * 1.03 - 1)
    # CAGR: 252 bars at +1% with ppy=252 -> one year
    c = perf_metrics(np.full(252, 0.01), np.full(252, 0.01), np.zeros(252), np.ones(252), None, 252)
    assert c["cagr"] == pytest.approx(1.01 ** 252 - 1)
    # half a year of the same compounding gives the same annualised rate
    c2 = perf_metrics(np.full(126, 0.01), np.full(126, 0.01), np.zeros(126), np.ones(126), None, 252)
    assert c2["cagr"] == pytest.approx(1.01 ** 252 - 1)
    # crypto ppy changes the annualisation, not the bar data
    s365 = perf_metrics(r, r, np.zeros(2), np.ones(2), None, 365)["sharpe"]
    assert s365 == pytest.approx(math.sqrt(2) * math.sqrt(365))


def test_drawdown_metrics_hand():
    ix = _idx(3)
    net = pd.Series([0.1, -0.2, 0.05], index=ix)
    out = perf_metrics(net, net, pd.Series(0.0, index=ix), pd.Series(1.0, index=ix), None, 252)
    # equity 1.1, .88, .924 ; peak 1.1 ; dd = 1 - .88/1.1 = .2 ; never recovers -> idx0 to idx2 = 2 days
    assert out["max_drawdown"] == pytest.approx(0.2)
    assert out["max_drawdown_duration_days"] == 2
    dd1, dd2 = 1 - 0.88 / 1.1, 1 - 0.924 / 1.1
    assert out["ulcer_index"] == pytest.approx(math.sqrt((dd1 ** 2 + dd2 ** 2) / 3))
    assert out["cagr"] is None and out["calmar"] is None      # 3 bars: too short to annualise
    dd = drawdown(pd.Series([1.0, 1.1, 0.88, 1.2]))
    np.testing.assert_allclose(dd.to_numpy(), [0, 0, 0.2, 0])
    # a loss from bar 0 counts (equity starts at 1.0 before the first bar)
    o2 = perf_metrics(np.array([-0.1, 0.05]), np.array([-0.1, 0.05]), np.zeros(2), np.ones(2), None, 252)
    assert o2["max_drawdown"] == pytest.approx(0.1)


def test_beta_alpha_recovered():
    # r = a + 1.5 b + e: b ~ N(0,.01), e ~ N(0,.0005), n=2500.
    # SE(beta) = .0005/(.01*50) = .001 ; SE(alpha_ann) ~ .0005/50*252 = .0025 -> tols 4 SE.
    rng = np.random.default_rng(10)
    n = 2500
    b = rng.normal(0, 0.01, n)
    r = 0.0002 + 1.5 * b + rng.normal(0, 0.0005, n)
    out = perf_metrics(r, r, np.zeros(n), np.ones(n), None, 252, benchmark=b)
    assert out["beta"] == pytest.approx(1.5, abs=0.004)
    assert out["alpha"] == pytest.approx(0.0002 * 252, abs=0.01)
    # a benchmark Series is aligned on the index
    ix = _idx(n)
    o2 = perf_metrics(pd.Series(r, ix), pd.Series(r, ix), pd.Series(0.0, ix), pd.Series(1.0, ix), None,
                      252, benchmark=pd.Series(b, ix).iloc[::-1])
    assert o2["beta"] == pytest.approx(out["beta"])


def test_moments_match_scipy():
    from scipy.stats import kurtosis, skew
    rng = np.random.default_rng(11)
    r = rng.standard_t(5, 1000) * 0.01
    out = perf_metrics(r, r, np.zeros(1000), np.ones(1000), None, 252)
    assert out["skew"] == pytest.approx(skew(r))
    assert out["kurtosis"] == pytest.approx(kurtosis(r, fisher=False))


def test_perf_dsr_uses_trial_sharpes():
    rng = np.random.default_rng(12)
    n = 500
    r = rng.normal(0.0008, 0.01, n)
    args = (r, r, np.zeros(n), np.ones(n), None, 252)
    plain = perf_metrics(*args)
    many = perf_metrics(*args, n_trials=100, trial_sharpes=rng.normal(0, 0.05, 100))
    assert plain["deflated_sharpe"] == pytest.approx(plain["probabilistic_sharpe"])
    assert many["deflated_sharpe"] < plain["probabilistic_sharpe"]
    assert many["n_trials"] == 100
    assert many["probabilistic_sharpe"] == pytest.approx(plain["probabilistic_sharpe"])
    # without trial_sharpes the variance is unknown -> DSR == PSR even if n_trials > 1
    assert perf_metrics(*args, n_trials=100)["deflated_sharpe"] == pytest.approx(plain["probabilistic_sharpe"])


def test_perf_metrics_degenerate_inputs():
    # empty
    e = perf_metrics(np.array([]), np.array([]), np.array([]), np.array([]), None, 252)
    assert e["n_obs"] == 0 and e["n_trades"] == 0 and e["sharpe"] is None
    json.dumps(e, allow_nan=False)
    # all flat, zero returns: no NaN, undefined ratios are None
    z = perf_metrics(np.zeros(50), np.zeros(50), np.zeros(50), np.zeros(50), None, 252)
    assert z["sharpe"] is None and z["sortino"] is None and z["calmar"] is None
    assert z["n_trades"] == 0 and z["win_rate"] is None and z["exposure"] == 0.0
    assert z["max_drawdown"] == 0.0 and z["net_return"] == 0.0
    assert z["probabilistic_sharpe"] is None
    json.dumps(z, allow_nan=False)
    # single bar
    s = perf_metrics(np.array([0.01]), np.array([0.01]), np.array([0.0]), np.array([1.0]), None, 252)
    assert s["volatility"] is None and s["sharpe"] is None and s["n_trades"] == 1
    json.dumps(s, allow_nan=False)
    # total wipe-out
    w = perf_metrics(np.array([-1.0, 0.5]), np.array([-1.0, 0.5]), np.zeros(2), np.ones(2), None, 252)
    assert w["cagr"] == -1.0
    json.dumps(w, allow_nan=False)
    # mismatched / non-finite input is rejected loudly
    with pytest.raises(ValueError):
        perf_metrics(np.zeros(3), np.zeros(3), np.zeros(3), np.zeros(2), None, 252)
    with pytest.raises(ValueError):
        perf_metrics(np.array([np.nan, 0.0]), np.zeros(2), np.zeros(2), np.zeros(2), None, 252)


def test_sharpe_function():
    assert sharpe(np.zeros(10), 252) is None
    assert sharpe([0.01], 252) is None
    r = np.array([0.01, 0.03, 0.02, 0.0])
    assert sharpe(r, 252, rf_annual=252 * 0.01) == pytest.approx(
        (r.mean() - 0.01) / r.std(ddof=1) * math.sqrt(252))


def test_rolling_sharpe_and_monthly():
    r = pd.Series([0.01, 0.03, 0.02, 0.0, 0.02], index=_idx(5))
    rs = rolling_sharpe(r, 3, 252)
    assert rs.iloc[:2].isna().all()
    w = r.iloc[:3]
    assert rs.iloc[2] == pytest.approx(w.mean() / w.std(ddof=1) * math.sqrt(252))
    ix = pd.DatetimeIndex(["2024-01-30", "2024-01-31", "2024-02-01", "2024-02-02"], tz="UTC")
    m = monthly_returns(pd.Series([0.01, 0.01, 0.02, -0.01], index=ix))
    assert m == pytest.approx({"2024-01": 1.01 * 1.01 - 1, "2024-02": 1.02 * 0.99 - 1})
    with pytest.raises(ValueError):
        monthly_returns(pd.Series([0.1, 0.2]))


def test_forecast_exports_still_work():
    import metrics
    assert callable(metrics.crps_samples) and callable(metrics.perf_metrics) and callable(metrics.pbo_cscv)
    assert "diebold_mariano" in metrics.__all__ and "pbo_cscv" in metrics.__all__
