"""Backtest performance metrics and overfitting statistics (pure numpy/scipy/pandas).

Units
-----
* Returns are per-bar SIMPLE returns. Equity = cumprod(1 + net).
* `sharpe`, `volatility`, `cagr`, `alpha` and `turnover` are ANNUALISED with the explicit `ppy`
  argument (252 equity, 365 crypto). Nothing here reads index attrs.
* PSR / DSR / MinTRL / expected_max_sharpe work in PER-BAR Sharpe units, with n = number of bars
  and NON-excess kurtosis (normal = 3), as in Bailey & Lopez de Prado (2012, 2014).
* Drawdowns are positive fractions (0.2 = a 20% drawdown).
* Undefined values are None, never NaN/inf, in every dict and scalar returned. The two
  Series helpers (`rolling_sharpe`, `drawdown`) follow pandas conventions (warm-up NaN in
  `rolling_sharpe`).
"""
from __future__ import annotations

import itertools
import math
import warnings
from typing import Any, Optional

import numpy as np
import pandas as pd
from scipy.stats import norm

__all__ = [
    "perf_metrics",
    "sharpe",
    "psr",
    "expected_max_sharpe",
    "dsr",
    "min_track_record_length",
    "pbo_cscv",
    "drawdown",
    "rolling_sharpe",
    "monthly_returns",
]

EULER_GAMMA = 0.5772156649015329


# --------------------------------------------------------------------------------------
# helpers
# --------------------------------------------------------------------------------------
def _f(x: Any) -> Optional[float]:
    """float, or None when x is None / NaN / inf."""
    if x is None:
        return None
    x = float(x)
    return x if math.isfinite(x) else None


def _arr(x: Any, name: str) -> np.ndarray:
    a = np.asarray(x, dtype=float).reshape(-1)
    if not np.all(np.isfinite(a)):
        raise ValueError(f"{name} contains NaN/inf")
    return a


def _moments(r: np.ndarray) -> tuple[Optional[float], Optional[float]]:
    """(skew, non-excess kurtosis), population (biased) moments. None if undefined."""
    if r.size < 4:
        return None, None
    d = r - r.mean()
    m2 = float(np.mean(d * d))
    if m2 <= 1e-300:
        return None, None
    m3 = float(np.mean(d ** 3))
    m4 = float(np.mean(d ** 4))
    return _f(m3 / m2 ** 1.5), _f(m4 / (m2 * m2))


def _sr_bar(r: np.ndarray, rf_bar: float = 0.0) -> Optional[float]:
    """Per-bar Sharpe (ddof=1), excess of the per-bar risk-free rate."""
    if r.size < 2:
        return None
    sd = float(np.std(r, ddof=1))
    if sd <= 1e-300:
        return None
    return _f((float(np.mean(r)) - rf_bar) / sd)


# --------------------------------------------------------------------------------------
# Sharpe family
# --------------------------------------------------------------------------------------
def sharpe(r, ppy: int, rf_annual: float = 0.0) -> Optional[float]:
    """Annualised Sharpe: mean(r - rf/ppy) / std(r, ddof=1) * sqrt(ppy). None if undefined."""
    a = _arr(r, "r")
    s = _sr_bar(a, rf_annual / ppy)
    return None if s is None else _f(s * math.sqrt(ppy))


def _psr_core(sr_bar, n, skew, kurt, sr_star_bar):
    sr_bar = np.asarray(sr_bar, dtype=float)
    n = np.asarray(n, dtype=float)
    skew = np.asarray(skew, dtype=float)
    kurt = np.asarray(kurt, dtype=float)
    var_term = 1.0 - skew * sr_bar + (kurt - 1.0) / 4.0 * sr_bar ** 2
    with np.errstate(invalid="ignore", divide="ignore"):
        z = (sr_bar - sr_star_bar) * np.sqrt(np.maximum(n - 1.0, 0.0)) / np.sqrt(var_term)
    z = np.where(var_term > 0, z, np.nan)
    return norm.cdf(z)


