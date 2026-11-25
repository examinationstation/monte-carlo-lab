"""Tests for backtest.resample (block bootstrap, trade shuffle, permutation null) and backtest.scenarios.

Tolerances are SE-justified in comments. Statistical tests use fixed seeds, so they are deterministic.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from backtest.resample import block_bootstrap_returns, permutation_returns, trade_segments, trade_shuffle
from backtest.scenarios import SCENARIOS, overlapping


def _lag1_acf(x: np.ndarray) -> float:
    # Independent implementation (Pearson correlation of adjacent pairs), not the engine's helper.
    return float(np.corrcoef(x[:-1], x[1:])[0, 1])


def _clustered_returns(T: int, seed: int) -> np.ndarray:
    """Returns with strong volatility clustering: log-vol AR(1) with phi = 0.98."""
    g = np.random.default_rng(seed)
    h = np.zeros(T)
    for t in range(1, T):
        h[t] = 0.98 * h[t - 1] + 0.15 * g.standard_normal()
    return 0.01 * np.exp(h) * g.standard_normal(T)


def _contains_run(row: np.ndarray, seg: np.ndarray) -> bool:
    L = seg.size
    return any(np.array_equal(row[i:i + L], seg) for i in range(row.size - L + 1))


# ---------------------------------------------------------------- block bootstrap

def test_block_bootstrap_shape_and_membership():
    r = np.random.default_rng(1).standard_normal(120)
    out = block_bootstrap_returns(r, n_boot=30, block_len=7, rng=np.random.default_rng(2))
    assert out.shape == (30, 120)
    assert np.isin(out, r).all()


def test_block_bootstrap_block_len_one_is_iid_draws_and_minimal_input_works():
    r = np.array([0.5])
    out = block_bootstrap_returns(r, n_boot=4, block_len=1, rng=np.random.default_rng(0))
    assert out.shape == (4, 1) and np.all(out == 0.5)


def test_block_bootstrap_mean_is_unbiased():
    # E[r*_t] = mean(r) exactly (each index is marginally Uniform), so the mean of the
    # n_boot resample means estimates mean(r) with SE = sd(resample means)/sqrt(n_boot).
    # Tolerance 4 SE gives a false-failure rate of about 6e-5 for the fixed seed.
    rng = np.random.default_rng(10)
    r = rng.normal(0.0005, 0.01, size=500)
    out = block_bootstrap_returns(r, n_boot=2000, block_len=10, rng=np.random.default_rng(11))
    means = out.mean(axis=1)
    se = means.std(ddof=1) / np.sqrt(means.size)
    assert abs(means.mean() - r.mean()) < 4 * se


def test_block_bootstrap_adjacency_matches_geometric_blocks():
    # Politis-Romano: after each draw the next index is i+1 (circular) with prob 1-p, else a
    # fresh Uniform draw. So P(out[t+1] is the original successor of out[t]) = (1-p) + p/T.
    # Pairs are counted over n_boot*(T-1) draws; tolerance 6 Bernoulli SE (with the
    # within-path dependence of a renewal process negligible at this length).
    T, L, n_boot = 500, 10, 200
    p = 1.0 / L
    r = np.arange(T, dtype=float)  # unique values: value == original row index
    out = block_bootstrap_returns(r, n_boot=n_boot, block_len=L, rng=np.random.default_rng(3)).astype(int)
    nxt = (out[:, :-1] + 1) % T
    hit = (out[:, 1:] == nxt).mean()
    expected = (1 - p) + p / T
    n_pairs = n_boot * (T - 1)
    se = np.sqrt(expected * (1 - expected) / n_pairs)
    assert abs(hit - expected) < 6 * se


def test_block_bootstrap_keeps_volatility_clustering_better_than_iid():
    # Lag-1 ACF of squared returns: the block bootstrap keeps ~ (1-1/L) of the original
    # pair dependence, the iid bootstrap destroys it (expected ~ 0, up to -1/T bias).
    # Tolerance for the mean over n_boot paths: 0.05 (about 4 SE of the iid ACF mean, whose
    # per-path SD is ~ 1/sqrt(T) = 0.045, over 200 paths).
    r = _clustered_returns(1000, seed=5)
    orig = _lag1_acf(r * r)
    assert orig > 0.2  # the planted clustering is really there
    blk = block_bootstrap_returns(r, 200, 20, np.random.default_rng(6))
    iid = block_bootstrap_returns(r, 200, 1, np.random.default_rng(7))
    blk_acf = np.mean([_lag1_acf(row * row) for row in blk])
    iid_acf = np.mean([_lag1_acf(row * row) for row in iid])
    assert abs(iid_acf) < 0.05
    assert blk_acf > 0.6 * orig
    assert abs(blk_acf - orig) < abs(iid_acf - orig)


def test_block_bootstrap_deterministic_per_seed():
    r = np.random.default_rng(4).standard_normal(200)
    a = block_bootstrap_returns(r, 10, 5, np.random.default_rng(99))
    b = block_bootstrap_returns(r, 10, 5, np.random.default_rng(99))
    c = block_bootstrap_returns(r, 10, 5, np.random.default_rng(100))
    assert np.array_equal(a, b)
    assert not np.array_equal(a, c)


def test_block_bootstrap_errors():
    r = np.ones(10)
    with pytest.raises(ValueError):
        block_bootstrap_returns(r, 5, 0.5, np.random.default_rng(0))
    with pytest.raises(ValueError):
        block_bootstrap_returns(np.array([0.1, np.nan]), 5, 2, np.random.default_rng(0))
    with pytest.raises(ValueError):
        block_bootstrap_returns(r, 0, 2, np.random.default_rng(0))
    with pytest.raises(TypeError):
        block_bootstrap_returns(r, 5, 2, np.random.RandomState(0))


# ---------------------------------------------------------------- trade shuffle

def _trade_series(seed: int, n_seg: int = 30):
    """Unique returns plus positions made of alternating flat gaps and trades (values +1/-1/0.5)."""
    g = np.random.default_rng(seed)
    rets, pos = [], []
    for _ in range(n_seg):
        gap = int(g.integers(0, 4))
        rets += list(g.standard_normal(gap) * 0.01)
        pos += [0.0] * gap
        L = int(g.integers(1, 8))
        val = float(g.choice([1.0, -1.0, 0.5]))
        rets += list(g.standard_normal(L) * 0.01)
        pos += [val] * L
    return np.array(rets), np.array(pos)


def test_trade_shuffle_preserves_bars_trades_and_compounding():
    r, h = _trade_series(seed=21)
    T = r.size
    out = trade_shuffle(r, h, n_boot=20, rng=np.random.default_rng(22))
    assert out.shape == (20, T)
    # gap/trade layout is a rearrangement of the same bars: same multiset of returns
    base_sorted = np.sort(r)
    trade_mask = (h != 0)
    # trades (independent re-implementation): maximal runs of non-zero held with the same sign
    trades, i = [], 0
    while i < T:
        if h[i] == 0:
            i += 1
            continue
        j = i + 1
        while j < T and h[j] != 0 and np.sign(h[j]) == np.sign(h[i]):
            j += 1
        trades.append(r[i:j])
        i = j
    for row in out:
        assert np.array_equal(np.sort(row), base_sorted)
        # compounded return over all bars is identical (exact up to float rounding)
        assert np.prod(1 + row) == pytest.approx(np.prod(1 + r), rel=1e-12)
        # every whole trade survives intact as a contiguous run
        for seg in trades:
            assert _contains_run(row, seg)
    assert trade_mask.sum() > 0


def test_trade_shuffle_known_answer_layout():
    # positions [1,1,0,0,1,1,1,0]: trade A = bars 0-1, gap = bars 2-3, trade B = bars 4-6, gap = bar 7.
    # With 2 trades there are exactly two layouts:
    #   identity: A  [c d]  B  [h]        swapped: B  [c d]  A  [h]
    r = np.array([1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0])
    h = np.array([1, 1, 0, 0, 1, 1, 1, 0], dtype=float)
    identity = np.array([1, 2, 3, 4, 5, 6, 7, 8], dtype=float)
    swapped = np.array([5, 6, 7, 3, 4, 1, 2, 8], dtype=float)
    out = trade_shuffle(r, h, n_boot=60, rng=np.random.default_rng(8))
    seen = {tuple(row) for row in out}
    assert seen <= {tuple(identity), tuple(swapped)}
    # 2^-60 chance of never seeing the swap, so both layouts must appear
    assert len(seen) == 2


def test_trade_segments_same_sign_definition():
    # vol-target style sizes of one long position: a size change is NOT a new trade
    assert trade_segments(np.array([0.5, 0.7, 0.6])) == [(0, 3)]
    # a sign flip starts a new trade
    assert trade_segments(np.array([1.0, -1.0])) == [(0, 1), (1, 2)]
    # going flat (0 or NaN) ends a trade; a flat gap is never part of a trade
    assert trade_segments(np.array([0.5, 0.5, 0.0, 0.7, np.nan, -0.3, -0.3])) == [(0, 2), (3, 4), (5, 7)]
    # nothing held, and empty input
    assert trade_segments(np.zeros(4)) == []
    assert trade_segments(np.array([])) == []


def test_trade_shuffle_sized_positions_one_trade_is_identity():
    # 0.5, 0.7, 0.6 is one trade, so there is nothing to shuffle
    r = np.random.default_rng(9).standard_normal(6)
    h = np.array([0.0, 0.5, 0.7, 0.6, 0.0, 0.0])
    out = trade_shuffle(r, h, 4, np.random.default_rng(0))
    assert np.array_equal(out, np.tile(r, (4, 1)))


def test_trade_shuffle_no_or_single_trade_is_identity():
    r = np.random.default_rng(3).standard_normal(20)
    flat = np.zeros(20)
    out = trade_shuffle(r, flat, n_boot=3, rng=np.random.default_rng(0))
    assert np.array_equal(out, np.tile(r, (3, 1)))
    single = np.zeros(20)
    single[5:9] = 1.0
    out = trade_shuffle(r, single, n_boot=3, rng=np.random.default_rng(0))
    assert np.array_equal(out, np.tile(r, (3, 1)))


def test_trade_shuffle_deterministic_and_shape_check():
    r, h = _trade_series(seed=30)
    a = trade_shuffle(r, h, 5, np.random.default_rng(1))
    b = trade_shuffle(r, h, 5, np.random.default_rng(1))
    assert np.array_equal(a, b)
    with pytest.raises(ValueError):
        trade_shuffle(r, h[:-1], 5, np.random.default_rng(1))


# ---------------------------------------------------------------- permutation null

def test_permutation_shape_and_full_exposure_is_row_permutation():
    m = np.random.default_rng(40).standard_normal(100)
    held = np.ones(100)
    out = permutation_returns(m, held, 15, "shuffle_returns", 1, np.random.default_rng(41))
    assert out.shape == (15, 100) and out.dtype == np.float64
    for row in out:
        assert np.array_equal(np.sort(row), np.sort(m))


def test_permutation_held_is_fixed_multiplier():
    m = np.random.default_rng(42).standard_normal(50)
    held = np.where(np.arange(50) % 3 == 0, 0.0, -0.5)
    out = permutation_returns(m, held, 5, "shuffle_returns", 1, np.random.default_rng(43))
    # zero-held bars earn exactly zero in every null path
    assert np.all(out[:, held == 0] == 0.0)


def test_block_shuffle_keeps_blocks_and_tail():
    T, L = 103, 5  # 20 full blocks + tail of 3 rows that stays in place
    m = np.random.default_rng(44).standard_normal(T)
    out = permutation_returns(m, np.ones(T), 10, "block_shuffle_returns", L, np.random.default_rng(45))
    blocks = [m[b * L:(b + 1) * L] for b in range(20)]
    for row in out:
        assert np.array_equal(row[100:], m[100:])
        for b in range(20):
            assert any(np.array_equal(row[b * L:(b + 1) * L], blk) for blk in blocks)


def test_permutation_errors():
    m = np.ones(10)
    h = np.ones(10)
    with pytest.raises(ValueError):
        permutation_returns(m, h, 5, "bogus", 2, np.random.default_rng(0))
    with pytest.raises(ValueError):
        permutation_returns(m, h, 5, "block_shuffle_returns", 0, np.random.default_rng(0))
    with pytest.raises(ValueError):  # 10 rows, block 6 -> one full block only
        permutation_returns(m, h, 5, "block_shuffle_returns", 6, np.random.default_rng(0))
    with pytest.raises(ValueError):
        permutation_returns(m, h[:5], 5, "shuffle_returns", 1, np.random.default_rng(0))


def test_permutation_deterministic_per_seed():
    m = np.random.default_rng(46).standard_normal(60)
    h = np.sign(np.random.default_rng(47).standard_normal(60))
    a = permutation_returns(m, h, 8, "shuffle_returns", 1, np.random.default_rng(5))
    b = permutation_returns(m, h, 8, "shuffle_returns", 1, np.random.default_rng(5))
    assert np.array_equal(a, b)


def _p_value(obs: float, null: np.ndarray) -> float:
    return (1 + int(np.sum(null >= obs))) / (1 + null.size)


def test_permutation_zero_edge_gives_uniform_pvalues():
    # Positions independent of the market: under H0 the observed statistic is exchangeable with
    # the null draws, so the rank of p is uniform on {1/(n+1), ..., 1}. With n_perm = 199,
    # P(p < 0.05) = 9/200 = 0.045. Over 300 sims the SE of the fraction is
    # sqrt(0.045*0.955/300) = 0.012; the bound is 0.045 + 4 SE = 0.093.
    # Mean p is 0.5025 with SE sqrt(1/12)/sqrt(300) = 0.0167; tolerance 4 SE = 0.067.
    n_sims, n_perm, T = 300, 199, 250
    held = np.random.default_rng(50).choice([0.0, 1.0], size=T)
    pvals = []
    for s in range(n_sims):
        g = np.random.default_rng(1000 + s)
        m = g.normal(0.0, 0.01, size=T)
        obs = float(np.sum(held * m))
        null = permutation_returns(m, held, n_perm, "shuffle_returns", 1, g).sum(axis=1)
        pvals.append(_p_value(obs, null))
    pvals = np.asarray(pvals)
    assert np.mean(pvals < 0.05) < 0.093
    assert abs(pvals.mean() - 0.5) < 0.067


def test_permutation_planted_edge_is_significant():
    # Held = 1 exactly on up-days (a planted, strong edge). Observed sum = sum of up-day returns,
    # far above the null (held is fixed, market shuffled, null mean ~ 0). With 499 draws the
    # smallest possible p is 1/500 = 0.002 < 0.01.
    g = np.random.default_rng(60)
    m = g.normal(0.0, 0.01, size=400)
    held = (m > 0).astype(float)
    obs = float(np.sum(held * m))
    null = permutation_returns(m, held, 499, "shuffle_returns", 1, np.random.default_rng(61)).sum(axis=1)
    assert _p_value(obs, null) < 0.01


# ---------------------------------------------------------------- scenarios

EXPECTED_DATES = {
    "gfc_2008": ("2007-10-09", "2009-03-09", "equity"),
    "covid_2020": ("2020-02-19", "2020-03-23", "any"),
    "rates_2022": ("2022-01-03", "2022-10-12", "equity"),
    "crypto_2018": ("2017-12-17", "2018-12-15", "crypto"),
    "crypto_may_2021": ("2021-05-12", "2021-07-20", "crypto"),
    "crypto_2022": ("2022-04-01", "2022-11-21", "crypto"),
    "volmageddon_2018": ("2018-01-26", "2018-02-08", "equity"),
}


def test_scenario_presets_match_spec():
    assert set(SCENARIOS) == set(EXPECTED_DATES)
    for name, (start, end, ac) in EXPECTED_DATES.items():
        spec = SCENARIOS[name]
        assert (spec["start"], spec["end"], spec["asset_class"]) == (start, end, ac)
        assert isinstance(spec["label"], str) and spec["label"]


def _bdays(start: str, end: str) -> pd.DatetimeIndex:
    return pd.bdate_range(start, end, tz="UTC")


def test_overlapping_filters_by_asset_class_and_coverage():
    idx = _bdays("2000-01-03", "2025-12-31")
    eq = overlapping(idx, "equity")
    assert {"gfc_2008", "covid_2020", "rates_2022", "volmageddon_2018"} <= set(eq)
    assert not {"crypto_2018", "crypto_may_2021", "crypto_2022"} & set(eq)
    cr = overlapping(idx, "crypto")
    assert {"covid_2020", "crypto_2018", "crypto_may_2021", "crypto_2022"} <= set(cr)
    assert "gfc_2008" not in cr and "rates_2022" not in cr
    # "any" returns every preset that has enough rows
    assert set(overlapping(idx, "any")) == set(SCENARIOS)


def test_overlapping_requires_min_rows_and_respects_window():
    # 4 bars inside covid_2020 only -> excluded; 7 bars -> included
    short = pd.DatetimeIndex(["2020-02-24", "2020-02-25", "2020-02-26", "2020-02-27"], tz="UTC")
    assert "covid_2020" not in overlapping(short, "equity")
    longer = _bdays("2020-02-20", "2020-02-28")
    assert "covid_2020" in overlapping(longer, "equity")
    # end date is included whatever the bar time
    end_day = pd.DatetimeIndex(
        [f"2020-03-{d:02d} 15:30" for d in range(16, 24)], tz="UTC"
    )
    assert "covid_2020" in overlapping(end_day, "equity")  # rows 16..23 Mar, 5+ inside


def test_overlapping_accepts_naive_index_and_rejects_bad_input():
    naive = pd.bdate_range("2018-01-22", "2018-02-12")  # tz-naive, treated as UTC
    assert "volmageddon_2018" in overlapping(naive, "equity")
    with pytest.raises(TypeError):
        overlapping(pd.Index(["2018-01-02"]), "equity")
    with pytest.raises(ValueError):
        overlapping(naive, "bonds")
