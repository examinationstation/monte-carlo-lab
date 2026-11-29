"""Merton (1976) jump-diffusion engine.

Model (DAILY units, one step = one trading day)
    log(S_t / S_{t-1}) = (mu - sigma^2/2 - lam*kappa) + sigma*Z + sum_{i=1}^{N} Y_i
    Z ~ N(0,1),  N ~ Poisson(lam),  Y_i ~ N(mu_j, sigma_j^2),
    kappa = E[e^Y - 1] = exp(mu_j + sigma_j^2/2) - 1.
The compensator -lam*kappa makes E[e^{increment}] = e^{mu}, so E[S_t] = S0*exp(mu*t) with `mu`
the ARITHMETIC daily drift, the same convention as GBM.

Parameters: mu, sigma, lam (expected jumps per DAY), mu_j, sigma_j. Prices are simulated in log
space. Given N = n jumps in a step, the jump sum is N(n*mu_j, n*sigma_j^2), so a step needs one
Poisson count and one normal per cell, not a variable-length loop.

Randomness: named streams "z" (diffusion normals), "jn" (Poisson counts) and "jz" (jump-sum
normals). "jn" and "jz" are drawn per absolute path index in fixed 512-path blocks, so results
do not depend on the memory chunk size. Antithetic variates flip ONLY the diffusion normals "z";
jump counts and jump sizes are not antithetic (paired paths share no jump randomness), which
reduces but does not remove the variance gain. QMC is not supported.

Fitting: maximum likelihood of the daily-return density, a Poisson mixture of normals
    f(r) = sum_{k=0}^{K} Pois(k; lam) * N(r; m + k*mu_j, sigma^2 + k*sigma_j^2),  m = mu - sigma^2/2 - lam*kappa,
truncated at K = 10 (neglected mass P(N > 10) < 2e-11 for lam <= 0.5, the upper bound). Optimised
with L-BFGS-B on scaled parameters from several starting points, one of them from a threshold
heuristic (returns more than 3 robust sigmas from the median are treated as jumps); the best
log-likelihood wins. Jumps are weakly identified in short samples, so lam and sigma_j are noisy.

Drift: the reported `mu` is the sample drift mean(r) + var(r, ddof=1)/2 (project rule, so engines
differ by risk model, not drift); the MLE-implied drift is stored in history["mu_mle"].

Reference: R. C. Merton (1976), "Option pricing when underlying stock returns are discontinuous",
Journal of Financial Economics 3, 125-144.
"""
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
from scipy.optimize import minimize
from scipy.special import gammaln, logsumexp

from core.types import EngineResult, FitResult, ProgressFn, ppy_of
from engines._util import annualised, check_returns, log_paths_to_price, ppy_from_fit
from engines.rng import BLOCK, Streams

MAX_CHUNK_CELLS = 2_000_000
MAX_SIGMA_DAILY = 0.5
HIGH_SIGMA_DAILY = 0.1
K_TRUNC = 10
LAM_LO, LAM_HI = 1e-4, 0.5
SIGMA_LO = 1e-4
SIGMA_J_LO = 1e-4
_FITTED_EXTRAS = frozenset({"n_obs", "loglik", "jumps_per_year"})
_KS = np.arange(K_TRUNC + 1, dtype=float)
_LOG_KFACT = gammaln(_KS + 1.0)


def truncation_mass(lam: float, k_max: int = K_TRUNC) -> float:
    """P(N > k_max) for N ~ Poisson(lam): probability mass dropped by the mixture truncation."""
    from scipy.stats import poisson
    return float(poisson.sf(k_max, lam))


def _neg_loglik(r: np.ndarray, m: float, sigma: float, lam: float, mu_j: float, sigma_j: float) -> float:
    """-sum log f(r) for the truncated Merton mixture (decimal daily units)."""
    logw = -lam + _KS * np.log(lam) - _LOG_KFACT                       # (K+1,)
    var = sigma * sigma + _KS * sigma_j * sigma_j                      # (K+1,)
    mean = m + _KS * mu_j
    d = r[:, None] - mean[None, :]
    logp = logw[None, :] - 0.5 * (np.log(2.0 * np.pi * var)[None, :] + d * d / var[None, :])
    return -float(logsumexp(logp, axis=1).sum())


