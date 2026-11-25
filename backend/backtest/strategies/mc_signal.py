"""mc_signal: a Monte Carlo forecast turned into a long/flat signal.

At each REFIT row t the chosen engine (engines.registry) is fitted on the trailing `lookback`
daily log returns of adj_close (ending at close t), and P(S_h / S_0 - 1 > min_return) is
estimated, S_0 = adj_close[t]. Long (1.0) when P > prob_threshold, else flat. The signal is held
between refit rows.

NOTE (signal, not label): the horizon is CLOSE-to-CLOSE (S_h = adj_close h rows after t), while
the backtest P&L is OPEN-to-OPEN and starts one bar later. The forecast is only a signal for
going long; it is not the quantity the P&L realises.

Causality: refit rows are defined RELATIVE TO THE FRAME START: t = warmup - 1 + j * refit_every,
so a prefix of the frame and the full frame refit on exactly the same rows, with the same
data and the same seed (SeedSequence([seed, t])). A fit/simulation failure leaves that refit
block flat. For gbm the probability uses the closed form (closed_form=True); the engine
simulation path is used for other engines or closed_form=False.
"""
from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd

from statsmodels.tools.sm_exceptions import ConvergenceWarning

from backtest.strategies.builtin import BaseStrategy, _float_param, _int_param


# Expected numerical failures of a fit/simulation. Counted, never raised mid-series: the
# returned Series carries attrs["fit_failures"] (refits that fell back to flat) and
# attrs["n_refits"]. Failures depend only on the data up to row t, so causality holds.
_EXPECTED_FAILURES = (ValueError, FloatingPointError, np.linalg.LinAlgError,
                      ArithmeticError, RuntimeWarning, ConvergenceWarning)


def _seed_for(seed: int, row: int) -> int:
    return int(np.random.SeedSequence([int(seed), int(row)]).generate_state(1)[0])


def gbm_prob_exceed(mu: float, sigma: float, horizon: int, min_return: float) -> float:
    """Closed form P(S_h/S_0 - 1 > m) for GBM with ARITHMETIC daily drift mu:
    log(S_h/S_0) ~ N((mu - sigma^2/2) h, sigma^2 h)."""
    thr = math.log1p(min_return)
    mean = (mu - 0.5 * sigma * sigma) * horizon
    sd = sigma * math.sqrt(horizon)
    if sd <= 0:
        return 1.0 if mean > thr else 0.0
    z = (thr - mean) / sd
    return 0.5 * math.erfc(z / math.sqrt(2.0))


def prob_exceed(returns: pd.Series, S0: float, *, engine: str, horizon: int, min_return: float,
                n_paths: int, seed: int, ppy: int, closed_form: bool = True) -> float:
    """P(S_h/S_0 - 1 > min_return) by fitting `engine` on `returns` (daily log returns)."""
    from engines.registry import get_engine

    eng = get_engine(engine)
    r = returns.copy()
    r.attrs["periods_per_year"] = int(ppy)
    fit = eng.fit(r)
    if engine == "gbm" and closed_form:
        return gbm_prob_exceed(fit.params["mu"], fit.params["sigma"], horizon, min_return)
    res = eng.simulate(fit, float(S0), horizon, n_paths, seed)
    paths = res.paths
    if paths.ndim == 3:
        paths = paths[0]
    return float(np.mean(paths[:, -1].astype(float) / float(S0) - 1.0 > min_return))


class MCSignal(BaseStrategy):
    name = "mc_signal"
    defaults = {"horizon": 21, "min_return": 0.0, "prob_threshold": 0.55, "lookback": 252,
                "refit_every": 21, "engine": "gbm", "n_paths": 500, "seed": 0,
                "closed_form": True}
    space = {"horizon": [5, 21, 63], "prob_threshold": [0.5, 0.55, 0.6],
             "lookback": [126, 252]}

    def check(self, p):
        _int_param(p, "horizon")
        _int_param(p, "lookback", 20)
        _int_param(p, "refit_every")
        _int_param(p, "n_paths", 10)
        _int_param(p, "seed", 0)
        if _float_param(p, "min_return") <= -1.0:
            raise ValueError("min_return must be > -1")
        if not 0.0 <= _float_param(p, "prob_threshold") <= 1.0:
            raise ValueError("prob_threshold must be in [0, 1]")
        if not isinstance(p["engine"], str):
            raise ValueError("engine must be an engine name")
        if not isinstance(p["closed_form"], (bool, np.bool_)):
            raise ValueError("closed_form must be a bool")
        from engines.registry import _SPECS, get_engine
        if p["engine"] not in _SPECS:
            raise ValueError(f"unknown engine {p['engine']!r}; known: {list(_SPECS)}")
        try:
            eng = get_engine(p["engine"])
        except NotImplementedError as exc:
            raise ValueError(f"mc_signal engine {p['engine']!r} is unavailable: {exc}") from exc
        if getattr(eng, "multi_asset", False):
            raise ValueError(f"mc_signal engine {p['engine']!r} is multi-asset; use a "
                             "single-asset engine")
        if int(p["lookback"]) < int(eng.min_obs):
            raise ValueError(f"mc_signal engine {p['engine']!r} needs lookback >= {eng.min_obs}")

    def warmup(self, params):
        return int(params["lookback"]) + 1

    def refit_rows(self, n: int, p: dict[str, Any]) -> np.ndarray:
        first = int(p["lookback"])               # row index warmup - 1
        return np.arange(first, n, int(p["refit_every"]))

    def raw(self, frame, p, ppy):
        n = len(frame)
        out = np.zeros(n)
        c = frame["adj_close"].astype(float).to_numpy()
        lb = int(p["lookback"])
        rows = self.refit_rows(n, p)
        fails = 0
        for j, t in enumerate(rows):
            win = c[t - lb: t + 1]
            if not (np.isfinite(win).all() and (win > 0).all()):
                sig = 0.0
            else:
                lr = pd.Series(np.diff(np.log(win)))
                try:
                    pr = prob_exceed(lr, win[-1], engine=p["engine"], horizon=int(p["horizon"]),
                                     min_return=float(p["min_return"]),
                                     n_paths=int(p["n_paths"]),
                                     seed=_seed_for(p["seed"], t), ppy=ppy,
                                     closed_form=bool(p["closed_form"]))
                    sig = 1.0 if pr > float(p["prob_threshold"]) else 0.0
                except _EXPECTED_FAILURES:
                    sig = 0.0
                    fails += 1
            end = rows[j + 1] if j + 1 < rows.size else n
            out[t:end] = sig
        return out, {"fit_failures": fails, "n_refits": int(rows.size)}
