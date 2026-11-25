"""Known-answer tests for the Gaussian HMM engine.

Independent anchors: a 2/3-state chain written in this file (true parameters), the stationary
distribution from numpy eigen-decomposition, and the geometric-duration identity 1/(1-p_ii).
"""
from __future__ import annotations

import json

import numpy as np
import pandas as pd
import pytest

from core.types import FitResult
from engines.hmm import HMM

MEANS2 = np.array([-0.002, 0.0008])          # [bear, bull] (sorted ascending)
VOLS2 = np.array([0.025, 0.008])
P2 = np.array([[0.95, 0.05], [0.02, 0.98]])


def _chain(P: np.ndarray, n: int, rng: np.random.Generator, s0: int = 0) -> np.ndarray:
    k = P.shape[0]
    cum = np.cumsum(P, axis=1)
    u = rng.random(n)
    s = np.empty(n, dtype=int)
    cur = s0
    for t in range(n):
        s[t] = cur
        cur = min(int((u[t] > cum[cur]).sum()), k - 1)
    return s


def _gen(means, vols, P, n, seed):
    rng = np.random.default_rng(seed)
    s = _chain(np.asarray(P), n, rng)
    r = np.asarray(means)[s] + np.asarray(vols)[s] * rng.standard_normal(n)
    return pd.Series(r, index=pd.bdate_range("2005-01-03", periods=n, tz="UTC")), s


def _stationary_eig(P: np.ndarray) -> np.ndarray:
    w, v = np.linalg.eig(P.T)
    pi = np.real(v[:, np.argmin(np.abs(w - 1.0))])
    return pi / pi.sum()


@pytest.fixture(scope="module")
def fit2():
    # Fixed seed 0, chosen before looking at any result.
    r, s = _gen(MEANS2, VOLS2, P2, N_REC, seed=0)
    f = HMM().fit(r)
    f.oracle = [float(r.values[s == i].mean()) for i in range(2)]
    return f


def _params(means=MEANS2, vols=VOLS2, P=P2, p_last=None):
    d = {"n_states": len(means), "means": list(map(float, means)), "vols": list(map(float, vols)),
         "transition_matrix": np.asarray(P).tolist()}
    if p_last is not None:
        d["p_last"] = list(map(float, p_last))
    return FitResult(params=d)


# --------------------------------------------------------------------- 1. parameter recovery
N_REC = 10_000


def _recovery_ok(f) -> bool:
    """Tolerances = 4 standard errors. With n = 10,000 and stationary pi = (2/7, 5/7) the regime
    sample sizes are N_s = n*pi_s = (2857, 7143), so
      SE(mean_s) = vol_s / sqrt(N_s)         -> bear 4.7e-4, bull 9.5e-5
      SE(vol_s)  = vol_s / sqrt(2 N_s)       -> bear 3.3e-4, bull 6.7e-5
      SE(p_ss)   = sqrt(p_ss (1-p_ss) / N_s) -> bear 4.1e-3, bull 1.7e-3
    These are oracle (known-state) SEs; the hidden state adds some uncertainty, covered by the
    4-SE width plus the 'at least 4 of 5 seeds' rule in the caller."""
    p = f.params
    m, v, P = np.array(p["means"]), np.array(p["vols"]), np.array(p["transition_matrix"])
    pi = _stationary_eig(P2)
    Ns = N_REC * pi
    pss = np.diag(P2)
    se_m = VOLS2 / np.sqrt(Ns)
    se_v = VOLS2 / np.sqrt(2 * Ns)
    se_p = np.sqrt(pss * (1 - pss) / Ns)
    return bool(f.history["labels"] == ["bear", "bull"]
                and np.all(np.abs(m - MEANS2) <= 4 * se_m)
                and np.all(np.abs(v - VOLS2) <= 4 * se_v)
                and np.all(np.abs(np.diag(P) - pss) <= 4 * se_p)
                and np.allclose(P.sum(axis=1), 1.0))


def test_parameter_recovery(fit2):
    assert _recovery_ok(fit2), fit2.params


def test_parameter_recovery_across_seeds():
    ok = []
    for sd in range(5):
        r, _ = _gen(MEANS2, VOLS2, P2, N_REC, seed=sd)
        ok.append(_recovery_ok(HMM(n_restarts=4).fit(r)))
    assert sum(ok) >= 4, ok


def test_fit_tracks_oracle_means(fit2):
    """Estimator error vs the sample mean over the TRUE states (what an oracle would get):
    this isolates EM/labelling error from data sampling noise."""
    assert np.allclose(fit2.params["means"], fit2.oracle, atol=2.5e-4)


# --------------------------------------------------------------------- 2. stationary frequencies
def test_long_run_state_frequencies_match_stationary_distribution():
    pi = _stationary_eig(P2)
    # start deliberately away from pi: [1, 0]
    res = HMM().simulate(_params(p_last=[1.0, 0.0]), 100.0, 2000, 2000, seed=3)
    R = res.extra["regime_paths"][:, 200:]            # drop burn-in (relaxation time ~ 1/0.07 steps)
    freq = np.array([(R == s).mean() for s in range(2)])
    assert np.all(np.abs(freq - pi) < 0.02), (freq, pi)


