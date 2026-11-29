"""Heston (1993) stochastic-volatility engine, Andersen (2008) QE variance scheme.

Model (DAILY units, dt = 1 trading step)
    dS/S = mu dt + sqrt(v) dW1
    dv   = kappa (theta - v) dt + xi sqrt(v) dW2,     corr(dW1, dW2) = rho

Units: `theta` and `v0` are DAILY VARIANCES (e.g. 0.012**2 = 1.44e-4), `kappa` is per day,
`xi` is the daily vol-of-variance (the noise of dv per day is xi*sqrt(v)*Z). Conversion from annualised parameters (T in years, 252 days):
    kappa_d = kappa_a/252, theta_d = theta_a/252, v0_d = v0_a/252, mu_d = mu_a/252,
    xi_d = xi_a/252   (noise of dv_d = dv_a/252 is xi_a sqrt(v_a) sqrt(1/252)/252 Z
                        = (xi_a/252) sqrt(v_d) Z), rho unchanged.
The Feller ratio 2*kappa*theta/xi^2 is invariant under this scaling.

Simulation: per day `substeps` (default 4) sub-steps of size h = 1/substeps.
  * v: Andersen's Quadratic-Exponential scheme (psi_c = 1.5): moment-matched to the exact
    non-central chi-square transition; stays >= 0 (the exponential branch has a point mass at 0).
  * log S: Andersen's central discretisation of the integrated variance
    (gamma1 = gamma2 = 0.5):
      ln S' = ln S + mu h + K0 + K1 v + K2 v' + sqrt(K3 v + K4 v') Z
    with K1 = gamma1 h (kappa rho/xi - 1/2) - rho/xi, K2 = gamma2 h (kappa rho/xi - 1/2) + rho/xi,
    K3 = gamma1 h (1 - rho^2), K4 = gamma2 h (1 - rho^2).
    K0 is replaced by Andersen's martingale correction K0* = -ln M - (K1 + K3/2) v, where
    M = E[exp(A v')|v], A = K2 + K4/2 (closed form in each QE branch), so that
    E[S'/S | v] = exp(mu h) EXACTLY per sub-step. Hence E[S_t] = S0 exp(mu t) with mu the
    ARITHMETIC daily drift (same convention as GBM), independent of the discretisation.
  * Antithetic variates flip both Gaussian streams' signs (v and price); QMC unsupported.

Fit (cheap and APPROXIMATE, not maximum likelihood): variance proxy = 21-day rolling mean of
r^2 (overlapping windows); AR(1) regression of v_{t+1}-v_t on v_t gives kappa (= -slope) and
theta (= intercept/kappa); xi from residual std / sqrt(v_t); rho = corr(r_t, v_t - v_{t-1});
v0 = last proxy value; all clipped to sane bounds (recorded in history). Overlapping rolling
windows smooth the proxy, so kappa, xi and |rho| are biased low: treat as starting values.

Reference: Heston, S. (1993) Rev. Financial Studies 6(2); Andersen, L. (2008) "Simple and
efficient simulation of the Heston stochastic volatility model", J. Computational Finance 11(3).
"""
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
from scipy.special import ndtr

from core.types import EngineResult, FitResult, ProgressFn, ppy_of
from engines._util import CONSTANT_WARNING, check_returns, is_near_constant, log_paths_to_price
from engines.rng import Streams

MAX_CHUNK_CELLS = 2_000_000
PSI_C = 1.5
MAX_SQRT_THETA = 0.5
ROLL = 21
_FITTED_EXTRAS = frozenset({"n_obs"})
FELLER_WARNING = "Feller condition violated (2κθ < ξ²): variance can touch 0; QE scheme handles it"

# clip bounds for fit (daily units)
_BOUNDS = {
    "kappa": (1e-3, 0.5),
    "theta": (1e-6, 1e-2),
    "xi": (1e-5, 2e-2),
    "rho": (-0.95, 0.95),
    "v0": (1e-8, 1e-2),
}


