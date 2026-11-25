"""Built-in strategies (everything except mc_signal, which lives in mc_signal.py).

Every strategy returns a TARGET position per row, decided with data up to the CLOSE of that
row. Strategies never shift: the engine does next_bar. Every indicator below is causal
(rolling windows ending at t, EWMs with adjust=False, forward state machines), so that
positions(frame.iloc[:t+1])[t] == positions(frame)[t] bit for bit.

Warmup convention: `warmup(params)` = rows of history needed for the first non-zero target.
The first row that may be non-zero has index warmup - 1; every earlier row is forced to 0.
NaN targets become 0 (flat).
"""
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd


def _int_param(params: dict[str, Any], key: str, minimum: int = 1) -> int:
    v = params[key]
    if isinstance(v, bool) or int(v) != v or int(v) < minimum:
        raise ValueError(f"{key} must be an integer >= {minimum}, got {v!r}")
    return int(v)


def _float_param(params: dict[str, Any], key: str) -> float:
    v = params[key]
    if isinstance(v, bool) or not np.isfinite(float(v)):
        raise ValueError(f"{key} must be a finite number, got {v!r}")
    return float(v)


class BaseStrategy:
    """Shared plumbing: param validation, warmup masking, NaN -> flat, index alignment."""

    name: str = ""
    defaults: dict[str, Any] = {}
    space: dict[str, list[Any]] = {}
    uses_short: bool = False

    def check(self, params: dict[str, Any]) -> None:
        """Value checks on a full (defaults-filled) param dict; raise ValueError."""

    def warmup(self, params: dict[str, Any]) -> int:
        raise NotImplementedError

    def raw(self, frame: pd.DataFrame, p: dict[str, Any], ppy: int) -> np.ndarray:
        raise NotImplementedError

    def resolve(self, params: dict[str, Any] | None) -> dict[str, Any]:
        params = dict(params or {})
        unknown = sorted(set(params) - set(self.defaults))
        if unknown:
            raise ValueError(
                f"unknown {self.name} params {unknown}; allowed: {sorted(self.defaults)}"
            )
        full = {**self.defaults, **params}
        self.check(full)
        return full

    def positions(self, frame: pd.DataFrame, params: dict[str, Any], ppy: int) -> pd.Series:
        p = self.resolve(params)
        res = self.raw(frame, p, ppy)
        attrs: dict[str, Any] = {}
        if isinstance(res, tuple):          # raw may return (array, attrs)
            res, attrs = res
        out = np.asarray(res, dtype=float).copy()
        out[~np.isfinite(out)] = 0.0
        np.clip(out, -1.0, 1.0, out=out)
        k = min(max(self.warmup(p) - 1, 0), out.size)
        out[:k] = 0.0
        s = pd.Series(out, index=frame.index, name=self.name)
        s.attrs.update(attrs)
        return s


def _hold_state(enter: np.ndarray, leave: np.ndarray) -> np.ndarray:
    """Forward state machine: 1 after `enter`, 0 after `leave` (checked first when in position)."""
    out = np.zeros(enter.size)
    state = 0.0
    for i in range(enter.size):
        if state == 0.0:
            if enter[i]:
                state = 1.0
        elif leave[i]:
            state = 0.0
        out[i] = state
    return out


class BuyHold(BaseStrategy):
    name = "buy_hold"
    defaults: dict[str, Any] = {}
    space: dict[str, list[Any]] = {}

    def warmup(self, params):
        return 1

    def raw(self, frame, p, ppy):
        return np.ones(len(frame))


class SMACross(BaseStrategy):
    """Long when SMA(fast) > SMA(slow) of adj_close, else flat."""
    name = "sma_cross"
    defaults = {"fast": 50, "slow": 200}
    space = {"fast": [10, 20, 50], "slow": [100, 150, 200]}

    def check(self, p):
        if _int_param(p, "fast") >= _int_param(p, "slow"):
            raise ValueError("fast must be < slow")

    def warmup(self, params):
        return int(params["slow"])

    def raw(self, frame, p, ppy):
        c = frame["adj_close"].astype(float)
        f = c.rolling(int(p["fast"])).mean()
        s = c.rolling(int(p["slow"])).mean()
        return (f > s).to_numpy(dtype=float)


class EMACross(BaseStrategy):
    """Long when EMA(fast) > EMA(slow) (span convention, adjust=False), else flat."""
    name = "ema_cross"
    defaults = {"fast": 12, "slow": 26}
    space = {"fast": [8, 12, 20], "slow": [26, 50, 100]}

    def check(self, p):
        if _int_param(p, "fast") >= _int_param(p, "slow"):
            raise ValueError("fast must be < slow")

    def warmup(self, params):
        return int(params["slow"])

    def raw(self, frame, p, ppy):
        c = frame["adj_close"].astype(float)
        f = c.ewm(span=int(p["fast"]), adjust=False).mean()
        s = c.ewm(span=int(p["slow"]), adjust=False).mean()
        return (f > s).to_numpy(dtype=float)


