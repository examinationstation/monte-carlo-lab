"""Filtered Historical Simulation (FHS) with a GJR-GARCH(1,1) filter.

Model (all quantities DAILY, decimals)
    r_t      = mu - sigma2_t / 2 + eps_t                  (log return)
    eps_t    = sigma_t * z_t
    sigma2_t = omega + (alpha + gamma * 1[eps_{t-1} < 0]) * eps_{t-1}^2 + beta * sigma2_{t-1}

z_t are drawn IID, with replacement, from the EMPIRICAL standardised residuals of the fit
(z_hat_s = eps_hat_s / sigma_hat_s), not from a parametric law, so skew and fat tails of the
data are carried into the simulation (Barone-Adesi, Giannopoulos & Vosper 1999).

Fitting: GJR-GARCH(1,1) by quasi-ML via `arch` with Student-t innovations (the t density only
serves as the likelihood; the simulation never uses it). Returns are multiplied by 100 for the
optimiser and converted back: mu/100, omega/1e4, variances/1e4.

Residual pool: the fitted standardised residuals are RE-STANDARDISED to sample mean 0 and
variance 1 (ddof=0) before resampling, so the pool is an exactly mean-0, unit-variance law and
sigma2_t is the true conditional variance of the simulated shocks.

Drift convention (same as gbm/garch): `mu` is the ARITHMETIC daily drift, E[S_t] ~ S0*exp(mu*t).
Each step subtracts sigma2_t / 2 (exact for Gaussian z, second-order accurate for the empirical
pool). Fitted mu = mean(r) + var(r)/2 of the sample (as gbm/bootstrap); arch is used only for
the variance recursion, and residuals are taken about mean(r), not arch's t-location (which
differs from the mean under skew/fat tails; kept in history as "mu_arch_location").

Start: sigma2_1 is the one-step GJR forecast from the last fitted eps_T and sigma2_T, which are
kept in `fit.state` together with the residual pool. Overridden params are used for the
recursion; only the pool and the (eps_T, sigma2_T) seed come from state. With no state the
engine cannot filter, so simulate raises ValueError.

`extra["variance_paths"]`: (n, horizon+1) daily conditional variance; column 0 is the last
in-sample sigma2_T, column t >= 1 is the variance of the shock at step t.

Index draws: integers per block of 512 paths via `Streams.block_rng("idx", block)`, so results
do not depend on the memory chunk size.

Reference: Barone-Adesi, G., Giannopoulos, K., Vosper, L. (1999), "VaR without correlations for
portfolios of derivative securities", J. Futures Markets 19(5), 583-602; Glosten, Jagannathan,
Runkle (1993), J. Finance 48(5).
"""
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

from core.types import EngineResult, FitResult, ProgressFn, ppy_of
from engines._arch import _single_thread
from engines.garch import BOUNDARY_PERSISTENCE
from engines._util import (
    VAR_CAP_DAILY, VAR_CAP_WARNING, annualised, check_returns, log_paths_to_price, ppy_from_fit,
)
from engines.rng import BLOCK, Streams, path_chunks

MAX_CHUNK_CELLS = 2_000_000
MAX_SIGMA_DAILY = 0.5
HIGH_SIGMA_DAILY = 0.1
_VAR_FLOOR = 1e-14
_FITTED_EXTRAS = frozenset({"n_obs", "persistence", "loglik", "nu"})
_ERR_STATE = "fhs requires the fitted residuals"


def _moments(z: np.ndarray) -> tuple[float, float]:
    """(skew, excess kurtosis) of a 1-D sample, population moments."""
    d = z - z.mean()
    v = float(np.mean(d * d))
    if v <= 0:
        return 0.0, 0.0
    return float(np.mean(d ** 3) / v ** 1.5), float(np.mean(d ** 4) / v ** 2 - 3.0)