class Heston:
    name = "heston"
    param_keys = frozenset({"mu", "kappa", "theta", "xi", "rho", "v0"})
    supports_antithetic = True
    supports_qmc = False
    multi_asset = False
    min_obs = 500

    def __init__(self, substeps: int = 4):
        substeps = int(substeps)
        if substeps < 1:
            raise ValueError("substeps must be >= 1")
        self.substeps = substeps

    # ------------------------------------------------------------------ fit
    def fit(self, returns: pd.Series | pd.DataFrame) -> FitResult:
        if isinstance(returns, pd.DataFrame):
            raise ValueError("heston is single-asset: pass a Series of daily log returns")
        r = check_returns(returns, self.min_obs)
        n = r.size
        r2 = r * r
        c = np.concatenate([[0.0], np.cumsum(r2)])
        v = (c[ROLL:] - c[:-ROLL]) / ROLL          # v[j] = mean r^2 over r[j : j+ROLL]
        rj = r[ROLL - 1:]                           # return at the END of each window
        vt, vn = v[:-1], v[1:]
        dv = vn - vt
        warns = ["heston fit is approximate (rolling realised-variance AR(1) proxy, not MLE); "
                 "treat parameters as starting values"]
        clipped: list[str] = []
        if is_near_constant(r):
            warns.append(f"heston: {CONSTANT_WARNING}")

        x = vt - vt.mean()
        sxx = float(x @ x)
        slope = float(x @ (dv - dv.mean())) / sxx if sxx > 0 else 0.0
        intercept = float(dv.mean() - slope * vt.mean())
        kappa = -slope
        theta = intercept / kappa if kappa > 1e-12 else float(vt.mean())
        resid = dv - (intercept + slope * vt)
        ok = vt > 0
        xi = float(np.std(resid[ok] / np.sqrt(vt[ok]), ddof=1)) if ok.sum() > 2 else 0.0
        rho = float(np.corrcoef(rj[1:], dv)[0, 1]) if dv.std() > 0 and rj[1:].std() > 0 else 0.0
        raw = {"kappa": kappa, "theta": theta, "xi": xi, "rho": rho, "v0": float(v[-1])}
        fitted: dict[str, float] = {}
        for k, val in raw.items():
            lo, hi = _BOUNDS[k]
            if not np.isfinite(val):
                val = float(np.clip(0.0, lo, hi)) if k == "rho" else float(np.sqrt(lo * hi))
                clipped.append(k)
            cv = float(min(max(val, lo), hi))
            if cv != val:
                clipped.append(k)
            fitted[k] = cv
        if clipped:
            warns.append(f"fit clipped to sane bounds: {sorted(set(clipped))}")
        # arithmetic drift: mean log return + half the average variance
        mu = float(r.mean() + 0.5 * r.var(ddof=1))
        params = {"mu": mu, **fitted, "n_obs": int(n)}
        feller_ok = bool(2 * fitted["kappa"] * fitted["theta"] >= fitted["xi"] ** 2)
        if not feller_ok:
            warns.append(FELLER_WARNING)
        history = {
            "feller_ok": feller_ok,
            "half_life_days": float(np.log(2.0) / fitted["kappa"]),
            "long_run_vol_ann_252": float(np.sqrt(fitted["theta"] * 252.0)),   # fixed 252 basis, kept
            "long_run_vol_ann": float(np.sqrt(fitted["theta"] * ppy_of(returns))),
            "periods_per_year": ppy_of(returns),
            "clipped": sorted(set(clipped)),
            "raw_estimates": {k: (float(v_) if np.isfinite(v_) else None) for k, v_ in raw.items()},
            "variance_proxy": f"{ROLL}-day rolling mean of r^2",
        }
        return FitResult(params=params, state=None, history=history, warnings=warns)

    # ------------------------------------------------------------------ validation
    def _validate(self, params: dict[str, Any]) -> dict[str, float]:
        unknown = set(params) - self.param_keys - _FITTED_EXTRAS
        if unknown:
            raise ValueError(
                f"unknown heston params {sorted(unknown)}; allowed: {sorted(self.param_keys)}"
            )
        missing = self.param_keys - set(params)
        if missing:
            raise ValueError(f"missing heston params {sorted(missing)}")
        p = {k: float(params[k]) for k in self.param_keys}
        if not all(np.isfinite(v) for v in p.values()):
            raise ValueError("heston params must be finite")
        if p["kappa"] <= 0:
            raise ValueError("kappa must be > 0 (per day)")
        if p["theta"] <= 0:
            raise ValueError("theta must be > 0 (DAILY variance, e.g. 1.44e-4)")
        if p["xi"] <= 0:
            raise ValueError("xi must be > 0 (daily units)")
        if not (-1.0 < p["rho"] < 1.0):
            raise ValueError("rho must be in (-1, 1)")
        if p["v0"] < 0:
            raise ValueError("v0 must be >= 0 (DAILY variance)")
        if np.sqrt(p["theta"]) >= MAX_SQRT_THETA:
            raise ValueError(
                f"theta={p['theta']} implies daily vol {np.sqrt(p['theta']):.3g} >= 0.5: theta looks "
                "annualised or a volatility; pass the DAILY VARIANCE (e.g. 0.012**2)"
            )
        return p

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
        p = self._validate(params)
        if qmc:
            raise ValueError("heston does not support qmc (sequential QE scheme needs mixed branches)")
        S0 = float(S0)
        if not (np.isfinite(S0) and S0 > 0):
            raise ValueError("S0 must be finite and > 0")
        if horizon < 1 or n_paths < 1:
            raise ValueError("horizon and n_paths must be >= 1")
        mu, kappa, theta, xi, rho, v0 = (p[k] for k in ("mu", "kappa", "theta", "xi", "rho", "v0"))
        m = self.substeps
        h = 1.0 / m
        warnings: list[str] = []
        if 2 * kappa * theta < xi * xi:
            warnings.append(FELLER_WARNING)

        # per-sub-step constants
        e = np.exp(-kappa * h)
        c0 = theta * (1.0 - e)
        sa = xi * xi * e * (1.0 - e) / kappa
        sb = theta * xi * xi * (1.0 - e) ** 2 / (2.0 * kappa)
        kr = kappa * rho / xi - 0.5
        K1 = 0.5 * h * kr - rho / xi
        K2 = 0.5 * h * kr + rho / xi
        K3 = 0.5 * h * (1.0 - rho * rho)
        K4 = K3
        A = K2 + 0.5 * K4
        mu_h = mu * h

        cols = horizon * m
        st = Streams(seed)
        it_v, w1, n = st.normal_chunks("zv", n_paths, cols, antithetic, False, max_cells=MAX_CHUNK_CELLS)
        it_s, _, _ = st.normal_chunks("zs", n_paths, cols, antithetic, False, max_cells=MAX_CHUNK_CELLS)
        warnings.extend(w1)

        paths = np.empty((n, horizon + 1), dtype=np.float32)
        paths[:, 0] = S0
        vpaths = np.empty((n, horizon + 1), dtype=np.float32)
        vpaths[:, 0] = v0
        done, last_pct = 0, -100.0
        for (rows, Zv), (rows2, Zs) in zip(it_v, it_s):
            assert rows == rows2
            Zv = np.ascontiguousarray(Zv.T)
            Zs = np.ascontiguousarray(Zs.T)
            nr = Zv.shape[1]
            v = np.full(nr, v0)
            inc = np.empty((nr, horizon))
            for d in range(horizon):
                acc = np.zeros(nr)
                for j in range(m):
                    k = d * m + j
                    v_new, lnM = _qe_step(v, Zv[k], e, c0, sa, sb, A)
                    acc += mu_h - lnM - 0.5 * K3 * v + K2 * v_new
                    acc += np.sqrt(np.maximum(K3 * v + K4 * v_new, 0.0)) * Zs[k]
                    v = v_new
                inc[:, d] = acc
                vpaths[rows, d + 1] = v
            # K1 enters only through the martingale-corrected K0*; K1 v cancels (see docstring)
            paths[rows, 1:] = log_paths_to_price(S0, inc, warnings)
            done += nr
            pct = 100.0 * done / n
            if progress is not None and (pct - last_pct >= 2.0 or done == n):
                progress(pct, "simulating")
                last_pct = pct
        return EngineResult(
            paths=paths,
            params={"mu": mu, "kappa": kappa, "theta": theta, "xi": xi, "rho": rho, "v0": v0},
            warnings=warnings,
            extra={"variance_paths": vpaths},
        )