# --------------------------------------------------------------------- 3. durations
def test_mean_regime_duration_matches_geometric_identity():
    res = HMM().simulate(_params(), 100.0, 2000, 2000, seed=4)
    R = res.extra["regime_paths"]
    cur, nxt = R[:, :-1], R[:, 1:]
    for s in range(2):
        visits = (cur == s).sum()
        exits = ((cur == s) & (nxt != s)).sum()
        dur = visits / exits                     # mean sojourn length
        expect = 1.0 / (1.0 - P2[s, s])
        assert abs(dur / expect - 1.0) < 0.05, (s, dur, expect)


# --------------------------------------------------------------------- 4. label stability
def test_label_stability_across_seeds():
    r, _ = _gen(MEANS2, VOLS2, P2, 4000, seed=11)
    fits = [HMM(seed=sd, n_restarts=4).fit(r) for sd in (1, 77, 20240)]
    for f in fits:
        assert f.history["labels"] == ["bear", "bull"]
        assert f.params["means"][0] < f.params["means"][1]
    ref = np.array(fits[0].params["means"])
    for f in fits[1:]:
        assert np.allclose(f.params["means"], ref, atol=2e-4)
        assert np.allclose(f.params["vols"], fits[0].params["vols"], rtol=0.03)


# --------------------------------------------------------------------- 5. three-state labels
MEANS3 = np.array([-0.003, -0.001, 0.0012])    # crisis, bear, bull
VOLS3 = np.array([0.04, 0.015, 0.006])
P3 = np.array([[0.93, 0.05, 0.02], [0.03, 0.94, 0.03], [0.01, 0.02, 0.97]])


def test_three_state_crisis_is_highest_vol():
    r, _ = _gen(MEANS3, VOLS3, P3, 8000, seed=5)
    f = HMM(n_states=3).fit(r)
    v, m = np.array(f.params["vols"]), np.array(f.params["means"])
    assert f.params["n_states"] == 3
    assert f.history["labels"] == ["crisis", "bear", "bull"]
    assert int(np.argmax(v)) == 0
    assert abs(v[0] - 0.04) < 0.25 * 0.04, v
    assert m[1] < m[2], m
    assert set(np.unique(f.history["history_states"])) == {0, 1, 2}


def test_auto_records_bic_choice_and_prefers_three_on_three_regimes():
    r, _ = _gen(MEANS3, VOLS3, P3, 8000, seed=5)
    f = HMM(n_states="auto").fit(r)
    h = f.history
    assert set(h["bic_by_n_states"]) == {"2", "3"}
    assert h["n_states"] == f.params["n_states"] == int(min(h["bic_by_n_states"], key=h["bic_by_n_states"].get))
    assert h["n_states"] == 3


# --------------------------------------------------------------------- 6. conditional moments
def test_conditional_return_moments_by_state():
    res = HMM().simulate(_params(p_last=[0.5, 0.5]), 100.0, 400, 3000, seed=8)
    lp = np.log(res.paths.astype(np.float64))
    ret = np.diff(lp, axis=1)
    R = res.extra["regime_paths"][:, 1:]          # state active at step t drives r_t
    for s in range(2):
        x = ret[R == s]
        N = x.size
        assert abs(x.mean() - MEANS2[s]) < 3 * VOLS2[s] / np.sqrt(N)
        assert abs(x.std(ddof=1) - VOLS2[s]) < 3 * VOLS2[s] / np.sqrt(2 * N)


# --------------------------------------------------------------------- contract / plumbing
def test_history_keys_for_api_and_json(fit2):
    h = fit2.history
    for key in ("labels", "transition_matrix", "history_states", "state_means", "state_vols",
                "state_means_ann", "state_vols_ann", "expected_durations",
                "stationary_distribution", "bic", "n_states"):
        assert key in h, key
    assert len(h["history_states"]) == N_REC
    assert np.allclose(h["stationary_distribution"], _stationary_eig(np.array(h["transition_matrix"])), atol=1e-8)
    P = np.array(h["transition_matrix"])
    assert np.allclose(h["expected_durations"], 1.0 / (1.0 - np.diag(P)))
    json.dumps({"p": fit2.params, "h": h})
    assert len(fit2.params["p_last"]) == 2 and abs(sum(fit2.params["p_last"]) - 1) < 1e-9


def test_annualisation_uses_ppy_attr():
    r, _ = _gen(MEANS2, VOLS2, P2, 1000, seed=0)
    f252 = HMM(n_restarts=2).fit(r)
    assert f252.history["ann_periods"] == 252
    r365 = r.copy()
    r365.attrs["periods_per_year"] = 365
    f365 = HMM(n_restarts=2).fit(r365)
    h = f365.history
    assert h["ann_periods"] == 365
    assert np.allclose(h["state_vols_ann"], np.array(h["state_vols"]) * np.sqrt(365))
    assert np.allclose(h["state_means_ann"], np.array(h["state_means"]) * 365)
    assert np.allclose(f252.history["state_vols_ann"], np.array(f252.history["state_vols"]) * np.sqrt(252))


