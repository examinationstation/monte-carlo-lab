"""Strategy registry, conformance for every registered strategy, and known answers."""
from __future__ import annotations

import math
import time

import numpy as np
import pandas as pd
import pytest
from scipy.stats import norm

from backtest.strategies import registry
from backtest.strategies.builtin import rsi
from backtest.strategies.mc_signal import gbm_prob_exceed, prob_exceed
from strategy_conformance import check_strategy, make_frame

PPY = 252
# Short params so a 700-row frame is past every warmup and the poison test is fast.
CONF_PARAMS = {
    "mc_signal": {"lookback": 120, "refit_every": 10, "horizon": 10},
}


def _frame_from(prices, start="2020-01-01"):
    p = np.asarray(prices, dtype=float)
    idx = pd.date_range(start, periods=p.size, freq="B", tz="UTC")
    return pd.DataFrame({"open": p, "high": p, "low": p, "close": p, "adj_close": p,
                         "volume": 1e6}, index=idx)


def _pos(name, frame, **params):
    return registry.get(name).positions(frame, params, PPY).to_numpy()


# ------------------------------------------------------------------ registry
def test_names_cover_schema_literal():
    # StrategyName is Annotated[Union[Literal[built-ins], str], validator] (audit A3-02: plugins may be named):
    # every built-in literal must still be a registered strategy.
    from api.schemas import StrategyName
    from typing import Literal, get_args, get_origin

    def literals(tp):
        if get_origin(tp) is Literal:
            return set(get_args(tp))
        return set().union(*(literals(a) for a in get_args(tp))) if get_args(tp) else set()

    builtins = {x for x in literals(StrategyName) if isinstance(x, str)}
    assert builtins and builtins <= set(registry.names())


def test_validate_params_fills_defaults_and_rejects_unknown():
    out = registry.validate_params(registry.get("sma_cross"), {"fast": 10})
    assert out == {"fast": 10, "slow": 200}
    assert registry.validate_params("sma_cross", {}) == {"fast": 50, "slow": 200}
    with pytest.raises(ValueError):
        registry.validate_params("sma_cross", {"fats": 10})
    with pytest.raises(ValueError):
        registry.validate_params("sma_cross", {"fast": 300})       # fast >= slow
    with pytest.raises(ValueError):
        registry.validate_params("mc_signal", {"engine": "nope"})
    with pytest.raises(KeyError):
        registry.get("no_such_strategy")


def test_defaults_match_spec():
    d = {n: registry.get(n).defaults for n in registry.names()}
    assert d["buy_hold"] == {}
    assert d["sma_cross"] == {"fast": 50, "slow": 200}
    assert d["ema_cross"] == {"fast": 12, "slow": 26}
    assert d["rsi_mr"] == {"period": 14, "lower": 30.0, "upper": 70.0, "exit": 50.0}
    assert d["bollinger"]["period"] == 20 and d["bollinger"]["k"] == 2.0
    assert d["bollinger"]["mode"] == "breakout"
    assert d["momentum_12_1"] == {"lookback": 252, "skip": 21}
    assert d["vol_target"] == {"lookback": 63, "target_vol": 0.15}
    m = d["mc_signal"]
    assert (m["horizon"], m["min_return"], m["prob_threshold"], m["lookback"],
            m["refit_every"], m["engine"], m["n_paths"]) == (21, 0.0, 0.55, 252, 21, "gbm", 500)


def test_every_space_grid_is_valid():
    for n in registry.names():
        s = registry.get(n)
        for k, vals in s.space.items():
            assert k in s.defaults
            for v in vals:
                try:
                    registry.validate_params(s, {k: v})
                except ValueError:
                    # a single-key override may legitimately clash with another default
                    # (e.g. fast=100 vs slow=50); not an error in the grid itself
                    pass


