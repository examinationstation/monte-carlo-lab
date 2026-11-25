"""Causal technical features for the ML models (no TA library; pandas rolling/ewm only).

CAUSALITY RULE: every feature at row t uses data up to and including row t only
(diff / rolling / ewm with no centring and no shift(-k)). Altering any row > t cannot change the
features at rows <= t (tested). Early rows are NaN while a window warms up.

Features (names from `feature_names(ppy)`, in this order), p = adj_close, r_t = ln p_t - ln p_{t-1}:
  ret_1d, ret_2d, ret_5d, ret_10d, ret_21d   ln p_t - ln p_{t-k}  (= sum of the last k returns)
  rv_5, rv_21, rv_63     rolling sample std (ddof=1) of r over k rows, annualised x sqrt(ppy)
  rsi_14                 Wilder RSI / 100  (see `rsi`)
  macd_hist              (MACD - signal) / p_t  (see `macd_hist`)
  atr_14                 Wilder ATR(14) / p_t  (see `atr`)
  vol_z_21               z-score of ln(1+volume) over 21 rows; 0 where volume is constant/all zero
  dow_0..dow_4           equity (ppy != 365): day-of-week one-hot of row t's own date (Mon..Fri)
  weekend                crypto (ppy == 365): 1 if row t's date is Sat/Sun
  vol_regime             rv_21 / rv_252, rv_252 = 252-row std with min 126 rows

Training data: `make_supervised(frame, ppy, horizon)` -> (X, Y).
PURGE RULE (the one rule that prevents leakage when fitting on a rolling origin):
  a training row t is allowed ONLY IF t + h <= origin (row index of the last row the model may
  see), so no training TARGET extends past the origin. make_supervised drops rows whose y_1..y_h
  are not all known inside the frame it is given; therefore ALWAYS call it on the frame ENDING AT
  THE ORIGIN (the `frame` handed to Model.fit). Never build X, Y on a longer frame and slice by
  feature date: Y of the last h rows would then contain post-origin prices.
At prediction time use `latest_features(frame, ppy)` (the feature row at the origin).
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from ._common import target_paths

LAG_DAYS = (1, 2, 5, 10, 21)
VOL_WINDOWS = (5, 21, 63)
_EQUITY_DOW = tuple(f"dow_{i}" for i in range(5))


def is_crypto_ppy(ppy: int) -> bool:
    """ppy == 365 means a 7-day calendar (crypto); anything else is an equity calendar."""
    return int(ppy) >= 365


def feature_names(ppy: int) -> list[str]:
    cal = ["weekend"] if is_crypto_ppy(ppy) else list(_EQUITY_DOW)
    return ([f"ret_{k}d" for k in LAG_DAYS] + [f"rv_{w}" for w in VOL_WINDOWS]
            + ["rsi_14", "macd_hist", "atr_14", "vol_z_21"] + cal + ["vol_regime"])


# --------------------------------------------------------------------------- indicators
def _wilder(x: pd.Series, n: int, first: int) -> pd.Series:
    """Wilder smoothing: s[first] = mean(x[first-n+1 .. first]); s[t] = (s[t-1]*(n-1) + x[t]) / n
    for t > first; NaN before `first`. (ewm alpha=1/n, adjust=False seeded with the SMA.)"""
    v = x.to_numpy(dtype=float)
    out = np.full(len(v), np.nan)
    if len(v) > first and first >= n - 1:
        out[first] = v[first - n + 1: first + 1].mean()
        out[first + 1:] = v[first + 1:]
    return pd.Series(out, index=x.index).ewm(alpha=1.0 / n, adjust=False).mean()


def rsi(close: pd.Series, n: int = 14) -> pd.Series:
    """Wilder RSI in [0, 100].  d_t = c_t - c_{t-1}; U = max(d,0), D = max(-d,0);
    avgU, avgD = Wilder smoothing (first value = mean of the first n changes, then
    avg_t = (avg_{t-1}(n-1) + x_t)/n);  RSI = 100 - 100/(1 + avgU/avgD)
    (100 if avgD == 0 and avgU > 0; 50 if both are 0). First n rows are NaN."""
    d = close.astype(float).diff()
    up, dn = d.clip(lower=0.0), (-d).clip(lower=0.0)
    au, ad = _wilder(up, n, n), _wilder(dn, n, n)
    with np.errstate(divide="ignore", invalid="ignore"):
        out = 100.0 - 100.0 / (1.0 + au / ad)
    out = out.where(ad > 0, np.where(au > 0, 100.0, 50.0))
    return out.where(au.notna())


def macd_hist(close: pd.Series, fast: int = 12, slow: int = 26, signal: int = 9) -> pd.Series:
    """MACD histogram.  EMA_n = ewm(span=n, adjust=False) started at the first price
    (alpha = 2/(n+1));  MACD = EMA_fast - EMA_slow;  signal = EMA_signal(MACD);
    hist = MACD - signal. The first slow + signal - 2 rows are masked to NaN (warm-up)."""
    c = close.astype(float)
    macd = c.ewm(span=fast, adjust=False).mean() - c.ewm(span=slow, adjust=False).mean()
    hist = macd - macd.ewm(span=signal, adjust=False).mean()
    hist.iloc[: slow + signal - 2] = np.nan
    return hist


def atr(high: pd.Series, low: pd.Series, close: pd.Series, n: int = 14) -> pd.Series:
    """Wilder ATR.  TR_t = max(H-L, |H - C_{t-1}|, |L - C_{t-1}|) (TR_0 = H-L);
    ATR = Wilder smoothing of TR seeded with the mean of the first n TRs. First n-1 rows NaN."""
    pc = close.shift(1)
    tr = pd.concat([high - low, (high - pc).abs(), (low - pc).abs()], axis=1).max(axis=1)
    return _wilder(tr, n, n - 1)


def volume_zscore(volume: pd.Series, n: int = 21) -> pd.Series:
    """z = (v - mean_n(v)) / std_n(v) of v = ln(1 + max(volume, 0)) (NaN volume -> 0), rolling n
    rows incl. t. Where the rolling std is 0 (constant or all-zero volume) z = 0."""
    v = np.log1p(volume.astype(float).fillna(0.0).clip(lower=0.0))
    m, s = v.rolling(n, min_periods=n).mean(), v.rolling(n, min_periods=n).std()
    z = (v - m) / s
    return z.where(s > 0, 0.0).where(m.notna())


# --------------------------------------------------------------------------- feature matrix
def build_features(frame: pd.DataFrame, ppy: int) -> pd.DataFrame:
    """Feature matrix indexed like `frame` (float64, columns = feature_names(ppy)).
    Uses only rows <= t at row t. Warm-up rows contain NaN."""
    c = frame["adj_close"].astype(float)
    lc = np.log(c)
    r = lc.diff()
    sq = float(np.sqrt(ppy))
    cols: dict[str, pd.Series] = {}
    for k in LAG_DAYS:
        cols[f"ret_{k}d"] = lc.diff(k)
    for w in VOL_WINDOWS:
        cols[f"rv_{w}"] = r.rolling(w, min_periods=w).std() * sq
    cols["rsi_14"] = rsi(c, 14) / 100.0
    cols["macd_hist"] = macd_hist(c) / c
    cols["atr_14"] = atr(frame["high"].astype(float), frame["low"].astype(float), c, 14) / c
    cols["vol_z_21"] = volume_zscore(frame["volume"], 21)
    dow = pd.Series(frame.index.day_of_week, index=frame.index)
    if is_crypto_ppy(ppy):
        cols["weekend"] = (dow >= 5).astype(float)
    else:
        for i in range(5):
            cols[f"dow_{i}"] = (dow == i).astype(float)
    rv252 = r.rolling(252, min_periods=126).std() * sq
    cols["vol_regime"] = cols["rv_21"] / rv252
    out = pd.DataFrame(cols, index=frame.index)[feature_names(ppy)].astype(float)
    return out.replace([np.inf, -np.inf], np.nan)


def make_supervised(frame: pd.DataFrame, ppy: int, horizon: int) -> tuple[pd.DataFrame, pd.DataFrame]:
    """(X, Y) for TRAINING. X = features at row t; Y columns y_1..y_h = ln p_{t+k} - ln p_t.
    Rows with any NaN feature or incomplete target are dropped, so the last h rows of `frame`
    never appear. Call it on the frame ending at the origin (see PURGE RULE in the module doc):
    every returned row t then satisfies t + h <= origin."""
    X = build_features(frame, ppy)
    Y = pd.DataFrame(target_paths(frame["adj_close"].to_numpy(), horizon), index=frame.index,
                     columns=[f"y_{k}" for k in range(1, int(horizon) + 1)])
    keep = X.notna().all(axis=1) & Y.notna().all(axis=1)
    return X[keep], Y[keep]


def latest_features(frame: pd.DataFrame, ppy: int) -> pd.Series:
    """Feature row at the last row of `frame` (the origin). Raises ValueError if it has NaN."""
    row = build_features(frame, ppy).iloc[-1]
    if row.isna().any():
        raise ValueError(f"features at the origin contain NaN ({list(row.index[row.isna()])}); need more history")
    return row