def psr(sr_bar, n, skew, kurt, sr_star_bar: float = 0.0):
    """Probabilistic Sharpe Ratio (Bailey & Lopez de Prado 2012):
        Phi( (SR - SR*) sqrt(n-1) / sqrt(1 - skew*SR + (kurt-1)/4 * SR^2) )
    SR, SR* PER-BAR; n = number of bars; kurt NON-excess. Scalars return float (None if the
    variance term is non-positive); numpy arrays are vectorised (NaN where undefined)."""
    out = _psr_core(sr_bar, n, skew, kurt, sr_star_bar)
    if out.ndim == 0:
        return _f(out)
    return out


def expected_max_sharpe(n_trials: int, var_sr_bar: Optional[float]) -> float:
    """E[max of N Sharpe estimates] under H0 (Bailey & Lopez de Prado 2014), PER-BAR units:
        sqrt(V) * ((1-g) Phi^-1(1-1/N) + g Phi^-1(1-1/(N e))),  g = Euler-Mascheroni.
    0.0 when N <= 1 or the variance is unknown / non-positive."""
    if n_trials is None or n_trials <= 1 or var_sr_bar is None:
        return 0.0
    v = float(var_sr_bar)
    if not math.isfinite(v) or v <= 0:
        return 0.0
    n = float(n_trials)
    return float(math.sqrt(v) * ((1.0 - EULER_GAMMA) * norm.ppf(1.0 - 1.0 / n)
                                 + EULER_GAMMA * norm.ppf(1.0 - 1.0 / (n * math.e))))


def dsr(sr_bar, n, skew, kurt, n_trials: int, var_sr_bar: Optional[float]):
    """Deflated Sharpe Ratio = PSR evaluated at SR* = expected_max_sharpe(n_trials, var_sr_bar).
    Equals PSR at SR* = 0 when n_trials == 1 or the variance is unknown."""
    sr_star = expected_max_sharpe(n_trials, var_sr_bar)
    return psr(sr_bar, n, skew, kurt, sr_star)


def min_track_record_length(sr_bar: float, skew: float, kurt: float,
                            sr_star_bar: float = 0.0, alpha: float = 0.05) -> Optional[float]:
    """Bars needed for PSR(SR*) >= 1 - alpha:
        1 + (1 - skew*SR + (kurt-1)/4 SR^2) * (z_{1-alpha} / (SR - SR*))^2
    PSR evaluated at n = this value equals 1 - alpha exactly. None when SR <= SR* (never)."""
    sr_bar, skew, kurt = float(sr_bar), float(skew), float(kurt)
    gap = sr_bar - sr_star_bar
    var_term = 1.0 - skew * sr_bar + (kurt - 1.0) / 4.0 * sr_bar ** 2
    if not (math.isfinite(gap) and math.isfinite(var_term)) or gap <= 0 or var_term <= 0:
        return None
    z = float(norm.ppf(1.0 - alpha))
    return _f(1.0 + var_term * (z / gap) ** 2)


