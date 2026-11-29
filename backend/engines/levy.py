"""Exponential Levy engines: Variance Gamma (VG) and Normal Inverse Gaussian (NIG).

Both model DAILY log returns as normal variance-mean mixtures (Brownian motion run on a random
clock), S_t = S0 * exp(X_1 + ... + X_t) with i.i.d. increments X.

VG  (Madan, Carr & Chang 1998, "The Variance Gamma Process and Option Pricing")
    X = theta*G + sigma*sqrt(G)*Z + omega,   G ~ Gamma(shape=1/nu, scale=nu)  (E G = 1, Var G = nu)
    param_keys {mu, sigma, nu, theta}. Martingale correction so that E[exp(X)] = exp(mu):
    omega = mu + (1/nu) * ln(1 - theta*nu - sigma^2*nu/2), needs 1 - theta*nu - sigma^2*nu/2 > 0.
    Cumulants of the one-step increment (without omega), see Cont & Tankov (2004) ch. 4:
        c1 = theta,  c2 = sigma^2 + theta^2 nu,
        c3 = 2 theta^3 nu^2 + 3 sigma^2 theta nu,
        c4 = 3 sigma^4 nu + 12 sigma^2 theta^2 nu^2 + 6 theta^4 nu^3
    (skewness = c3/c2^1.5, excess kurtosis = c4/c2^2).
    Fit: method of moments (closed-form inversion of c2, c3, c4 below) followed by MLE of the VG
    density (Madan & Seneta 1990, Bessel-K form) with Nelder-Mead; MoM values are the fallback.

NIG (Barndorff-Nielsen 1997, "Normal Inverse Gaussian Distributions and Stochastic Volatility
     Modelling")
    X = m + beta*V + sqrt(V)*Z,  V ~ InverseGaussian(mean = delta/gamma, shape = delta^2),
    gamma = sqrt(alpha^2 - beta^2), |beta| < alpha, delta > 0.
    param_keys {mu, alpha, beta, delta}. Martingale: m = mu - delta*(gamma - sqrt(alpha^2-(beta+1)^2)),
    needs alpha > |beta + 1|. Var X = delta*alpha^2/gamma^3.
    Fit: scipy.stats.norminvgauss.fit on standardised returns, mapped to (alpha, beta, delta, m) =
    (a/scale, b/scale, scale, loc) (scipy's a = alpha*delta, b = beta*delta); the location is then
    shifted so the mean log return equals the sample mean (this fitted drift is stored in
    history["mu_fitted"]).

Fitted `mu` (project rule "drift comparability") is the SAMPLE drift mean(r) + var(r, ddof=1)/2,
identical across engines; the martingale shift (omega / m) is then computed from that mu at
simulation time, so E[exp(X)] = exp(mu) always holds.

Units: all parameters are PER TRADING DAY, in decimals (sigma, theta, delta ~ 1e-2; alpha ~ 1e1-1e2).
Drift convention (same as GBM): E[S_t] = S0 * exp(mu * t) with mu the ARITHMETIC daily drift.
Antithetic and QMC are not supported (the mixing variable is not a function of the normals alone).
"""
from __future__ import annotations

import warnings as _warnings
from typing import Any, Callable

import numpy as np
import pandas as pd
from scipy import optimize, stats
from scipy.special import gammaln, kve

from core.types import EngineResult, FitResult, ProgressFn, ppy_of
from engines._util import annualised, check_returns, log_paths_to_price, ppy_from_fit
from engines._arch import _single_thread
from engines.rng import BLOCK, Streams

MAX_CHUNK_CELLS = 2_000_000
MAX_STD_DAILY = 0.5
HIGH_STD_DAILY = 0.1
_FITTED_EXTRAS = frozenset({"n_obs", "loglik"})


# --------------------------------------------------------------------------- shared helpers
def _gap(alpha: float, beta: float, gamma: float) -> float:
    """gamma - sqrt(alpha^2 - (beta+1)^2), cancellation-free: the numerator is exactly -(2 beta + 1)
    so gap = (2 beta + 1) / (gamma + sqrt(alpha^2 - (beta+1)^2))."""
    return (2.0 * beta + 1.0) / (gamma + np.sqrt(alpha ** 2 - (beta + 1.0) ** 2))


