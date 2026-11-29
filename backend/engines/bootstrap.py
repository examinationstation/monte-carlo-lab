"""Historical bootstrap engines: IID bootstrap and Politis-Romano stationary block bootstrap.

Models (daily LOG returns r_1..r_n in decimals; window = the W most recent returns)
    IID:    r*_t = r_{I_t},  I_t ~ Uniform{1..W} i.i.d.                    (Efron 1979)
    Block:  I_1 ~ Uniform; with probability p = 1/L the next index is a fresh Uniform draw,
            otherwise I_{t+1} = I_t + 1 (wrapping circularly from W to 1). Block lengths are
            therefore Geometric(p) with mean L = `block_length`.   (Politis & Romano 1994,
            "The Stationary Bootstrap", JASA 89(428):1303-1313)
Simulated prices: S_t = S0 * exp(sum_{s<=t} (r*_s + c)), c a constant shift set by `mu_adjust`.

Fitting: nothing is estimated except the automatic block length. For `bootstrap_block`
the default L is the Politis-White (2004) optimal STATIONARY-bootstrap block length
(Patton, Politis & White 2009 correction, as implemented by `arch.bootstrap.optimal_block_length`),
computed on the returns AND on the squared returns (to preserve volatility clustering); the
larger of the two is used and clipped to [2, 250].

Units: everything is DAILY and in decimals. `window` and `block_length` are counts of trading steps.

Drift convention (differs from the parametric engines, on purpose)
    mu_adjust = "none"    (default) honest historical replay: the simulated drift IS the historical
                          sample drift of the window. For the IID bootstrap
                          E[S_t] = S0 * mean(exp(r))^t over the window; no compensator is applied.
                          A strongly trending history therefore yields a trending forecast.
    mu_adjust = "demean"  subtract the window mean, so the mean simulated log return is 0.
    mu_adjust = "target"  shift returns so the arithmetic daily drift equals the historical GBM-style
                          drift of the FULL history, mu = mean(r) + var(r)/2 (what gbm.fit reports),
                          i.e. log E[exp(r* + c)] = mu and E[S_t] = S0 * exp(mu * t) exactly for IID.
                          Useful with a short `window`, to keep the long-run drift while using
                          only recent shape/volatility.

The history must be available: simulate() needs `fit.state` (the return array). It raises
ValueError("bootstrap requires the fitted history") for params-only input, because a return
history is not JSON-light enough to be stored in `params`.

Randomness: per 512-path RNG block, `Streams(seed).block_rng(name, start // 512)`, so output does
not depend on memory chunking. No antithetic or QMC support (index draws are discrete).
"""
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

from core.types import EngineResult, FitResult, ProgressFn, ppy_of
from engines._util import annualised, check_returns, log_paths_to_price
from engines.rng import BLOCK, Streams, path_chunks

MAX_CHUNK_CELLS = 2_000_000
MIN_WINDOW = 250
BLOCK_LEN_CLIP = (2.0, 250.0)
MU_ADJUST = ("none", "demean", "target")
_FITTED_EXTRAS = frozenset({"n_obs"})
NEEDS_HISTORY = "bootstrap requires the fitted history"


def auto_block_length(r: np.ndarray) -> float:
    """Politis-White (2004) stationary-bootstrap block length: max over returns and squared
    returns, clipped to [2, 250]. Falls back to the lower clip if the estimate is not finite."""
    from arch.bootstrap import optimal_block_length

    vals = []
    for x in (r, r * r):
        if np.ptp(x) == 0:
            continue
        try:
            v = float(optimal_block_length(x)["stationary"].iloc[0])
        except Exception:  # pragma: no cover - defensive, arch can fail on degenerate input
            continue
        if np.isfinite(v):
            vals.append(v)
    L = max(vals) if vals else BLOCK_LEN_CLIP[0]
    return float(np.clip(L, *BLOCK_LEN_CLIP))


def _acf1(x: np.ndarray) -> float:
    d = x - x.mean()
    den = float(d @ d)
    return float(d[1:] @ d[:-1] / den) if den > 0 else 0.0


def stationary_indices(rng: np.random.Generator, rows: int, steps: int, n: int, p: float) -> np.ndarray:
    """(rows, steps) int64 indices into a circular history of length n; restart probability p."""
    starts = rng.integers(0, n, size=(rows, steps))
    if p >= 1.0:
        return starts
    new = rng.random((rows, steps)) < p
    new[:, 0] = True
    t = np.arange(steps)
    last = np.maximum.accumulate(np.where(new, t, 0), axis=1)
    base = np.take_along_axis(starts, last, axis=1)
    return (base + (t - last)) % n