def _block_draw(streams: Streams, name: str, start: int, stop: int, cols: int, draw) -> np.ndarray:
    """Per-path draws for absolute path rows [start, stop), chunk-invariant (block-keyed)."""
    out = None
    for b in range(start // BLOCK, (stop - 1) // BLOCK + 1):
        blk = draw(streams.block_rng(name, b), (BLOCK, cols))
        if out is None:
            out = np.empty((stop - start, cols), dtype=blk.dtype)
        lo = b * BLOCK
        a, z = max(lo, start), min(lo + BLOCK, stop)
        out[a - start:z - start] = blk[a - lo:z - lo]
    return out


class Merton:
    """Merton jump-diffusion with daily parameters; see the module docstring."""

    name = "merton"
    param_keys = frozenset({"mu", "sigma", "lam", "mu_j", "sigma_j"})
    supports_antithetic = True       # diffusion normals only; jumps are not antithetic
    supports_qmc = False
    multi_asset = False
    min_obs = 250

    # ------------------------------------------------------------------ fit
    def fit(self, returns: pd.Series | pd.DataFrame) -> FitResult:
        if isinstance(returns, pd.DataFrame):
            raise ValueError("merton is single-asset: pass a Series of daily log returns")
        r = check_returns(returns, self.min_obs)
        n = int(r.size)
        scale = float(r.std(ddof=1))
        if not scale > 0:
            raise ValueError("returns have zero variance; cannot fit a jump-diffusion")
        x = r / scale                                                  # work in units of sample std

        # theta = (m, sigma, lam, mu_j, sigma_j), all in units of `scale` except lam
        bounds = [(-5.0, 5.0), (SIGMA_LO / scale, 10.0), (LAM_LO, LAM_HI),
                  (-20.0, 20.0), (SIGMA_J_LO / scale, 20.0)]

        def obj(th):
            return _neg_loglik(x, th[0], th[1], th[2], th[3], th[4]) / n

        starts = self._starts(x)
        best, best_val, any_success = None, np.inf, False
        for s0 in starts:
            s0 = np.array([np.clip(v, lo, hi) for v, (lo, hi) in zip(s0, bounds)])
            try:
                res = minimize(obj, s0, method="L-BFGS-B", bounds=bounds,
                               options={"maxiter": 500, "ftol": 1e-12, "gtol": 1e-8})
            except (FloatingPointError, ValueError):
                continue
            if np.isfinite(res.fun) and res.fun < best_val:
                best, best_val = res, float(res.fun)
        if best is None:
            raise ValueError("merton fit failed: optimiser returned no finite likelihood")

        m, sg, lam, mu_j, sig_j = best.x
        m, sg, mu_j, sig_j = m * scale, sg * scale, mu_j * scale, sig_j * scale
        lam = float(lam)
        kappa = float(np.exp(mu_j + 0.5 * sig_j ** 2) - 1.0)
        mu_mle = float(m + 0.5 * sg ** 2 + lam * kappa)
        # Drift comparability (CLAUDE.md): mu is the SAMPLE arithmetic drift, same for every engine;
        # the MLE-implied drift is kept in history["mu_mle"].
        mu = float(r.mean() + 0.5 * r.var(ddof=1))
        loglik = -best_val * n - n * np.log(scale)                     # undo the x = r/scale change of variable

        warnings: list[str] = []
        if not best.success:
            warnings.append(f"merton MLE did not fully converge: {best.message}")
        if lam <= LAM_LO * 1.001:
            warnings.append(f"fitted lam hit the lower bound {LAM_LO}: no jump component is identifiable")
        if lam >= LAM_HI * 0.999:
            warnings.append(f"fitted lam hit the upper bound {LAM_HI}: jumps and diffusion are not separable")
        ppy = ppy_of(returns)
        jpy = lam * ppy
        params = {
            "mu": mu, "sigma": float(sg), "lam": lam, "mu_j": float(mu_j), "sigma_j": float(sig_j),
            "n_obs": n, "loglik": float(loglik), "jumps_per_year": float(jpy),
        }
        history = {
            "mu_mle": mu_mle, "loglik": float(loglik), "n_obs": n, "jumps_per_year_252": float(lam * 252.0), "periods_per_year": ppy,
            "truncation_mass": truncation_mass(lam), "n_starts": len(starts),
            "converged": bool(best.success),
        }
        return FitResult(params=params, state=None, history=history, warnings=warnings)

    @staticmethod
    def _starts(x: np.ndarray) -> list[list[float]]:
        """Starting points in scaled units (x has unit sample std)."""
        med = float(np.median(x))
        mad = float(np.median(np.abs(x - med))) * 1.4826
        sig_rob = mad if mad > 0 else 1.0
        jump = np.abs(x - med) > 3.0 * sig_rob
        starts: list[list[float]] = []
        if jump.sum() >= 2:
            xj, xn = x[jump], x[~jump]
            lam0 = float(np.clip(jump.mean(), 2e-3, 0.3))
            sd_n = float(xn.std(ddof=1)) if xn.size > 2 else sig_rob
            sj0 = float(xj.std(ddof=1)) if xj.size > 2 else 2.0
            starts.append([float(xn.mean()), max(sd_n, 1e-3), lam0, float(xj.mean() - xn.mean()), max(sj0, 0.1)])
        for lam0, sj, mj in ((0.01, 3.0, 0.0), (0.05, 2.0, -0.5), (0.2, 1.0, 0.0), (0.02, 4.0, -1.0)):
            starts.append([med, 0.6 * sig_rob + 0.2, lam0, mj, sj])
        return starts

    # ------------------------------------------------------------------ validation
    def _validate(self, params: dict[str, Any]) -> tuple[float, float, float, float, float]:
        unknown = set(params) - self.param_keys - _FITTED_EXTRAS
        if unknown:
            raise ValueError(
                f"unknown merton params {sorted(unknown)}; allowed: {sorted(self.param_keys)}"
            )
        missing = self.param_keys - set(params)
        if missing:
            raise ValueError(f"missing merton params {sorted(missing)}")
        mu, sigma, lam, mu_j, sigma_j = (float(params[k]) for k in ("mu", "sigma", "lam", "mu_j", "sigma_j"))
        if not all(np.isfinite(v) for v in (mu, sigma, lam, mu_j, sigma_j)):
            raise ValueError("merton params must be finite")
        if sigma < 0:
            raise ValueError("sigma must be >= 0")
        if sigma >= MAX_SIGMA_DAILY:
            raise ValueError(
                f"sigma={sigma} per day is implausible: sigma looks annualised or in percent; "
                "pass DAILY decimal volatility (e.g. 0.012)"
            )
        if sigma_j < 0:
            raise ValueError("sigma_j must be >= 0")
        if not 0.0 <= lam <= 1.0:
            raise ValueError(
                f"lam={lam} must be in [0, 1]: it is the expected number of jumps per DAY, "
                "not per year (e.g. 5 jumps/year = 0.02)"
            )
        if abs(mu_j) > 5.0 or sigma_j > 5.0:
            raise ValueError("mu_j / sigma_j are log-jump sizes in decimals; |mu_j| and sigma_j must be <= 5")
        return mu, sigma, lam, mu_j, sigma_j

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
        mu, sigma, lam, mu_j, sigma_j = self._validate(params)
        if qmc:
            raise ValueError("merton does not support qmc (Poisson jump counts are not Sobol-mappable)")
        S0 = float(S0)
        if not (np.isfinite(S0) and S0 > 0):
            raise ValueError("S0 must be finite and > 0")
        if horizon < 1 or n_paths < 1:
            raise ValueError("horizon and n_paths must be >= 1")

        kappa = float(np.expm1(mu_j + 0.5 * sigma_j * sigma_j))
        if not np.isfinite(kappa):
            raise ValueError("jump parameters overflow: exp(mu_j + sigma_j^2/2) is not finite")
        drift = mu - 0.5 * sigma * sigma - lam * kappa

        streams = Streams(seed)
        chunks, warnings, n = streams.normal_chunks(
            "z", n_paths, horizon, antithetic, False, max_cells=MAX_CHUNK_CELLS
        )
        if antithetic:
            warnings.append("antithetic applies to the diffusion normals only; jumps are not antithetic")
        if sigma > HIGH_SIGMA_DAILY:
            warnings.append(
                f"sigma={sigma:.4g} daily ≈ {annualised(sigma, ppy_from_fit(fit)):.0%} annualised "
                "— unusually high; check units"
            )
        paths = np.empty((n, horizon + 1), dtype=np.float32)
        paths[:, 0] = S0
        jump_counts = np.zeros(n, dtype=np.int32)
        done, last_pct = 0, -100.0
        for rows, Z in chunks:
            a, b = rows.start, rows.stop
            Z *= sigma
            Z += drift
            if lam > 0.0:
                cnt = _block_draw(streams, "jn", a, b, horizon, lambda g, s: g.poisson(lam, s))
                jz = _block_draw(streams, "jz", a, b, horizon, lambda g, s: g.standard_normal(s))
                Z += cnt * mu_j
                jz *= np.sqrt(cnt) * sigma_j
                Z += jz
                jump_counts[a:b] = cnt.sum(axis=1, dtype=np.int64).astype(np.int32)
            paths[a:b, 1:] = log_paths_to_price(S0, Z, warnings)
            done += b - a
            pct = 100.0 * done / n
            if progress is not None and (pct - last_pct >= 2.0 or done == n):
                progress(pct, "simulating")
                last_pct = pct
        return EngineResult(
            paths=paths,
            params={"mu": mu, "sigma": sigma, "lam": lam, "mu_j": mu_j, "sigma_j": sigma_j},
            warnings=warnings,
            extra={"jump_counts": jump_counts},
        )
