"""Shared signal-timing helpers. Both the vectorised and event-driven backtest engines
MUST use these so they agree (parity test in tests/test_backtest_parity.py).

Convention (no lookahead):
  * A strategy emits target position p[t] using data up to and including the CLOSE of bar t.
  * The trade executes at the OPEN of bar t+1.
  * The position is then held from open[t+1] to open[t+2], earning r_oo[t+1] = open[t+2]/open[t+1] - 1.
  `strategy_gross_returns` implements exactly this; never re-implement it.
"""
from __future__ import annotations

import numpy as np
import pandas as pd


def _check_index(s: pd.Series | pd.DataFrame) -> None:
    idx = s.index
    if not idx.is_monotonic_increasing:
        raise ValueError("index must be sorted ascending")
    if not idx.is_unique:
        raise ValueError("index must be unique")


def next_bar(target_position: pd.Series) -> pd.Series:
    """Position decided at close of bar t is executed at open of bar t+1.

    Returns the position EXECUTED at the open of each bar (first bar flat), clipped to [-1, 1].
    """
    _check_index(target_position)
    return target_position.astype(float).clip(-1.0, 1.0).shift(1).fillna(0.0)


def open_to_open_returns(frame: pd.DataFrame) -> pd.Series:
    """r_oo[t] = open[t+1] / open[t] - 1 (last bar NaN -> 0).

    Missing (NaN/<=0) opens are forward-filled with the last valid open, so the price move across
    the gap is not lost: the bar before the gap earns 0 and the bar after earns the whole move
    (verifier W4 D4). Count them with `nan_open_count` and surface a warning; the engines report
    this as BacktestOut.n_nan_opens. Leading missing opens (no prior value) earn 0."""
    _check_index(frame)
    o = frame["open"].astype(float).where(lambda x: x > 0).ffill()
    r = (o.shift(-1) / o - 1.0)
    r.iloc[-1:] = 0.0
    return r.replace([np.inf, -np.inf], np.nan).fillna(0.0)


def nan_open_count(frame: pd.DataFrame) -> int:
    """Bars (excluding the last) whose open-to-open return is undefined."""
    o = frame["open"].astype(float).where(lambda x: x > 0)
    r = (o.shift(-1) / o - 1.0).iloc[:-1]
    return int((~np.isfinite(r.to_numpy())).sum())


def strategy_gross_returns(frame: pd.DataFrame, target_position: pd.Series) -> pd.Series:
    """Gross per-bar simple returns of the strategy before costs.

    held[t] = position executed at open[t]; earns open[t] -> open[t+1].
    """
    held = next_bar(target_position.reindex(frame.index))
    r = open_to_open_returns(frame)
    out = held * r
    return out.replace([np.inf, -np.inf], np.nan).fillna(0.0)