class _Bootstrap:
    multi_asset = False
    supports_antithetic = False
    supports_qmc = False
    min_obs = 250
    needs_state = True          # contract rev 3.1: needs the fitted return history
    _block = False

    # ------------------------------------------------------------------ fit
    def fit(self, returns: pd.Series | pd.DataFrame) -> FitResult:
        if isinstance(returns, pd.DataFrame):
            raise ValueError(f"{self.name} is single-asset: pass a Series of daily log returns")
        r = check_returns(returns, self.min_obs)
        n = int(r.size)
        ppy = ppy_of(returns)
        params: dict[str, Any] = {"mu_adjust": "none", "window": n, "n_obs": n}
        history: dict[str, Any] = {
            "n_hist": n,
            "periods_per_year": ppy,
            "hist_mean_ann": float(r.mean() * ppy),
            "hist_vol_ann": annualised(float(r.std(ddof=1)), ppy),
            "acf_sq_lag1": _acf1(r * r),
        }
        warnings: list[str] = []
        L = auto_block_length(r)
        history["block_length"] = L
        if self._block:
            params["block_length"] = L
            if L >= BLOCK_LEN_CLIP[1]:
                warnings.append("auto block length hit the upper clip (250); history is highly persistent")
        mu_full = float(r.mean() + 0.5 * r.var(ddof=1))
        return FitResult(
            params=params,
            state={"returns": r.copy(), "mu_full": mu_full},
            history=history,
            warnings=warnings,
        )

    # ------------------------------------------------------------------ validation
    def _validate(self, params: dict[str, Any]) -> tuple[str, int, float | None]:
        unknown = set(params) - self.param_keys - _FITTED_EXTRAS
        if unknown:
            raise ValueError(f"unknown {self.name} params {sorted(unknown)}; allowed: {sorted(self.param_keys)}")
        missing = self.param_keys - set(params)
        if missing:
            raise ValueError(f"missing {self.name} params {sorted(missing)}")
        adj = params["mu_adjust"]
        if adj not in MU_ADJUST:
            raise ValueError(f"mu_adjust must be one of {list(MU_ADJUST)}, got {adj!r}")
        w = float(params["window"])
        if not np.isfinite(w) or w != int(w):
            raise ValueError("window must be an integer number of most recent daily returns")
        w = int(w)
        if w < MIN_WINDOW:
            raise ValueError(f"window must be >= {MIN_WINDOW} returns, got {w}")
        L = None
        if self._block:
            L = float(params["block_length"])
            if not np.isfinite(L) or L < 1.0:
                raise ValueError(f"block_length must be a finite number >= 1 (mean block length in days), got {L}")
        return adj, w, L

    # ------------------------------------------------------------------ simulate
    def simulate(
        self,
        fit: FitResult,
        S0: float | np.ndarray,
        horizon: int,
        n_paths: int,
        seed: int,
        antithetic: bool = False,
        qmc: bool = False,
        progress: ProgressFn | None = None,
    ) -> EngineResult:
        params = fit.params if hasattr(fit, "params") else dict(fit)
        state = getattr(fit, "state", None)
        if antithetic:
            raise ValueError(f"{self.name} does not support antithetic variates")
        if qmc:
            raise ValueError(f"{self.name} does not support qmc (discrete index draws)")
        adj, w, L = self._validate(params)
        if not isinstance(state, dict) or "returns" not in state:
            raise ValueError(NEEDS_HISTORY)
        S0 = float(S0)
        if not (np.isfinite(S0) and S0 > 0):
            raise ValueError("S0 must be finite and > 0")
        if horizon < 1 or n_paths < 1:
            raise ValueError("horizon and n_paths must be >= 1")

        hist = np.asarray(state["returns"], dtype=float)
        warnings: list[str] = []
        if w > hist.size:
            warnings.append(f"window {w} exceeds history length {hist.size}; using all returns")
            w = hist.size
        r = hist[-w:]
        shift = 0.0
        if adj == "demean":
            shift = -float(r.mean())
        elif adj == "target":
            shift = float(state["mu_full"]) - float(np.log(np.mean(np.exp(r))))
        r = r + shift
        p = 1.0 / L if L is not None else 1.0

        streams = Streams(seed)
        paths = np.empty((n_paths, horizon + 1), dtype=np.float32)
        paths[:, 0] = S0
        done, last_pct = 0, -100.0
        for a, b in path_chunks(n_paths, horizon, MAX_CHUNK_CELLS):
            inc = np.empty((b - a, horizon))
            for blk in range(a // BLOCK, (b - 1) // BLOCK + 1):
                lo, hi = max(blk * BLOCK, a), min((blk + 1) * BLOCK, b)
                idx = stationary_indices(streams.block_rng(self.name, blk), BLOCK, horizon, w, p)
                inc[lo - a:hi - a] = r[idx[lo - blk * BLOCK:hi - blk * BLOCK]]
            paths[a:b, 1:] = log_paths_to_price(S0, inc, warnings)
            done += b - a
            pct = 100.0 * done / n_paths
            if progress is not None and (pct - last_pct >= 2.0 or done == n_paths):
                progress(pct, "simulating")
                last_pct = pct

        used: dict[str, Any] = {"mu_adjust": adj, "window": int(w)}
        if L is not None:
            used["block_length"] = float(L)
        return EngineResult(paths=paths, params=used, warnings=warnings)


class IIDBootstrap(_Bootstrap):
    """Efron IID bootstrap of the most recent `window` daily log returns."""

    name = "bootstrap_iid"
    param_keys = frozenset({"mu_adjust", "window"})
    _block = False


class BlockBootstrap(_Bootstrap):
    """Politis-Romano stationary bootstrap with geometric blocks of mean `block_length`."""

    name = "bootstrap_block"
    param_keys = frozenset({"mu_adjust", "window", "block_length"})
    _block = True