class FHS:
    name = "fhs"
    param_keys = frozenset({"mu", "omega", "alpha", "gamma", "beta"})
    supports_antithetic = False
    supports_qmc = False
    multi_asset = False
    min_obs = 500
    needs_state = True          # contract rev 3.1: needs the fitted residual pool

    # ------------------------------------------------------------------ fit
    def fit(self, returns: pd.Series | pd.DataFrame) -> FitResult:
        if isinstance(returns, pd.DataFrame):
            raise ValueError("fhs is single-asset: pass a Series of daily log returns")
        r = check_returns(returns, self.min_obs)
        if float(np.std(r)) == 0.0:
            raise ValueError("returns are constant; cannot fit a GARCH filter")
        from arch import arch_model

        warnings: list[str] = []
        am = arch_model(r * 100.0, mean="Constant", vol="GARCH", p=1, o=1, q=1,
                        dist="t", rescale=False)
        with _single_thread():       # BLAS thread count must not change the optimum
            res = am.fit(disp="off", show_warning=False)
        if res.convergence_flag != 0:
            warnings.append("GJR-GARCH optimiser did not converge cleanly; treat parameters with care")
        p = res.params
        mu_log = float(p["mu"]) / 100.0
        omega = float(p["omega"]) / 1e4
        alpha, gamma, beta = float(p["alpha[1]"]), float(p["gamma[1]"]), float(p["beta[1]"])
        nu = float(p["nu"])
        persistence = alpha + beta + 0.5 * gamma
        if persistence >= BOUNDARY_PERSISTENCE:
            # IGARCH-type boundary solution (common for crypto): same rule as garch.py. Shrink the
            # persistence-carrying coefficients proportionally (persistence is linear in them) so
            # the fitted model is simulable. omega is left unchanged.
            k = BOUNDARY_PERSISTENCE / persistence
            alpha, beta, gamma = alpha * k, beta * k, gamma * k
            warnings.append(
                f"fit hit the unit-root boundary (persistence alpha+beta+gamma/2 = {persistence:.6f}); "
                f"coefficients shrunk to persistence {BOUNDARY_PERSISTENCE} so the model can be "
                "simulated; long-run variance is then very sensitive/unreliable"
            )
            persistence = alpha + beta + 0.5 * gamma

        sig2 = np.asarray(res.conditional_volatility, dtype=float) ** 2 / 1e4
        # Residuals are taken about the SAMPLE MEAN, not arch's t-likelihood location, so the pool
        # is mean-zero against the sample-mean drift used below (comparable with gbm/bootstrap).
        r_mean = float(r.mean())
        eps = r - r_mean
        z = eps / np.sqrt(sig2)
        z = np.asarray(z[np.isfinite(z)], dtype=float)
        zs = float(z.std())
        if z.size < self.min_obs or zs <= 0:
            raise ValueError("degenerate standardised residuals; cannot run FHS")
        z = (z - z.mean()) / zs                      # re-standardise: mean 0, var 1 exactly
        skew, exkurt = _moments(z)
        if 0.999 <= persistence < 1.0:
            warnings.append(
                f"persistence {persistence:.6f} is ~1 (near-integrated GARCH): long-run volatility "
                "is not identified and is reported as null"
            )
        long_run_var = omega / (1.0 - persistence) if persistence < 0.999 else None

        params = {
            "mu": r_mean + 0.5 * float(r.var(ddof=1)),     # sample arithmetic drift, as gbm
            "omega": omega, "alpha": alpha, "gamma": gamma, "beta": beta,
            "n_obs": int(r.size), "persistence": float(persistence),
            "loglik": float(res.loglikelihood), "nu": nu,
        }
        state = {"z": z, "eps_T": float(eps[-1]), "sigma2_T": float(sig2[-1])}
        history = {
            "persistence": float(persistence),
            "long_run_vol_annualised": (
                None if long_run_var is None else annualised(float(np.sqrt(long_run_var)), ppy_of(returns))
            ),
            "periods_per_year": ppy_of(returns),
            "resid_skew": skew,
            "resid_kurtosis": exkurt,        # excess kurtosis (0 for a normal)
            "n_resid": int(z.size),
            "mu_arch_location": mu_log,      # arch's Student-t location, for transparency only
        }
        return FitResult(params=params, state=state, history=history, warnings=warnings)

    # ------------------------------------------------------------------ validation
    def _validate(self, params: dict[str, Any]) -> tuple[float, float, float, float, float]:
        unknown = set(params) - self.param_keys - _FITTED_EXTRAS
        if unknown:
            raise ValueError(
                f"unknown fhs params {sorted(unknown)}; allowed: {sorted(self.param_keys)}"
            )
        missing = self.param_keys - set(params)
        if missing:
            raise ValueError(f"missing fhs params {sorted(missing)}")
        mu, omega, alpha, gamma, beta = (float(params[k]) for k in ("mu", "omega", "alpha", "gamma", "beta"))
        if not all(np.isfinite(v) for v in (mu, omega, alpha, gamma, beta)):
            raise ValueError("fhs params must be finite")
        if omega <= 0:
            raise ValueError("omega must be > 0 (daily variance units; the fit divides arch's omega by 1e4)")
        if alpha < 0 or beta < 0 or alpha + gamma < 0:
            raise ValueError("need alpha >= 0, beta >= 0 and alpha + gamma >= 0")
        if alpha + beta + 0.5 * gamma >= 1.0:
            raise ValueError(
                f"non-stationary: alpha + beta + gamma/2 = {alpha + beta + 0.5 * gamma:.4f} must be < 1"
            )
        return mu, omega, alpha, gamma, beta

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
        if not isinstance(state, dict) or "z" not in state:
            raise ValueError(_ERR_STATE)
        if antithetic:
            raise ValueError("fhs does not support antithetic variates (empirical resampling)")
        if qmc:
            raise ValueError("fhs does not support qmc (empirical resampling)")
        mu, omega, alpha, gamma, beta = self._validate(params)
        S0 = float(S0)
        if not (np.isfinite(S0) and S0 > 0):
            raise ValueError("S0 must be finite and > 0")
        if horizon < 1 or n_paths < 1:
            raise ValueError("horizon and n_paths must be >= 1")

        pool = np.asarray(state["z"], dtype=float)
        if pool.size < 2 or not np.isfinite(pool).all():
            raise ValueError(_ERR_STATE)
        pool = (pool - pool.mean()) / pool.std()
        eps_T, s2_T = float(state["eps_T"]), float(state["sigma2_T"])
        if not (np.isfinite(eps_T) and np.isfinite(s2_T) and s2_T > 0):
            raise ValueError(_ERR_STATE)
        s2_1 = omega + (alpha + (gamma if eps_T < 0 else 0.0)) * eps_T ** 2 + beta * s2_T
        s2_1 = max(s2_1, _VAR_FLOOR)

        warnings: list[str] = []
        if np.sqrt(s2_1) > HIGH_SIGMA_DAILY:
            warnings.append(
                f"initial sigma={np.sqrt(s2_1):.4g} daily ≈ {annualised(np.sqrt(s2_1), ppy_from_fit(fit)):.0%} "
                "annualised — unusually high; check units"
            )
        st = Streams(seed)
        paths = np.empty((n_paths, horizon + 1), dtype=np.float32)
        paths[:, 0] = S0
        var_paths = np.empty((n_paths, horizon + 1), dtype=np.float32)
        var_paths[:, 0] = s2_T
        m = pool.size
        done, last_pct = 0, -100.0
        for a, b in path_chunks(n_paths, horizon, MAX_CHUNK_CELLS):
            k = b - a
            idx = np.empty((k, horizon), dtype=np.int64)
            for blk in range(a // BLOCK, (b - 1) // BLOCK + 1):
                lo, hi = blk * BLOCK, min((blk + 1) * BLOCK, n_paths)
                g = st.block_rng("idx", blk)
                full = g.integers(0, m, size=(BLOCK, horizon))   # always BLOCK rows: chunk-invariant
                idx[lo - a:hi - a] = full[:hi - lo]
            Z = pool[idx]
            inc = np.empty((k, horizon))
            v = np.empty((k, horizon))
            s2 = np.full(k, s2_1)
            for t in range(horizon):
                v[:, t] = s2
                e = np.sqrt(s2) * Z[:, t]
                inc[:, t] = mu - 0.5 * s2 + e
                s2 = omega + (alpha + gamma * (e < 0)) * (e * e) + beta * s2
                np.maximum(s2, _VAR_FLOOR, out=s2)
                if s2.max() > VAR_CAP_DAILY:
                    np.minimum(s2, VAR_CAP_DAILY, out=s2)
                    if VAR_CAP_WARNING not in warnings:
                        warnings.append(f"fhs: {VAR_CAP_WARNING}")
            paths[a:b, 1:] = log_paths_to_price(S0, inc, warnings)
            var_paths[a:b, 1:] = v
            done += k
            pct = 100.0 * done / n_paths
            if progress is not None and (pct - last_pct >= 2.0 or done == n_paths):
                progress(pct, "simulating")
                last_pct = pct
        return EngineResult(
            paths=paths,
            params={"mu": mu, "omega": omega, "alpha": alpha, "gamma": gamma, "beta": beta},
            warnings=warnings,
            extra={"variance_paths": var_paths},
        )