def rsi(close: pd.Series, period: int) -> pd.Series:
    """RSI with Wilder smoothing as an EWM (alpha = 1/period, adjust=False, seeded by the first
    gain/loss; NOT the SMA-seeded textbook variant). 100 * G / (G + L); 50 if G + L == 0."""
    d = close.astype(float).diff()
    gain = d.clip(lower=0.0)
    loss = (-d).clip(lower=0.0)
    gain[d.isna()] = np.nan
    loss[d.isna()] = np.nan
    g = gain.ewm(alpha=1.0 / period, adjust=False).mean()
    l = loss.ewm(alpha=1.0 / period, adjust=False).mean()
    tot = g + l
    out = 100.0 * (g / tot.where(tot > 0))
    return out.where(~(tot == 0), 50.0)


class RSIMeanReversion(BaseStrategy):
    """Long when RSI < lower, held until RSI >= exit. Short (-1) when RSI > upper, held until
    RSI <= exit (the engine clips shorts to 0 unless allow_short)."""
    name = "rsi_mr"
    defaults = {"period": 14, "lower": 30.0, "upper": 70.0, "exit": 50.0}
    space = {"period": [7, 14, 21], "lower": [20.0, 30.0], "upper": [70.0, 80.0]}
    uses_short = True

    def check(self, p):
        _int_param(p, "period", 2)
        lo, up, ex = (_float_param(p, k) for k in ("lower", "upper", "exit"))
        if not (0 <= lo < ex < up <= 100):
            raise ValueError("need 0 <= lower < exit < upper <= 100")

    def warmup(self, params):
        return int(params["period"]) + 1

    def raw(self, frame, p, ppy):
        r = rsi(frame["adj_close"], int(p["period"])).to_numpy()
        lo, up, ex = float(p["lower"]), float(p["upper"]), float(p["exit"])
        out = np.zeros(r.size)
        state = 0.0
        for i in range(r.size):
            x = r[i]
            if x == x:                       # not NaN
                if state == 0.0:
                    if x < lo:
                        state = 1.0
                    elif x > up:
                        state = -1.0
                elif state > 0 and x >= ex:
                    state = 0.0
                elif state < 0 and x <= ex:
                    state = 0.0
            out[i] = state
        return out


class Bollinger(BaseStrategy):
    """mode 'breakout': long when close > mid + k*sd, exit when close < mid.
    mode 'reversion': long when close < mid - k*sd, exit when close >= mid.
    mid/sd are the rolling mean and sample std (ddof=1) of adj_close over `period` rows."""
    name = "bollinger"
    defaults = {"period": 20, "k": 2.0, "mode": "breakout"}
    space = {"period": [10, 20, 50], "k": [1.5, 2.0, 2.5]}

    def check(self, p):
        _int_param(p, "period", 2)
        if _float_param(p, "k") <= 0:
            raise ValueError("k must be > 0")
        if p["mode"] not in ("breakout", "reversion"):
            raise ValueError("mode must be 'breakout' or 'reversion'")

    def warmup(self, params):
        return int(params["period"])

    def raw(self, frame, p, ppy):
        c = frame["adj_close"].astype(float)
        w = c.rolling(int(p["period"]))
        mid, sd = w.mean(), w.std()
        k = float(p["k"])
        x = c.to_numpy()
        m = mid.to_numpy()
        if p["mode"] == "breakout":
            return _hold_state(x > m + k * sd.to_numpy(), x < m)
        return _hold_state(x < m - k * sd.to_numpy(), x >= m)


class Momentum121(BaseStrategy):
    """Long when the trailing return adj[t-skip]/adj[t-lookback] - 1 is > 0 (12-1 momentum at
    the defaults: 12 months back, skipping the latest month)."""
    name = "momentum_12_1"
    defaults = {"lookback": 252, "skip": 21}
    space = {"lookback": [126, 189, 252], "skip": [0, 5, 21]}

    def check(self, p):
        lb, sk = _int_param(p, "lookback"), _int_param(p, "skip", 0)
        if sk >= lb:
            raise ValueError("skip must be < lookback")

    def warmup(self, params):
        return int(params["lookback"]) + 1

    def raw(self, frame, p, ppy):
        c = frame["adj_close"].astype(float)
        mom = c.shift(int(p["skip"])) / c.shift(int(p["lookback"])) - 1.0
        return (mom > 0).to_numpy(dtype=float)


class VolTarget(BaseStrategy):
    """Always long with exposure min(1, target_vol / realised_vol); realised vol is the sample
    std of the last `lookback` log returns times sqrt(ppy)."""
    name = "vol_target"
    defaults = {"lookback": 63, "target_vol": 0.15}
    space = {"lookback": [21, 63, 126], "target_vol": [0.10, 0.15, 0.20]}

    def check(self, p):
        _int_param(p, "lookback", 2)
        if _float_param(p, "target_vol") <= 0:
            raise ValueError("target_vol must be > 0")

    def warmup(self, params):
        return int(params["lookback"]) + 1

    def raw(self, frame, p, ppy):
        r = np.log(frame["adj_close"].astype(float)).diff()
        vol = r.rolling(int(p["lookback"])).std() * np.sqrt(ppy)
        pos = float(p["target_vol"]) / vol.where(vol > 0)
        pos = pos.where(~(vol == 0), 1.0)         # zero realised vol -> full exposure
        return pos.clip(upper=1.0).to_numpy(dtype=float)


BUILTINS = [BuyHold(), SMACross(), EMACross(), RSIMeanReversion(), Bollinger(),
            Momentum121(), VolTarget()]
