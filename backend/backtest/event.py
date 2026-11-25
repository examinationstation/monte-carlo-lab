"""Event-driven (bar loop) backtest engine, used as an independent check on the vectorised engine.

At each row t it calls strategy.positions(frame.iloc[:t+1], ...) and sizes on that same prefix, so
it can only ever see data up to the close of row t. It then tracks position and equity bar by bar
and charges costs through the same cost helpers (on 1-element arrays). It must equal
engine.run_strategy to 1e-12 (tests/test_backtest_parity.py).

`stride` (default 1 = the literal loop): evaluate the strategy only every `stride` rows and read
the last `stride` values of the returned series. Because strategies are causal
(positions(prefix)[t] == positions(full)[t] bit for bit) this gives identical numbers; it only
trades literalness for speed.
"""
from __future__ import annotations

from typing import Callable

import numpy as np
import pandas as pd

from backtest import Cancelled  # noqa: F401  (re-export convenience)
from backtest import costs as _costs
from backtest.engine import TRADE_COLUMNS, clip_target, fit_failure_warning
from backtest.sizing import apply_sizing
from core.align import nan_open_count
from core.types import BacktestOut, CostModel, ProgressFn


def run_event(frame: pd.DataFrame, strategy, params: dict, costs: CostModel, ppy: int,
              asset_class: str, allow_short: bool = False, sizing: str = "fixed",
              sizing_params: dict | None = None, stride: int = 1,
              cancel: Callable[[], bool] | None = None,
              progress: ProgressFn | None = None) -> BacktestOut:
    n = len(frame)
    stride = max(int(stride), 1)
    opens = frame["open"].to_numpy(dtype=float)
    dv = None  # ADV is computed from the previous 20 rows at each bar
    if "volume" in frame.columns:
        dv = (frame["volume"].astype(float) * frame["adj_close"].astype(float)).to_numpy()

    raw = np.zeros(n)           # clipped raw targets decided so far
    tgt = np.zeros(n)           # sized, clipped targets
    held = np.zeros(n)
    gross = np.zeros(n)
    cost = np.zeros(n)
    trade_c = np.zeros(n)
    equity = np.zeros(n)
    last_valid = np.nan
    last_warn: list = [None]
    eq = 1.0
    prev_held = 0.0
    prev_tgt = 0.0

    def decide(t: int, k: int) -> None:
        """Evaluate on frame.iloc[:t+1]; fill targets for rows t-k+1 .. t."""
        prefix = frame.iloc[:t + 1]
        out = strategy.positions(prefix, params, ppy)
        last_warn[0] = fit_failure_warning(strategy, out)   # the final call sees the full frame
        r = out.reindex(prefix.index)
        lo = t - k + 1
        raw[lo:t + 1] = clip_target(r, allow_short).to_numpy()[lo:]
        rs = pd.Series(raw[:t + 1], index=prefix.index)
        tgt[lo:t + 1] = clip_target(apply_sizing(prefix, rs, sizing, sizing_params, ppy),
                                    allow_short).to_numpy()[lo:]

    decided = 0   # rows [0, decided) have targets
    last_pct = -1
    for t in range(n):
        # cancel is polled every bar (cheap) so a slow strategy call is the longest wait
        if cancel is not None and cancel():
            raise Cancelled()
        if progress is not None:
            pct = int(100 * t / max(n, 1)) // 2 * 2    # <= ~50 calls per run
            if pct != last_pct:
                last_pct = pct
                progress(float(pct), "event backtest")
        if t >= decided:
            k = min(stride, n - t)
            # strides decide ahead: rows t .. t+k-1 are filled from a prefix ending at t+k-1,
            # which is only legal because the strategy is causal. stride == 1 is literal.
            decide(t + k - 1, k)
            decided = t + k
        held_t = prev_tgt                       # decided at the close of t-1, executed at open t
        # missing (NaN/<=0) opens are forward-filled with the last valid open (core.align semantics)
        if opens[t] > 0:
            last_valid = opens[t]
        o0 = last_valid
        if t + 1 < n:
            o1 = opens[t + 1] if opens[t + 1] > 0 else last_valid
        else:
            o1 = np.nan
        r_oo = o1 / o0 - 1.0 if (o0 > 0 and o1 > 0) else 0.0
        if not np.isfinite(r_oo):
            r_oo = 0.0
        g = held_t * r_oo
        g = g if np.isfinite(g) else 0.0
        d = abs(held_t - prev_held)
        adv = np.nan
        if dv is not None and t >= _costs.ADV_WINDOW:
            w = dv[t - _costs.ADV_WINDOW:t]
            adv = float(np.mean(w)) if np.all(np.isfinite(w)) else np.nan
        tc = float(_costs.trade_cost_array(np.array([d]), np.array([adv]), costs)[0])
        hc = float(_costs.holding_cost_array(np.array([held_t]), costs, ppy, asset_class)[0])
        net = g - (tc + hc)
        eq *= (1.0 + net)
        held[t], gross[t], trade_c[t], cost[t], equity[t] = held_t, g, tc, tc + hc, eq
        prev_held = held_t
        prev_tgt = tgt[t]

    idx = frame.index
    d_all = np.diff(held, prepend=0.0)
    ti = np.flatnonzero(d_all != 0.0)
    trades = pd.DataFrame({
        "time": idx[ti], "side": np.where(d_all[ti] > 0, "buy", "sell"),
        "qty": np.abs(d_all[ti]), "price": opens[ti], "cost": trade_c[ti],
    }, columns=TRADE_COLUMNS)
    n_nan = nan_open_count(frame)
    warnings = []
    if n_nan:
        warnings.append(f"{n_nan} bars had an undefined open-to-open return and were treated as flat")
    if last_warn[0]:
        warnings.append(last_warn[0])
    cost_s = pd.Series(cost, index=idx)
    gross_s = pd.Series(gross, index=idx)
    return BacktestOut(
        equity=pd.Series(equity, index=idx), returns=gross_s - cost_s, gross_returns=gross_s,
        costs=cost_s, positions=pd.Series(held, index=idx), target=pd.Series(tgt, index=idx),
        trades=trades, n_nan_opens=n_nan,
        meta={"engine": "event", "stride": stride, "notional": costs.notional,
              "warnings": warnings, "strategy": getattr(strategy, "name", None), "sizing": sizing},
    )

