"""Strategy conformance harness (contract rev 5). Usage in a test file:

    from strategy_conformance import check_strategy, make_frame
    check_strategy(my_strategy, make_frame(600), params={...})

Checks: output index == frame index; values finite and in [-1, 1]; unknown param -> ValueError;
deterministic; zero before warmup; and the POISON test (causality): for >= 20 rows t spread over
the frame, replacing every row > t by garbage (prices x1000, NaN volume) leaves
positions[: t+1] identical BIT FOR BIT.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

PRICE_COLS = ["open", "high", "low", "close", "adj_close"]


def make_frame(n: int = 600, seed: int = 0, mu: float = 0.0004, sigma: float = 0.012,
               start: str = "2015-01-01") -> pd.DataFrame:
    """Synthetic GBM frame: open = previous adj_close times noise."""
    rng = np.random.default_rng(seed)
    r = rng.normal(mu - 0.5 * sigma ** 2, sigma, n)
    adj = 100.0 * np.exp(np.cumsum(r))
    prev = np.concatenate([[100.0], adj[:-1]])
    opn = prev * np.exp(rng.normal(0, 0.002, n))
    hi = np.maximum(opn, adj) * 1.003
    lo = np.minimum(opn, adj) * 0.997
    idx = pd.date_range(start, periods=n, freq="B", tz="UTC")
    return pd.DataFrame({"open": opn, "high": hi, "low": lo, "close": adj, "adj_close": adj,
                         "volume": rng.integers(1_000_000, 5_000_000, n).astype(float)}, index=idx)


def poison_after(frame: pd.DataFrame, t: int) -> pd.DataFrame:
    """Copy of `frame` with every row > t replaced by garbage."""
    bad = frame.copy()
    for c in PRICE_COLS:
        bad.iloc[t + 1:, bad.columns.get_loc(c)] = frame[c].iloc[t + 1:].to_numpy() * 1000.0
    bad.iloc[t + 1:, bad.columns.get_loc("volume")] = np.nan
    return bad


def check_strategy(strategy, frame: pd.DataFrame, params: dict | None = None, ppy: int = 252,
                   n_poison: int = 20) -> pd.Series:
    params = dict(params or {})
    pos = strategy.positions(frame, params, ppy)

    assert isinstance(pos, pd.Series), "positions must return a Series"
    assert pos.index.equals(frame.index), "output index must equal frame index"
    vals = pos.to_numpy(dtype=float)
    ok = np.isfinite(vals)           # NaN is allowed (treated as flat); inf is not
    assert not np.isinf(vals).any(), "inf in positions"
    assert (np.abs(vals[ok]) <= 1.0 + 1e-12).all(), "positions outside [-1, 1]"
    if not strategy.uses_short:
        assert (vals[ok] >= 0).all(), "negative target from a strategy with uses_short=False"

    # unknown parameter -> ValueError
    try:
        strategy.positions(frame, {**params, "__nope__": 1}, ppy)
    except ValueError:
        pass
    else:
        raise AssertionError("unknown param must raise ValueError")

    # deterministic
    pd.testing.assert_series_equal(pos, strategy.positions(frame, params, ppy), check_exact=True)

    # zero (or NaN = flat) before warmup: first non-zero row index >= warmup - 1
    full = {**strategy.defaults, **params}
    w = int(strategy.warmup(full))
    assert w >= 1
    head = np.nan_to_num(vals[: max(w - 1, 0)])
    assert (head == 0).all(), f"non-zero target before warmup ({w} rows)"

    # poison: causality, bit for bit
    n = len(frame)
    ts = np.unique(np.linspace(0, n - 2, max(n_poison, 20)).astype(int))
    assert ts.size >= 20 or n < 22, "frame too short for 20 poison rows"
    ref = vals
    for t in ts:
        got = strategy.positions(poison_after(frame, int(t)), params, ppy).to_numpy(dtype=float)
        a, b = got[: t + 1], ref[: t + 1]
        same = (a == b) | (np.isnan(a) & np.isnan(b))
        assert same.all(), (f"lookahead: positions up to row {t} changed when later rows were "
                            f"poisoned (first diff at row {int(np.argmin(same))})")
    return pos