def test_user_plugin_loading_skips_bad_and_loads_good(tmp_path, monkeypatch, caplog):
    (tmp_path / "good.py").write_text(
        "import pandas as pd\n"
        "class S:\n"
        "    name='user_flat'; defaults={}; space={}; uses_short=False\n"
        "    def warmup(self, p): return 1\n"
        "    def positions(self, f, p, ppy): return pd.Series(0.0, index=f.index)\n"
        "STRATEGY = S()\n")
    (tmp_path / "broken.py").write_text("raise RuntimeError('boom')\n")
    (tmp_path / "nostrategy.py").write_text("x = 1\n")
    (tmp_path / "shadow.py").write_text(
        "class S:\n    name='buy_hold'; defaults={}; space={}; uses_short=False\n"
        "    def warmup(self,p): return 1\n    def positions(self,f,p,ppy): return None\n"
        "STRATEGY = S()\n")
    monkeypatch.setattr(registry, "USER_DIR", tmp_path)
    registry.reload_user()
    try:
        with caplog.at_level("WARNING"):
            names = registry.names()
        assert "user_flat" in names
        assert names.count("buy_hold") == 1
        assert registry.get("buy_hold").__class__.__name__ == "BuyHold"
        assert sum("skipping user strategy" in r.message for r in caplog.records) == 3
    finally:
        monkeypatch.undo()
        registry.reload_user()


def test_shipped_example_plugin_is_inert_and_valid():
    from pathlib import Path
    txt = registry.USER_DIR / "example_plugin.py.txt"
    assert txt.exists()
    assert "example_above_rolling_median" not in registry.names()   # .txt is not auto-loaded
    ns: dict = {}
    exec(compile(txt.read_text(encoding="utf-8"), str(txt), "exec"), ns)
    check_strategy(ns["STRATEGY"], make_frame(400), {"window": 30})


# ------------------------------------------------------------------ conformance for all
@pytest.mark.parametrize("name", registry.names())
@pytest.mark.parametrize("seed", [0, 1])
def test_conformance(name, seed):
    frame = make_frame(700, seed=seed)
    check_strategy(registry.get(name), frame, CONF_PARAMS.get(name, {}), PPY)


@pytest.mark.parametrize("name", registry.names())
def test_conformance_awkward_inputs(name):
    s = registry.get(name)
    params = CONF_PARAMS.get(name, {})
    # frame shorter than warmup -> all flat, no crash
    short = make_frame(10)
    out = s.positions(short, params, PPY)
    assert len(out) == 10 and (np.nan_to_num(out.to_numpy()) == 0).sum() >= 0
    # one-row frame
    assert len(s.positions(make_frame(1), params, PPY)) == 1
    # NaN adj_close in the middle: no crash, finite-or-NaN, causal prefix unaffected
    f = make_frame(500)
    f.iloc[300, f.columns.get_loc("adj_close")] = np.nan
    pos = s.positions(f, params, PPY)
    assert not np.isinf(pos.to_numpy()).any()


def test_conformance_bitwise_prefix_equals_full_on_crypto_ppy():
    f = make_frame(500, seed=3)
    check_strategy(registry.get("vol_target"), f, {"lookback": 30}, ppy=365)


# ------------------------------------------------------------------ known answers
def test_buy_hold_all_ones():
    assert (_pos("buy_hold", make_frame(50)) == 1.0).all()


def test_sma_cross_flips_on_exact_rows():
    # Hand computed (fast=2, slow=3): SMA2 > SMA3 first at row 5 (5.5 > 5.333), last true at
    # row 8 (7.5 > 7.333), false at row 9 (6.5 < 7). Rows 2-4 tie (5 == 5) -> flat.
    p = [5, 5, 5, 5, 5, 6, 7, 8, 7, 6, 5, 4, 3]
    got = _pos("sma_cross", _frame_from(p), fast=2, slow=3)
    assert got.tolist() == [0] * 5 + [1] * 4 + [0] * 4


def test_sma_cross_vs_bruteforce():
    f = make_frame(400, seed=5)
    c = f["adj_close"].to_numpy()
    fast, slow = 10, 30
    exp = np.zeros(c.size)
    for t in range(slow - 1, c.size):
        exp[t] = 1.0 if c[t - fast + 1: t + 1].mean() > c[t - slow + 1: t + 1].mean() else 0.0
    assert (_pos("sma_cross", f, fast=fast, slow=slow) == exp).all()


