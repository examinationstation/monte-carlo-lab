"""Vectorised backtest engine.

Timing (core.align): target p[t] is decided at the close of row t, executed at the open of row t+1
(held = next_bar(p)) and earns r_oo = open[t+2]/open[t+1]-1 on the row where it is held.
Costs (backtest.costs) are charged on the bar where `held` changes and on held exposure per bar.
net = gross - cost; equity = cumprod(1 + net).
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from core.align import nan_open_count, next_bar, strategy_gross_returns
from core.types import BacktestOut, CostModel
from backtest import costs as _costs
from backtest.sizing import apply_sizing

TRADE_COLUMNS = ["time", "side", "qty", "price", "cost"]


def clip_target(target: pd.Series, allow_short: bool) -> pd.Series:
    t = target.astype(float).fillna(0.0)
    return t.clip(-1.0 if allow_short else 0.0, 1.0)


def make_trades(index: pd.Index, held: np.ndarray, open_: np.ndarray, trade_cost: np.ndarray) -> pd.DataFrame:
    d = np.diff(held, prepend=0.0)
    idx = np.flatnonzero(d != 0.0)
    return pd.DataFrame({
        "time": index[idx],
        "side": np.where(d[idx] > 0, "buy", "sell"),
        "qty": np.abs(d[idx]),
        "price": open_[idx],
        "cost": trade_cost[idx],
    }, columns=TRADE_COLUMNS)


def run_vectorised(frame: pd.DataFrame, target: pd.Series, costs: CostModel, ppy: int,
                   asset_class: str, allow_short: bool = False) -> BacktestOut:
    tgt = clip_target(target.reindex(frame.index), allow_short)
    held = next_bar(tgt)
    gross = strategy_gross_returns(frame, tgt)
    h = held.to_numpy()
    adv = _costs.adv_array(frame)
    d = np.abs(np.diff(h, prepend=0.0))
    trade_c = _costs.trade_cost_array(d, adv, costs)
    cost = trade_c + _costs.holding_cost_array(h, costs, ppy, asset_class)
    cost_s = pd.Series(cost, index=frame.index)
    net = gross - cost_s
    equity = (1.0 + net).cumprod()
    n_nan = nan_open_count(frame)
    warnings = []
    if n_nan:
        warnings.append(f"{n_nan} bars had an undefined open-to-open return and were treated as flat")
    trades = make_trades(frame.index, h, frame["open"].to_numpy(dtype=float), trade_c)
    return BacktestOut(
        equity=equity, returns=net, gross_returns=gross, costs=cost_s, positions=held, target=tgt,
        trades=trades, n_nan_opens=n_nan,
        meta={"engine": "vectorised", "notional": costs.notional, "warnings": warnings},
    )


def fit_failure_warning(strategy, out: pd.Series) -> str | None:
    """Warning text when a strategy's output carries attrs['fit_failures'] > 0 (e.g. mc_signal)."""
    attrs = getattr(out, "attrs", None) or {}
    nf = int(attrs.get("fit_failures", 0) or 0)
    if nf <= 0:
        return None
    nr = int(attrs.get("n_refits", 0) or 0)
    name = getattr(strategy, "name", "strategy")
    return f"{name}: {nf} of {nr} refits failed and were held flat"


def sized_target(frame: pd.DataFrame, strategy, params: dict, ppy: int, allow_short: bool,
                 sizing: str, sizing_params: dict | None) -> tuple[pd.Series, str | None]:
    from backtest.strategies import registry     # local: registry imports modules that import this one
    err = registry.causality_error(strategy, frame, params, ppy)
    if err:
        raise ValueError(err)
    out = strategy.positions(frame, params, ppy)
    warn = fit_failure_warning(strategy, out)
    raw = clip_target(out.reindex(frame.index), allow_short)
    return clip_target(apply_sizing(frame, raw, sizing, sizing_params, ppy), allow_short), warn


def run_strategy(frame: pd.DataFrame, strategy, params: dict, costs: CostModel, ppy: int,
                 asset_class: str, allow_short: bool = False, sizing: str = "fixed",
                 sizing_params: dict | None = None) -> BacktestOut:
    """strategy.positions -> sizing.apply_sizing -> run_vectorised."""
    tgt, warn = sized_target(frame, strategy, params, ppy, allow_short, sizing, sizing_params)
    out = run_vectorised(frame, tgt, costs, ppy, asset_class, allow_short)
    if warn:
        out.meta["warnings"].append(warn)
    out.meta.update({"strategy": getattr(strategy, "name", None), "sizing": sizing})
    return out