# --------------------------------------------------------------------------------------
# PBO by CSCV (Bailey, Borwein, Lopez de Prado, Zhu 2015)
# --------------------------------------------------------------------------------------
def pbo_cscv(M: np.ndarray, n_splits: int = 16, metric: str = "sharpe") -> tuple[float, np.ndarray]:
    """Probability of Backtest Overfitting by Combinatorially Symmetric Cross-Validation.

    M: (T, N) per-bar returns, one column per trial. The first (T // n_splits) * n_splits rows are
    cut into `n_splits` equal blocks (a short remainder at the END is dropped). For each of the
    C(S, S/2) ways of choosing S/2 blocks as in-sample (itertools.combinations order), the
    IS-best trial's OOS rank (average rank for ties, 1 = worst) gives omega = rank/(N+1) and
    logit = ln(omega/(1-omega)). PBO = fraction of logits <= 0. Returns (pbo, logits).

    metric: "sharpe" (mean/std, ddof=1; a zero-variance column scores 0) or "mean".
    """
    M = np.asarray(M, dtype=float)
    if M.ndim != 2:
        raise ValueError("M must be 2-D (T, N)")
    if not np.all(np.isfinite(M)):
        raise ValueError("M contains NaN/inf")
    T, N = M.shape
    S = int(n_splits)
    if S < 2 or S % 2:
        raise ValueError("n_splits must be even and >= 2")
    if N < 2:
        raise ValueError("need at least 2 trials")
    m = T // S
    if m < 2:
        raise ValueError(f"too few rows ({T}) for {S} blocks (need >= 2 per block)")
    if metric not in ("sharpe", "mean"):
        raise ValueError("metric must be 'sharpe' or 'mean'")
    if m < MIN_PBO_BLOCK_ROWS:
        warnings.warn(
            f"pbo_cscv: blocks have only {m} rows (fewer than {MIN_PBO_BLOCK_ROWS}); the "
            "per-block scores are too noisy and the PBO is unreliable", UserWarning, stacklevel=2)
    X = M[: m * S].reshape(S, m, N)
    bs = X.sum(axis=1)                  # (S, N) block sums
    bq = (X * X).sum(axis=1)            # (S, N) block sums of squares

    combos = np.array(list(itertools.combinations(range(S), S // 2)), dtype=np.int64)  # (C, S/2)
    n_half = m * (S // 2)

    def score(w: np.ndarray) -> np.ndarray:
        s1 = w @ bs                     # (c, N)
        mean = s1 / n_half
        if metric == "mean":
            return mean
        s2 = w @ bq
        var = (s2 - n_half * mean ** 2) / (n_half - 1)
        sd = np.sqrt(np.maximum(var, 0.0))
        out = np.zeros_like(mean)
        ok = sd > 1e-12 * np.maximum(1.0, np.abs(mean))
        out[ok] = mean[ok] / sd[ok]
        return out

    # Combinations are processed in chunks: peak memory is O(chunk x N), not O(C x N).
    logit_parts = []
    for a in range(0, combos.shape[0], PBO_CHUNK):
        cb = combos[a:a + PBO_CHUNK]
        in_mask = np.zeros((cb.shape[0], S), dtype=bool)
        in_mask[np.arange(cb.shape[0])[:, None], cb] = True
        w_in = in_mask.astype(float)
        w_out = 1.0 - w_in
        s_in, s_out = score(w_in), score(w_out)
        best = np.argmax(s_in, axis=1)                                   # first max on ties
        pick = s_out[np.arange(s_out.shape[0]), best][:, None]
        less = (s_out < pick).sum(axis=1)
        equal = (s_out == pick).sum(axis=1)                              # includes the pick itself
        rank = less + (equal + 1) / 2.0                                  # average rank, 1-based
        omega = rank / (N + 1.0)
        logit_parts.append(np.log(omega / (1.0 - omega)))
    logits = np.concatenate(logit_parts)
    return float(np.mean(logits <= 0.0)), logits


# --------------------------------------------------------------------------------------
# series helpers
# --------------------------------------------------------------------------------------
def drawdown(equity) -> pd.Series:
    """Positive drawdown depth: 1 - equity / running_peak (running peak of the series given)."""
    eq = pd.Series(equity, dtype=float)
    return 1.0 - eq / eq.cummax()


def rolling_sharpe(r, window: int, ppy: int) -> pd.Series:
    """Annualised rolling Sharpe (ddof=1, rf = 0). NaN during warm-up and where std == 0."""
    s = pd.Series(r, dtype=float)
    mu = s.rolling(window).mean()
    sd = s.rolling(window).std(ddof=1)
    out = mu / sd * math.sqrt(ppy)
    return out.where(np.isfinite(out))


def monthly_returns(r) -> dict[str, float]:
    """Compounded return per calendar month, keyed "YYYY-MM". Needs a DatetimeIndex."""
    s = pd.Series(r, dtype=float)
    if not isinstance(s.index, pd.DatetimeIndex):
        raise ValueError("monthly_returns needs a DatetimeIndex")
    keys = s.index.strftime("%Y-%m")
    out = (1.0 + s).groupby(np.asarray(keys)).prod() - 1.0
    return {str(k): float(v) for k, v in out.items() if math.isfinite(v)}


# --------------------------------------------------------------------------------------
# perf_metrics
# --------------------------------------------------------------------------------------
def _trade_runs(h: np.ndarray) -> list[tuple[int, int]]:
    """[start, end) bar ranges of trades: contiguous runs of non-zero held position. A sign flip
    ends one trade and starts another."""
    s = np.sign(h)
    runs: list[tuple[int, int]] = []
    start = None
    for i in range(len(s)):
        if s[i] == 0:
            if start is not None:
                runs.append((start, i))
                start = None
        elif start is None:
            start = i
        elif s[i] != s[i - 1]:
            runs.append((start, i))
            start = i
    if start is not None:
        runs.append((start, len(s)))
    return runs


def _max_dd_duration_days(dd: np.ndarray, index: Optional[pd.DatetimeIndex]) -> int:
    """Longest underwater spell. With a DatetimeIndex: calendar days from the last peak bar to the
    recovery bar (or the last bar if never recovered). Without: bars. The equity before bar 0 is
    the first peak; dd is the length-n drawdown after each bar."""
    n = len(dd)
    best = 0
    i = 0
    while i < n:
        if dd[i] > 0:
            j = i
            while j < n and dd[j] > 0:
                j += 1
            peak_pos = max(i - 1, 0)          # bar of the last peak (bar 0 stands in for the t=-1 start)
            end_pos = j if j < n else n - 1   # recovery bar, or the last bar
            if index is not None:
                span = int((index[end_pos] - index[peak_pos]).days)
            else:
                span = end_pos - peak_pos
            best = max(best, span)
            i = j
        else:
            i += 1
    return best


MIN_PBO_BLOCK_ROWS = 20     # fewer rows per CSCV block than this triggers a warning
PBO_CHUNK = 500             # combinations scored at a time (bounds peak memory)
MIN_CAGR_BARS = 20           # below this many bars CAGR is None (annualising a tiny sample)
_LOG_MAX = 700.0             # exp() overflows a float64 just above 709


def perf_metrics(net, gross, costs, held, trades, ppy: int, rf_annual: float = 0.0,
                 benchmark=None, n_trials: int = 1, trial_sharpes=None) -> dict:
    """All headline metrics; keys == schemas.Metrics fields.

    net/gross/costs/held: per-bar (Series or array, same length). `trades` is accepted for the
    engine contract but trade statistics are derived from `held` (a trade = contiguous non-zero
    held run, sign flips split trades), whose net-return series is exact; entry costs sit on the
    entry bar so they are included, exit costs fall on the bar after the run and are not.
    benchmark: per-bar simple returns (Series aligned on the index, or an equal-length array).
    trial_sharpes: PER-BAR Sharpes of all trials tried (for DSR); n_trials the trial count.
    pbo is computed from a trial matrix elsewhere, so it is None here.
    """
    index = net.index if isinstance(net, pd.Series) and isinstance(net.index, pd.DatetimeIndex) else None
    r = _arr(net, "net")
    g = _arr(gross, "gross")
    c = _arr(costs, "costs")
    h = _arr(held, "held")
    n = r.size
    if not (g.size == c.size == h.size == n):
        raise ValueError("net, gross, costs, held must have equal length")
    if (r < -1.0).any() or (g < -1.0).any():
        warnings.warn(
            "perf_metrics: some bar returns were below -100% (leverage); they are clipped at -100% "
            "so that drawdown and net return stay within their valid range",
            UserWarning, stacklevel=2)
        r = np.maximum(r, -1.0)
        g = np.maximum(g, -1.0)
    rf_bar = rf_annual / ppy
    n_trials = int(max(1, n_trials))

    out: dict[str, Any] = dict.fromkeys([
        "cagr", "volatility", "sharpe", "sortino", "calmar", "max_drawdown",
        "max_drawdown_duration_days", "ulcer_index", "win_rate", "profit_factor", "expectancy",
        "turnover", "exposure", "gross_return", "net_return", "total_costs", "beta", "alpha",
        "skew", "kurtosis", "probabilistic_sharpe", "deflated_sharpe",
        "min_track_record_length", "pbo"])
    out["n_trades"] = 0
    out["n_obs"] = int(n)
    out["n_trials"] = n_trials
    if n == 0:
        return out

    # --- returns ---------------------------------------------------------------------
    eq_end = float(np.prod(1.0 + r))
    out["net_return"] = _f(eq_end - 1.0)
    out["gross_return"] = _f(float(np.prod(1.0 + g)) - 1.0)
    out["total_costs"] = _f(float(c.sum()))
    years = n / ppy
    if eq_end <= 0:
        cagr = -1.0
    elif n < MIN_CAGR_BARS:
        cagr = None
        warnings.warn(
            f"perf_metrics: CAGR is not reported for fewer than {MIN_CAGR_BARS} bars (got {n}); "
            "annualising a very short sample is meaningless", UserWarning, stacklevel=2)
    else:
        log_rate = float(np.sum(np.log1p(r))) / years     # log space: no overflow in the product
        if log_rate > _LOG_MAX:
            cagr = None
            warnings.warn("perf_metrics: CAGR is not reported because the annualised growth would "
                          "overflow a float", UserWarning, stacklevel=2)
        else:
            cagr = _f(math.expm1(log_rate))
    out["cagr"] = cagr
    sd = float(np.std(r, ddof=1)) if n > 1 else 0.0
    out["volatility"] = _f(sd * math.sqrt(ppy)) if n > 1 else None
    out["sharpe"] = sharpe(r, ppy, rf_annual)
    excess = r - rf_bar
    dd_dev = math.sqrt(float(np.mean(np.minimum(excess, 0.0) ** 2)))
    out["sortino"] = _f(float(excess.mean()) / dd_dev * math.sqrt(ppy)) if dd_dev > 1e-300 else None

    # --- drawdown --------------------------------------------------------------------
    eq = np.cumprod(1.0 + r)
    peak = np.maximum.accumulate(np.concatenate([[1.0], eq]))[1:]
    dd = 1.0 - eq / peak
    mdd = float(dd.max())
    out["max_drawdown"] = _f(mdd)
    out["max_drawdown_duration_days"] = _max_dd_duration_days(dd, index)
    out["ulcer_index"] = _f(math.sqrt(float(np.mean(dd ** 2))))
    out["calmar"] = _f(cagr / mdd) if (cagr is not None and mdd > 1e-12) else None

    # --- trades / exposure -----------------------------------------------------------
    runs = _trade_runs(h)
    out["n_trades"] = len(runs)
    if runs:
        tr = np.array([np.prod(1.0 + r[a:b]) - 1.0 for a, b in runs])
        wins, losses = tr[tr > 0], tr[tr < 0]
        out["win_rate"] = _f(float(np.mean(tr > 0)))
        out["expectancy"] = _f(float(tr.mean()))
        if losses.size and wins.size:
            out["profit_factor"] = _f(float(wins.sum() / -losses.sum()))
        else:
            out["profit_factor"] = None     # all wins -> infinite, no wins -> 0/undefined
            if not wins.size and losses.size:
                out["profit_factor"] = 0.0
    out["exposure"] = _f(float(np.mean(h != 0)))
    dpos = np.abs(np.diff(np.concatenate([[0.0], h])))
    out["turnover"] = _f(float(dpos.sum()) / n * ppy)

    # --- benchmark -------------------------------------------------------------------
    if benchmark is not None:
        if isinstance(benchmark, pd.Series) and isinstance(net, pd.Series):
            b = benchmark.reindex(net.index)
            ok = b.notna().to_numpy()
            rb = b.to_numpy(dtype=float)[ok]
            ra = r[ok]
        else:
            rb = np.asarray(benchmark, dtype=float).reshape(-1)
            ra = r
            if rb.size != n:
                raise ValueError("benchmark must have the same length as net")
            ok = np.isfinite(rb)
            rb, ra = rb[ok], ra[ok]
        if ra.size >= 3 and float(np.var(rb)) > 1e-300:
            beta = float(np.cov(ra, rb, ddof=1)[0, 1] / np.var(rb, ddof=1))
            out["beta"] = _f(beta)
            out["alpha"] = _f((float(np.mean(ra - rf_bar)) - beta * float(np.mean(rb - rf_bar))) * ppy)

    # --- shape + significance --------------------------------------------------------
    skew, kurt = _moments(r)
    out["skew"], out["kurtosis"] = skew, kurt
    srb = _sr_bar(r, rf_bar)
    if srb is not None and skew is not None and kurt is not None:
        out["probabilistic_sharpe"] = psr(srb, n, skew, kurt, 0.0)
        var_sr = None
        if trial_sharpes is not None:
            ts = np.asarray(trial_sharpes, dtype=float).reshape(-1)
            ts = ts[np.isfinite(ts)]
            if ts.size >= 2:
                var_sr = float(np.var(ts, ddof=1))
                n_trials = max(n_trials, int(ts.size))
                out["n_trials"] = n_trials
        out["deflated_sharpe"] = dsr(srb, n, skew, kurt, n_trials, var_sr)
        out["min_track_record_length"] = min_track_record_length(srb, skew, kurt, 0.0, 0.05)
    return out