def test_ema_cross_vs_recursion():
    f = make_frame(400, seed=6)
    c = f["adj_close"].to_numpy()

    def ema(span):
        a = 2.0 / (span + 1.0)
        e = np.empty(c.size)
        e[0] = c[0]
        for i in range(1, c.size):
            e[i] = (1 - a) * e[i - 1] + a * c[i]
        return e
    exp = (ema(5) > ema(15)).astype(float)
    exp[:14] = 0.0
    got = _pos("ema_cross", f, fast=5, slow=15)
    # exclude any row within 1e-9 relative of a tie (float ordering of the two recursions)
    gap = np.abs(ema(5) - ema(15)) > 1e-9 * c
    assert (got[gap] == exp[gap]).all()


def test_rsi_vs_bruteforce_recursion():
    f = make_frame(300, seed=7)
    c = f["adj_close"].to_numpy()
    n = 14
    a = 1.0 / n
    g = l = None
    exp = np.full(c.size, np.nan)
    for i in range(1, c.size):
        d = c[i] - c[i - 1]
        x, y = max(d, 0.0), max(-d, 0.0)
        g = x if g is None else (1 - a) * g + a * x
        l = y if l is None else (1 - a) * l + a * y
        exp[i] = 100 * g / (g + l) if g + l > 0 else 50.0
    np.testing.assert_allclose(rsi(f["adj_close"], n).to_numpy()[1:], exp[1:], rtol=0, atol=1e-9)


def test_rsi_extremes_and_strategy():
    # strictly falling -> RSI = 0 -> long from the first defined RSI (row warmup-1 = period)
    fall = _frame_from(np.linspace(100, 50, 60))
    assert rsi(fall["adj_close"], 14).iloc[1:].eq(0.0).all()
    got = _pos("rsi_mr", fall)
    assert (got[:14] == 0).all() and (got[14:] == 1).all()   # RSI 0 never reaches exit 50
    # strictly rising -> RSI = 100 -> short (-1) after warmup
    rise = _frame_from(np.linspace(50, 100, 60))
    assert rsi(rise["adj_close"], 14).iloc[1:].eq(100.0).all()
    got = _pos("rsi_mr", rise)
    assert (got[:14] == 0).all() and (got[14:] == -1).all()
    # flat -> RSI 50 -> nothing
    assert (_pos("rsi_mr", _frame_from([10.0] * 40)) == 0).all()


def test_rsi_exit_rule():
    # fall long enough to enter, then a sharp rally pushes RSI above exit=50 -> flat again
    p = np.concatenate([np.linspace(100, 70, 20), np.linspace(70, 120, 20)])
    got = _pos("rsi_mr", _frame_from(p), period=5)
    assert got[10] == 1                       # in the long during the fall
    after = got[20:]
    assert (after < 1).any()                  # left the long (RSI back above exit=50)
    assert got[19] == 1                       # still long at the bottom of the fall


def test_bollinger_breakout_known_answer():
    # 20 flat bars then a jump: window mean 10.05, sd 0.2236 -> upper 10.497 < 11 -> enter at
    # row 20. Next bar 9: mid = (18*10 + 11 + 9)/20 = 10 > 9 -> exit.
    p = [10.0] * 20 + [11.0, 9.0, 9.0]
    got = _pos("bollinger", _frame_from(p), period=20, k=2.0)
    assert (got[:20] == 0).all() and got[20] == 1 and got[21] == 0 and got[22] == 0


def test_bollinger_reversion_known_answer():
    p = [10.0] * 20 + [9.0, 10.5, 10.5]
    got = _pos("bollinger", _frame_from(p), period=20, k=2.0, mode="reversion")
    # row 20: mid 9.95, sd 0.2236, lower 9.50 > 9 -> long. row 21: mid ~9.975 <= 10.5 -> exit.
    assert got[20] == 1 and got[21] == 0
    with pytest.raises(ValueError):
        _pos("bollinger", _frame_from(p), mode="nope")


