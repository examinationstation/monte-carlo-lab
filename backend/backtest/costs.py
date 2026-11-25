"""Transaction and holding costs, as a fraction of equity charged on the bar where they occur.

Formula (see core.types.CostModel):
  trade   = (commission + slippage + spread/2) bps * |d| + impact_coef bps * |d| * sqrt(|d| * N / ADV)
  holding = borrow_bps_annual / ppy per bar on short exposure max(-held, 0)
            + funding_bps_daily per bar on |held| (crypto only; ignored for equity)
where d = held[t] - held[t-1] (the trade happens at the open of bar t, first bar d = held[0]),
N = costs.notional (account size in currency, default 100,000; ADV is in currency) and
ADV = mean of (volume * adj_close) over the PREVIOUS 20 rows (strictly causal, needs all 20 rows;
impact is 0 where ADV is missing, non-positive, or volume is absent).
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from core.types import CostModel

ADV_WINDOW = 20


def adv_array(frame: pd.DataFrame) -> np.ndarray:
    """Causal average dollar volume: row t uses rows t-20 .. t-1. NaN when unavailable."""
    if "volume" not in frame.columns or "adj_close" not in frame.columns:
        return np.full(len(frame), np.nan)
    dv = frame["volume"].astype(float) * frame["adj_close"].astype(float)
    return dv.rolling(ADV_WINDOW, min_periods=ADV_WINDOW).mean().shift(1).to_numpy()


def trade_cost_array(abs_d: np.ndarray, adv: np.ndarray, costs: CostModel) -> np.ndarray:
    abs_d = np.asarray(abs_d, dtype=float)
    base = (costs.commission_bps + costs.slippage_bps + costs.spread_bps / 2.0) / 1e4 * abs_d
    if costs.impact_coef == 0.0:
        return base
    adv = np.asarray(adv, dtype=float)
    ok = np.isfinite(adv) & (adv > 0)
    safe = np.where(ok, adv, 1.0)
    impact = costs.impact_coef / 1e4 * abs_d * np.sqrt(abs_d * costs.notional / safe)
    return base + np.where(ok, impact, 0.0)


def holding_cost_array(held: np.ndarray, costs: CostModel, ppy: int, asset_class: str) -> np.ndarray:
    held = np.asarray(held, dtype=float)
    out = costs.borrow_bps_annual / 1e4 / ppy * np.maximum(-held, 0.0)
    if asset_class == "crypto":
        out = out + costs.funding_bps_daily / 1e4 * np.abs(held)
    return out


def bar_costs(frame: pd.DataFrame, held: pd.Series, costs: CostModel, ppy: int,
              asset_class: str) -> pd.Series:
    """Total per-bar cost (>= 0) as a fraction of equity."""
    h = held.reindex(frame.index).astype(float).fillna(0.0).to_numpy()
    d = np.abs(np.diff(h, prepend=0.0))
    tot = trade_cost_array(d, adv_array(frame), costs) \
        + holding_cost_array(h, costs, ppy, asset_class)
    return pd.Series(tot, index=frame.index)