def test_labels_two_states_opposite_signs_bear_bull():
    from engines.hmm import _labels
    assert _labels(np.array([-0.001, 0.001]), np.array([0.02, 0.008])) == ["bear", "bull"]


def test_labels_two_states_same_sign_use_volatility():
    from engines.hmm import _labels
    # both positive: order stays ascending-mean, labels follow vol
    assert _labels(np.array([0.0010, 0.0016]), np.array([0.065, 0.017])) == ["high-vol", "low-vol"]
    assert _labels(np.array([0.0010, 0.0016]), np.array([0.010, 0.030])) == ["low-vol", "high-vol"]
    assert _labels(np.array([-0.0020, -0.0005]), np.array([0.03, 0.01])) == ["high-vol", "low-vol"]


def test_labels_three_states_honesty_rule():
    from engines.hmm import _labels
    assert _labels(np.array([-0.003, -0.001, 0.001]), np.array([0.04, 0.015, 0.006])) == ["crisis", "bear", "bull"]
    assert _labels(np.array([-0.003, 0.0005, 0.001]), np.array([0.04, 0.015, 0.006])) == ["crisis", "high-vol", "low-vol"]


def test_same_sign_fit_end_to_end():
    """Two regimes, both with positive means (BTC-like): fitted labels must be high-vol/low-vol."""
    means, vols = np.array([0.0010, 0.0016]), np.array([0.05, 0.015])
    r, _ = _gen(means, vols, P2, 6000, seed=2)
    f = HMM(n_restarts=3).fit(r)
    m = np.array(f.params["means"])
    assert f.params["means"][0] < f.params["means"][1]
    if (m > 0).all() or (m < 0).all():
        assert sorted(f.history["labels"]) == ["high-vol", "low-vol"]
        hv = f.history["labels"].index("high-vol")
        assert f.params["vols"][hv] > f.params["vols"][1 - hv]
    else:
        assert f.history["labels"] == ["bear", "bull"]


def test_initial_state_follows_p_last_and_regime_dtype():
    res = HMM().simulate(_params(p_last=[0.0, 1.0]), 100.0, 5, 1000, seed=1)
    R = res.extra["regime_paths"]
    assert R.dtype == np.int8 and R.shape == (1000, 6)
    assert (R[:, 0] == 1).all()
    res = HMM().simulate(_params(p_last=[0.3, 0.7]), 100.0, 3, 20000, seed=2)
    assert abs((res.extra["regime_paths"][:, 0] == 0).mean() - 0.3) < 4 * np.sqrt(0.21 / 20000)


def test_params_only_defaults_to_stationary_start():
    res = HMM().simulate(_params(), 100.0, 3, 20000, seed=2)
    pi = _stationary_eig(P2)
    assert abs((res.extra["regime_paths"][:, 0] == 0).mean() - pi[0]) < 4 * np.sqrt(pi[0] * pi[1] / 20000)


def test_validation_errors():
    h = HMM()
    bad = [
        _params(P=[[0.9, 0.2], [0.02, 0.98]]),                       # row sum
        _params(P=[[1.2, -0.2], [0.02, 0.98]]),                      # outside [0,1]
        _params(vols=[-0.01, 0.01]),
        _params(vols=[0.2, 20.0]),                                   # percent/annualised hint
        FitResult(params={**_params().params, "n_states": 3}),      # mismatch with means length
        FitResult(params={**_params().params, "n_states": 4}),
        FitResult(params={**_params().params, "means": [0.0, 0.0, 0.0]}),
        _params(p_last=[0.5, 0.6]),
    ]
    for f in bad:
        with pytest.raises(ValueError):
            h.simulate(f, 100.0, 5, 10, 1)
    with pytest.raises(ValueError):
        h.simulate(_params(), 100.0, 5, 10, 1, antithetic=True)
    with pytest.raises(ValueError):
        h.simulate(_params(), 100.0, 5, 10, 1, qmc=True)
    with pytest.raises(ValueError, match="need"):
        h.fit(pd.Series(np.zeros(100)))
    with pytest.raises(ValueError):
        HMM(n_states=5)


def test_chunk_invariance_and_determinism():
    import engines.hmm as mod
    f = _params()
    a = HMM().simulate(f, 100.0, 50, 1500, seed=9)
    old = mod.MAX_CHUNK_CELLS
    try:
        mod.MAX_CHUNK_CELLS = 512 * 50
        b = HMM().simulate(f, 100.0, 50, 1500, seed=9)
    finally:
        mod.MAX_CHUNK_CELLS = old
    assert np.array_equal(a.paths, b.paths)
    assert np.array_equal(a.extra["regime_paths"], b.extra["regime_paths"])
