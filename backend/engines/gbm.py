"""Geometric Brownian motion: baseline engine and known-answer anchor."""
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

from core.types import EngineResult, FitResult, ProgressFn, ppy_of
from engines._util import annualised, check_returns, log_paths_to_price, ppy_from_fit
from engines.rng import Streams

MAX_CHUNK_CELLS = 2_000_000
MAX_SIGMA_DAILY = 0.5
HIGH_SIGMA_DAILY = 0.1
_FITTED_EXTRAS = frozenset({"n_obs"})


class GBM:
    """dS/S = mu dt + sigma dW with DAILY parameters; mu is the ARITHMETIC drift,
    so E[S_t] = S0 * exp(mu * t). Simulated in log space with drift mu - sigma^2/2."""

    name = "gbm"
    param_keys = frozenset({"mu", "sigma"})
    supports_antithetic = True
    supports_qmc = True
    multi_asset = False
    min_obs = 2

    def fit(self, returns: pd.Series | pd.DataFrame) -> FitResult:
        if isinstance(returns, pd.DataFrame):
            raise ValueError("gbm is single-asset: pass a Series of daily log returns")
        r = check_returns(returns, self.min_obs)
        m = float(r.mean())
        s = float(r.std(ddof=1))
        return FitResult(params={"mu": m + 0.5 * s * s, "sigma": s, "n_obs": int(r.size)},
                         history={"periods_per_year": ppy_of(returns)})

    def _validate(self, params: dict[str, Any]) -> tuple[float, float]:
        unknown = set(params) - self.param_keys - _FITTED_EXTRAS
        if unknown:
            raise ValueError(
                f"unknown gbm params {sorted(unknown)}; allowed: {sorted(self.param_keys)}"
            )
        missing = self.param_keys - set(params)
        if missing:
            raise ValueError(f"missing gbm params {sorted(missing)}")
        mu, sigma = float(params["mu"]), float(params["sigma"])
        if not (np.isfinite(mu) and np.isfinite(sigma)):
            raise ValueError("mu and sigma must be finite")
        if sigma < 0:
            raise ValueError("sigma must be >= 0")
        if sigma >= MAX_SIGMA_DAILY:
            raise ValueError(
                f"sigma={sigma} per day is implausible: sigma looks annualised or in percent; "
                "pass DAILY decimal volatility (e.g. 0.012)"
            )
        return mu, sigma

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
        mu, sigma = self._validate(params)
        S0 = float(S0)
        if not (np.isfinite(S0) and S0 > 0):
            raise ValueError("S0 must be finite and > 0")
        if horizon < 1 or n_paths < 1:
            raise ValueError("horizon and n_paths must be >= 1")

        chunks, warnings, n = Streams(seed).normal_chunks(
            "z", n_paths, horizon, antithetic, qmc, max_cells=MAX_CHUNK_CELLS
        )
        if sigma > HIGH_SIGMA_DAILY:
            warnings.append(
                f"sigma={sigma:.4g} daily ≈ {annualised(sigma, ppy_from_fit(fit)):.0%} annualised "
                "— unusually high; check units"
            )
        drift = mu - 0.5 * sigma * sigma
        paths = np.empty((n, horizon + 1), dtype=np.float32)
        paths[:, 0] = S0
        done, last_pct = 0, -100.0
        for rows, Z in chunks:
            Z *= sigma
            Z += drift
            paths[rows, 1:] = log_paths_to_price(S0, Z, warnings)
            done += Z.shape[0]
            pct = 100.0 * done / n
            if progress is not None and (pct - last_pct >= 2.0 or done == n):
                progress(pct, "simulating")
                last_pct = pct
        return EngineResult(
            paths=paths,
            params={"mu": mu, "sigma": sigma},
            warnings=warnings,
        )