def _qe_step(v, z, e, c0, sa, sb, A):
    """One QE variance step. Returns (v', ln M) with M = E[exp(A v') | v]."""
    mm = c0 + e * v
    s2 = sa * v + sb
    psi = s2 / (mm * mm)
    quad = psi <= PSI_C
    if quad.all():
        return _quad(mm, psi, z, A)
    if not quad.any():
        return _expo(mm, psi, z, A)
    v_new = np.empty_like(v)
    lnM = np.empty_like(v)
    v_new[quad], lnM[quad] = _quad(mm[quad], psi[quad], z[quad], A)
    q = ~quad
    v_new[q], lnM[q] = _expo(mm[q], psi[q], z[q], A)
    return v_new, lnM


def _quad(mm, psi, z, A):
    iq = 2.0 / np.maximum(psi, 1e-12)
    b2 = iq - 1.0 + np.sqrt(iq * (iq - 1.0))
    a = mm / (1.0 + b2)
    vn = a * (np.sqrt(b2) + z) ** 2
    Ae = np.minimum(A, 0.999 / (2.0 * a))
    den = 1.0 - 2.0 * Ae * a
    lnM = Ae * b2 * a / den - 0.5 * np.log(den)
    return vn, lnM


def _expo(mm, psi, z, A):
    p = (psi - 1.0) / (psi + 1.0)
    beta = (1.0 - p) / mm
    omu = ndtr(-z)                                   # 1 - U
    vn = np.log((1.0 - p) / np.maximum(omu, 1e-300)) / beta
    vn = np.where(omu >= 1.0 - p, 0.0, np.maximum(vn, 0.0))
    Ae = np.minimum(A, 0.999 * beta)
    lnM = np.log(p + beta * (1.0 - p) / (beta - Ae))
    return vn, lnM