def _block_draws(
    streams: Streams, name: str, start: int, stop: int, cols: int,
    draw: Callable[[np.random.Generator, tuple[int, int]], np.ndarray],
) -> np.ndarray:
    """Draws for paths [start, stop), chunk-invariant (block b of stream `name` has its own rng)."""
    out = np.empty((stop - start, cols))
    for b in range(start // BLOCK, (stop - 1) // BLOCK + 1):
        lo, hi = b * BLOCK, (b + 1) * BLOCK
        blk = draw(streams.block_rng(name, b), (BLOCK, cols))
        a, z = max(lo, start), min(hi, stop)
        out[a - start:z - start] = blk[a - lo:z - lo]
    return out


def _check_common(params: dict[str, Any], keys: frozenset[str], name: str) -> dict[str, float]:
    unknown = set(params) - keys - _FITTED_EXTRAS
    if unknown:
        raise ValueError(f"unknown {name} params {sorted(unknown)}; allowed: {sorted(keys)}")
    missing = keys - set(params)
    if missing:
        raise ValueError(f"missing {name} params {sorted(missing)}")
    vals = {k: float(params[k]) for k in keys}
    if not all(np.isfinite(v) for v in vals.values()):
        raise ValueError(f"{name} params must be finite")
    return vals


def _check_run_args(S0, horizon: int, n_paths: int, antithetic: bool, qmc: bool, name: str) -> float:
    if antithetic or qmc:
        raise ValueError(f"{name} does not support antithetic or qmc sampling")
    S0 = float(S0)
    if not (np.isfinite(S0) and S0 > 0):
        raise ValueError("S0 must be finite and > 0")
    if horizon < 1 or n_paths < 1:
        raise ValueError("horizon and n_paths must be >= 1")
    return S0


def _run(
    engine_name: str, params_used: dict[str, float], std: float, S0: float, horizon: int,
    n_paths: int, seed: int, increments: Callable[[Streams, int, int, np.ndarray], np.ndarray],
    progress: ProgressFn | None, ppy: int = 252,
) -> EngineResult:
    streams = Streams(seed)
    chunks, warnings, n = streams.normal_chunks("z", n_paths, horizon, False, False,
                                                max_cells=MAX_CHUNK_CELLS)
    if std > HIGH_STD_DAILY:
        warnings.append(f"{engine_name}: daily std {std:.4g} ≈ {annualised(std, ppy):.0%} "
                        "annualised — unusually high; check units")
    paths = np.empty((n, horizon + 1), dtype=np.float32)
    paths[:, 0] = S0
    done, last_pct = 0, -100.0
    for rows, Z in chunks:
        X = increments(streams, rows.start, rows.stop, Z)
        paths[rows, 1:] = log_paths_to_price(S0, X, warnings)
        done += Z.shape[0]
        pct = 100.0 * done / n
        if progress is not None and (pct - last_pct >= 2.0 or done == n):
            progress(pct, "simulating")
            last_pct = pct
    return EngineResult(paths=paths, params=dict(params_used), warnings=warnings)


# --------------------------------------------------------------------------- Variance Gamma
def vg_cumulants(sigma: float, nu: float, theta: float) -> tuple[float, float, float, float]:
    """(mean, variance, skewness, excess kurtosis) of the one-step VG increment (omega = 0)."""
    c2 = sigma ** 2 + theta ** 2 * nu
    c3 = 2 * theta ** 3 * nu ** 2 + 3 * sigma ** 2 * theta * nu
    c4 = 3 * sigma ** 4 * nu + 12 * sigma ** 2 * theta ** 2 * nu ** 2 + 6 * theta ** 4 * nu ** 3
    return theta, c2, c3 / c2 ** 1.5, c4 / c2 ** 2


def vg_mom(var: float, skew: float, exkurt: float) -> tuple[float, float, float]:
    """Closed-form-ish MoM inversion -> (sigma, nu, theta).

    With u = theta^2 nu (so sigma^2 = c2 - u) the cumulants collapse to
        c3^2 = u nu (3 c2 - u)^2,   c4 = 3 nu (c2^2 + 2 c2 u - u^2).
    Dividing eliminates nu: c3^2/c4 = u (3 c2 - u)^2 / (3 (c2^2 + 2 c2 u - u^2)), a function of u
    on [0, c2) solved by brentq; then nu = c4 / (3 (c2^2 + 2 c2 u - u^2)), theta = sign(skew)
    sqrt(u/nu)."""
    k = max(float(exkurt), 0.05)
    c3 = skew * var ** 1.5
    c4 = k * var ** 2
    R = c3 * c3 / c4
    v = var

    def f(u: float) -> float:
        return u * (3 * v - u) ** 2 / (3 * (v * v + 2 * v * u - u * u))

    hi = 0.999 * v
    if R <= 0 or abs(skew) < 1e-12:
        u = 0.0
    elif R >= f(hi):
        u = hi
    else:
        u = optimize.brentq(lambda x: f(x) - R, 0.0, hi)
    nu = c4 / (3 * (v * v + 2 * v * u - u * u))
    theta = float(np.sign(skew)) * np.sqrt(u / nu)
    return float(np.sqrt(v - u)), float(nu), float(theta)


def vg_logpdf(x: np.ndarray, sigma: float, nu: float, theta: float, c: float) -> np.ndarray:
    """log density of c + theta G + sigma sqrt(G) Z (Madan & Seneta 1990), stable via kve."""
    d = np.asarray(x, dtype=float) - c
    d = np.where(np.abs(d) < 1e-10 * sigma, 1e-10 * sigma, d)
    a = 2.0 * sigma ** 2 / nu + theta ** 2
    order = 1.0 / nu - 0.5
    z = np.sqrt(d * d * a) / sigma ** 2
    return (np.log(2.0) + theta * d / sigma ** 2 - np.log(nu) / nu - 0.5 * np.log(2 * np.pi)
            - np.log(sigma) - gammaln(1.0 / nu)
            + (0.5 / nu - 0.25) * np.log(d * d / a)
            + np.log(kve(order, z)) - z)


class VarianceGamma:
    """Variance Gamma log-return engine (see module docstring)."""

    name = "vg"
    param_keys = frozenset({"mu", "sigma", "nu", "theta"})
    supports_antithetic = False
    supports_qmc = False
    multi_asset = False
    min_obs = 500

    @staticmethod
    def _omega(mu: float, sigma: float, nu: float, theta: float) -> float:
        arg = 1.0 - theta * nu - 0.5 * sigma ** 2 * nu
        if not arg > 0:
            raise ValueError(
                f"VG martingale correction needs 1 - theta*nu - sigma^2*nu/2 > 0, got {arg:.4g}; "
                "theta/sigma/nu look too large (they are DAILY decimals, e.g. sigma=0.01)"
            )
        return mu + np.log(arg) / nu

    def fit(self, returns: pd.Series | pd.DataFrame) -> FitResult:
        if isinstance(returns, pd.DataFrame):
            raise ValueError("vg is single-asset: pass a Series of daily log returns")
        r = check_returns(returns, self.min_obs)
        warns: list[str] = []
        m_s, s_s = float(r.mean()), float(r.std(ddof=1))
        if s_s <= 0:
            raise ValueError("returns have zero variance")
        z = (r - m_s) / s_s
        skew, exk = float(stats.skew(z)), float(stats.kurtosis(z))
        sg, nu, th = vg_mom(1.0, skew, exk)          # standardised units (variance 1)
        c = -th                                       # mean zero => c + theta = 0
        method = "mom"
        try:
            def nll(p: np.ndarray) -> float:
                s, n_, t, c_ = np.exp(p[0]), np.exp(p[1]), p[2], p[3]
                if n_ > 50 or n_ < 1e-3:
                    return 1e12
                with np.errstate(all="ignore"):
                    ll = vg_logpdf(z, s, n_, t, c_)
                v = -float(np.sum(ll))
                return v if np.isfinite(v) else 1e12

            x0 = np.array([np.log(sg), np.log(nu), th, c])
            res = optimize.minimize(nll, x0, method="Nelder-Mead",
                                    options={"xatol": 1e-6, "fatol": 1e-8, "maxiter": 2000})
            sg2, nu2, th2, c2 = float(np.exp(res.x[0])), float(np.exp(res.x[1])), float(res.x[2]), float(res.x[3])
            if not (res.success and np.isfinite(res.fun) and res.fun < nll(x0) + 1e-9):
                raise RuntimeError(f"optimizer did not improve ({res.message})")
            sg, nu, th, c = sg2, nu2, th2, c2
            method = "mle"
        except Exception as exc:  # noqa: BLE001
            warns.append(f"VG MLE failed ({exc}); using method-of-moments estimates")
        # back to return units; match the sample mean log return, then derive arithmetic mu
        sigma, theta = sg * s_s, th * s_s
        omega = m_s - theta
        arg = 1.0 - theta * nu - 0.5 * sigma ** 2 * nu
        if arg > 0:
            mu_fitted = omega - np.log(arg) / nu
        else:
            warns.append("VG martingale-correction domain violated by the fit; "
                         "simulation will raise until sigma/nu/theta are overridden")
            mu_fitted = float("nan")
        mu = m_s + 0.5 * s_s ** 2          # project rule: mu is the SAMPLE drift
        ll = float(np.sum(vg_logpdf(r, sigma, nu, theta, omega)))
        _, c2v, sk_fit, ek_fit = vg_cumulants(sigma, nu, theta)
        params = {"mu": float(mu), "sigma": float(sigma), "nu": float(nu), "theta": float(theta),
                  "n_obs": int(r.size), "loglik": ll}
        history = {"method": method, "skew_fitted": float(sk_fit), "excess_kurtosis_fitted": float(ek_fit),
                   "skew_sample": skew, "excess_kurtosis_sample": exk, "loglik": ll,
                   "mu_fitted": None if not np.isfinite(mu_fitted) else float(mu_fitted),
                   "periods_per_year": ppy_of(returns)}
        return FitResult(params=params, state=None, history=history, warnings=warns)

    def simulate(self, fit: FitResult, S0, horizon: int, n_paths: int, seed: int,
                 antithetic: bool = False, qmc: bool = False,
                 progress: ProgressFn | None = None) -> EngineResult:
        params = fit.params if hasattr(fit, "params") else dict(fit)
        p = _check_common(params, self.param_keys, "vg")
        mu, sigma, nu, theta = p["mu"], p["sigma"], p["nu"], p["theta"]
        if sigma < 0 or nu <= 0:
            raise ValueError("vg needs sigma >= 0 and nu > 0")
        S0 = _check_run_args(S0, horizon, n_paths, antithetic, qmc, "vg")
        omega = self._omega(mu, sigma, nu, theta)
        std = float(np.sqrt(sigma ** 2 + theta ** 2 * nu))
        if std >= MAX_STD_DAILY:
            raise ValueError(
                f"VG daily std {std:.4g} is implausible: parameters look annualised or in percent; "
                "pass DAILY decimals (e.g. sigma=0.01)"
            )
        shape_k = 1.0 / nu

        def inc(streams: Streams, a: int, b: int, Z: np.ndarray) -> np.ndarray:
            G = _block_draws(streams, "g", a, b, Z.shape[1],
                             lambda g, sh: g.gamma(shape_k, nu, size=sh))
            X = np.sqrt(G)
            X *= Z
            X *= sigma
            G *= theta
            G += X
            G += omega
            return G

        return _run("vg", {"mu": mu, "sigma": sigma, "nu": nu, "theta": theta}, std, S0, horizon,
                    n_paths, seed, inc, progress, ppy_from_fit(fit))


# --------------------------------------------------------------------------- NIG
class NIG:
    """Normal Inverse Gaussian log-return engine (see module docstring)."""

    name = "nig"
    param_keys = frozenset({"mu", "alpha", "beta", "delta"})
    supports_antithetic = False
    supports_qmc = False
    multi_asset = False
    min_obs = 500

    @staticmethod
    def _check(alpha: float, beta: float, delta: float) -> float:
        if not (alpha > 0 and delta > 0):
            raise ValueError("nig needs alpha > 0 and delta > 0 (DAILY units: alpha ~ 10-100, delta ~ 0.01)")
        if not abs(beta) < alpha:
            raise ValueError(f"nig needs |beta| < alpha, got beta={beta:.4g}, alpha={alpha:.4g}")
        if not alpha > abs(beta + 1.0):
            raise ValueError(
                f"nig martingale correction needs alpha > |beta + 1|, got alpha={alpha:.4g}, "
                f"beta={beta:.4g}"
            )
        return float(np.sqrt(alpha ** 2 - beta ** 2))

    @staticmethod
    def _m(mu: float, alpha: float, beta: float, delta: float, gamma: float) -> float:
        return mu - delta * _gap(alpha, beta, gamma)

    def fit(self, returns: pd.Series | pd.DataFrame) -> FitResult:
        if isinstance(returns, pd.DataFrame):
            raise ValueError("nig is single-asset: pass a Series of daily log returns")
        r = check_returns(returns, self.min_obs)
        warns: list[str] = []
        m_s, s_s = float(r.mean()), float(r.std(ddof=1))
        if s_s <= 0:
            raise ValueError("returns have zero variance")
        z = (r - m_s) / s_s
        with _warnings.catch_warnings(), _single_thread():
            _warnings.simplefilter("ignore")
            a, b, loc, scale = stats.norminvgauss.fit(z)
        # standardised fit -> return units: x = s_s * y + m_s
        delta = float(scale) * s_s
        alpha, beta = float(a) / delta, float(b) / delta
        if not (np.isfinite(alpha) and np.isfinite(beta) and delta > 0 and abs(beta) < alpha):
            raise ValueError("NIG fit failed: scipy returned invalid parameters")
        gamma = float(np.sqrt(alpha ** 2 - beta ** 2))
        # shift location so that E[X] = sample mean log return
        m = m_s - delta * beta / gamma
        if alpha > abs(beta + 1.0):
            mu_fitted = m + delta * _gap(alpha, beta, gamma)
        else:
            warns.append("NIG martingale-correction domain violated by the fit; "
                         "simulation will raise until alpha/beta are overridden")
            mu_fitted = float("nan")
        mu = m_s + 0.5 * s_s ** 2          # project rule: mu is the SAMPLE drift
        ll = float(np.sum(stats.norminvgauss.logpdf(r, alpha * delta, beta * delta, loc=m, scale=delta)))
        sk = 3 * beta / (alpha * np.sqrt(delta * gamma))
        ek = 3 * (1 + 4 * beta ** 2 / alpha ** 2) / (delta * gamma)
        params = {"mu": float(mu), "alpha": alpha, "beta": beta, "delta": delta,
                  "n_obs": int(r.size), "loglik": ll}
        history = {"skew_fitted": float(sk), "excess_kurtosis_fitted": float(ek),
                   "skew_sample": float(stats.skew(r)), "excess_kurtosis_sample": float(stats.kurtosis(r)),
                   "loglik": ll,
                   "mu_fitted": None if not np.isfinite(mu_fitted) else float(mu_fitted),
                   "periods_per_year": ppy_of(returns)}
        return FitResult(params=params, state=None, history=history, warnings=warns)

    def simulate(self, fit: FitResult, S0, horizon: int, n_paths: int, seed: int,
                 antithetic: bool = False, qmc: bool = False,
                 progress: ProgressFn | None = None) -> EngineResult:
        params = fit.params if hasattr(fit, "params") else dict(fit)
        p = _check_common(params, self.param_keys, "nig")
        mu, alpha, beta, delta = p["mu"], p["alpha"], p["beta"], p["delta"]
        gamma = self._check(alpha, beta, delta)
        S0 = _check_run_args(S0, horizon, n_paths, antithetic, qmc, "nig")
        m = self._m(mu, alpha, beta, delta, gamma)
        std = float(np.sqrt(delta * alpha ** 2 / gamma ** 3))
        if std >= MAX_STD_DAILY:
            raise ValueError(
                f"NIG daily std {std:.4g} is implausible: parameters look annualised or in percent; "
                "pass DAILY decimals (alpha ~ 10-100, delta ~ 0.01)"
            )
        v_mean, v_shape = delta / gamma, delta ** 2

        def inc(streams: Streams, a: int, b: int, Z: np.ndarray) -> np.ndarray:
            V = _block_draws(streams, "v", a, b, Z.shape[1],
                             lambda g, sh: g.wald(v_mean, v_shape, size=sh))
            X = np.sqrt(V)
            X *= Z
            V *= beta
            X += V
            X += m
            return X

        return _run("nig", {"mu": mu, "alpha": alpha, "beta": beta, "delta": delta}, std, S0,
                    horizon, n_paths, seed, inc, progress, ppy_from_fit(fit))