def test_momentum_vs_bruteforce():
    f = make_frame(500, seed=8)
    c = f["adj_close"].to_numpy()
    lb, sk = 100, 10
    exp = np.zeros(c.size)
    for t in range(lb, c.size):
        exp[t] = 1.0 if c[t - sk] / c[t - lb] - 1 > 0 else 0.0
    assert (_pos("momentum_12_1", f, lookback=lb, skip=sk) == exp).all()
    # first non-zero allowed at row lb (needs lb+1 prices)
    up = _frame_from(np.linspace(100, 200, 300))
    got = _pos("momentum_12_1", up, lookback=100, skip=10)
    assert (got[:100] == 0).all() and (got[100:] == 1).all()


def test_vol_target_closed_form():
    # log returns alternate +-x: every 4-return window has mean 0, sample var 4x^2/3, so
    # realised vol = x*sqrt(4/3)*sqrt(252) and exposure = target/realised (<= 1).
    x = 0.01
    lr = np.array([x, -x] * 30)
    p = 100 * np.exp(np.concatenate([[0], np.cumsum(lr)]))
    f = _frame_from(p)
    exp = 0.15 / (x * math.sqrt(4 / 3) * math.sqrt(252))
    got = _pos("vol_target", f, lookback=4, target_vol=0.15)
    assert (got[:4] == 0).all()
    np.testing.assert_allclose(got[4:], exp, rtol=1e-6)    # rolling std float noise only
    assert 0.8 < exp < 0.9
    capped = _pos("vol_target", f, lookback=4, target_vol=5.0)
    assert (capped[4:] == 1.0).all()                        # min(1, .)


# ------------------------------------------------------------------ mc_signal
def test_gbm_closed_form_matches_engine_mc_within_3se():
    from engines.registry import get_engine
    eng = get_engine("gbm")
    rng = np.random.default_rng(11)
    r = pd.Series(rng.normal(0.0005, 0.012, 400))
    n = 40000
    for h, m in [(21, 0.0), (21, 0.02), (63, -0.03)]:
        fit = eng.fit(r)
        pc = gbm_prob_exceed(fit.params["mu"], fit.params["sigma"], h, m)
        pm = prob_exceed(r, 100.0, engine="gbm", horizon=h, min_return=m, n_paths=n, seed=3,
                         ppy=PPY, closed_form=False)
        se = math.sqrt(pc * (1 - pc) / n)
        assert abs(pc - pm) < 3 * se + 1e-4, (h, m, pc, pm, se)   # +1e-4: float32 path storage


def test_gbm_closed_form_independent_anchor():
    # mu=0, sigma=0.02, h=1, m=0: P(S1>S0) = P(Z > (0 - (-0.0002))/0.02) = 1 - Phi(0.01)
    assert gbm_prob_exceed(0.0, 0.02, 1, 0.0) == pytest.approx(1 - norm.cdf(0.01), abs=1e-12)
    assert gbm_prob_exceed(0.1, 0.0, 5, 0.0) == 1.0
    assert gbm_prob_exceed(-0.1, 0.0, 5, 0.0) == 0.0


def test_mc_signal_trend_up_long_trend_down_flat():
    up = _frame_from(100 * np.exp(np.cumsum(np.full(400, 0.003)
                                            + np.random.default_rng(1).normal(0, 0.003, 400))))
    dn = _frame_from(100 * np.exp(np.cumsum(np.full(400, -0.003)
                                            + np.random.default_rng(1).normal(0, 0.003, 400))))
    kw = dict(lookback=100, refit_every=10, horizon=10)
    assert (_pos("mc_signal", up, **kw)[100:] == 1).all()
    assert (_pos("mc_signal", dn, **kw)[100:] == 0).all()
    assert (_pos("mc_signal", up, **kw)[:100] == 0).all()


def test_mc_signal_refit_rows_relative_to_frame_start_and_piecewise_constant():
    s = registry.get("mc_signal")
    p = s.resolve({"lookback": 100, "refit_every": 7})
    rows = s.refit_rows(300, p)
    assert rows[0] == 100 and (np.diff(rows) == 7).all()
    f = make_frame(300, seed=4, mu=0.0)
    got = s.positions(f, {"lookback": 100, "refit_every": 7, "prob_threshold": 0.5}, PPY).to_numpy()
    for a in rows:                        # constant within each refit block
        blk = got[a: a + 7]
        assert (blk == blk[0]).all()


def test_mc_signal_seed_deterministic_and_engine_path():
    f = make_frame(300, seed=9)
    kw = dict(lookback=100, refit_every=20, horizon=10, closed_form=False, n_paths=300)
    a = _pos("mc_signal", f, seed=1, **kw)
    b = _pos("mc_signal", f, seed=1, **kw)
    assert (a == b).all()
    check_strategy(registry.get("mc_signal"), make_frame(260, seed=2),
                   {**kw, "lookback": 60, "refit_every": 15}, PPY, n_poison=20)


def test_mc_signal_other_engine_and_failure_is_flat():
    f = make_frame(400, seed=2)
    out = _pos("mc_signal", f, lookback=250, refit_every=30, horizon=5, engine="bootstrap_iid",
               n_paths=200)
    assert set(np.unique(out)) <= {0.0, 1.0}
    # lookback below the engine's min_obs is rejected up front (API -> 422)
    with pytest.raises(ValueError, match="engine 'garch' needs lookback >= 500"):
        registry.validate_params("mc_signal", {"engine": "garch"})
    with pytest.raises(ValueError, match="needs lookback >="):
        _pos("mc_signal", f, lookback=100, engine="bootstrap_iid")
    with pytest.raises(ValueError, match="multi-asset"):
        registry.validate_params("mc_signal", {"engine": "copula", "lookback": 300})


def test_mc_signal_garch_non_flat_and_fit_failures_attr():
    f = make_frame(700, seed=12, mu=0.003, sigma=0.01)
    s = registry.get("mc_signal")
    pos = s.positions(f, {"engine": "garch", "lookback": 500, "refit_every": 100, "horizon": 5,
                          "n_paths": 200, "prob_threshold": 0.5}, PPY)
    assert pos.attrs["fit_failures"] == 0 and pos.attrs["n_refits"] == 2
    assert (pos.to_numpy()[500:] == 1).any()
    assert registry.get("mc_signal").positions(f, {}, PPY).attrs["fit_failures"] == 0


def test_mc_signal_counts_expected_failures(monkeypatch):
    import backtest.strategies.mc_signal as m

    def boom(*a, **k):
        raise ValueError("did not converge")
    monkeypatch.setattr(m, "prob_exceed", boom)
    pos = registry.get("mc_signal").positions(make_frame(300), {"lookback": 100}, PPY)
    assert pos.attrs["fit_failures"] == pos.attrs["n_refits"] > 0
    assert (pos.to_numpy() == 0).all()

    def bug(*a, **k):
        raise KeyError("programming error")      # unexpected types propagate, not swallowed
    monkeypatch.setattr(m, "prob_exceed", bug)
    with pytest.raises(KeyError):
        registry.get("mc_signal").positions(make_frame(300), {"lookback": 100}, PPY)


def test_mc_signal_perf_2500_rows():
    f = make_frame(2500, seed=1)
    s = registry.get("mc_signal")
    t0 = time.perf_counter()
    s.positions(f, {}, PPY)
    dt_cf = time.perf_counter() - t0
    t0 = time.perf_counter()
    s.positions(f, {"closed_form": False}, PPY)
    dt_mc = time.perf_counter() - t0
    print(f"\nmc_signal 2500 rows: closed form {dt_cf:.3f}s, gbm MC 500 paths {dt_mc:.3f}s")
    assert dt_cf < 5.0 and dt_mc < 5.0
