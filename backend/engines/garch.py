"""GARCH(1,1), GJR-GARCH(1,1) and EGARCH(1,1) with Student-t innovations.

Model (DAILY units, decimals), r_t = log(S_t / S_{t-1}):

    r_t   = mu - s2_t / 2 + eps_t,   eps_t = sqrt(s2_t) * z_t,   z_t ~ unit-variance Student-t(nu)
    GARCH : s2_{t+1} = omega + alpha eps_t^2 + beta s2_t
    GJR   : s2_{t+1} = omega + (alpha + gamma 1[eps_t<0]) eps_t^2 + beta s2_t
    EGARCH: ln s2_{t+1} = omega + alpha (|z_t| - sqrt(2/pi)) + gamma z_t + beta ln s2_t

(EGARCH uses arch's parametrisation; omega is on ln-variance, gamma < 0 means leverage.)

Fitting: quasi-maximum likelihood through `arch` (see engines/_arch.py, which rescales x100 and
converts back to decimals). arch supplies omega, alpha, beta, gamma, nu and the variance path only.
Its Student-t constant-mean location is NOT the mean under fat tails, so the engine's `mu` is the
sample ARITHMETIC daily drift mu = mean(r) + var(r, ddof=1)/2 (same as GBM); arch's location is
kept in history["mu_arch_location"] and last_resid = r_T - mean(r).

Drift convention: E[S_t] = S0 exp(mu t) is enforced with the per-step correction -s2_t/2, using
each PATH'S OWN conditional variance, so E[exp(r_t) | F_{t-1}] = exp(mu) holds step by step
exactly for normal innovations. For Student-t innovations the MGF is infinite, so E[S_t] is
formally infinite and the correction is the Gaussian one (sample means of S_t are tail-dominated;
use medians/quantiles). Median growth is mu - E[s2]/2 per step.

Simulation: own vectorised recursion across paths (loop over time, chunked over paths),
starting from s2_{T+1} computed from `last_var` and `last_resid` stored in params (so
params-only works; the opaque state is not needed). `variance_paths` is DAILY conditional
variance float32: column 0 = last_var (variance at the final observation), column t = s2_t, the
variance of step t's return. Innovations: z = N * sqrt((nu-2)/W), W ~ chi2(nu) (unit-variance
t); nu = inf/None -> normal. Antithetic pairs reuse the same W and flip N (the t law is
symmetric). QMC is not supported (recursion is path dependent and the chi2 mixing is not
Sobol-friendly). EGARCH ln-variance is clipped at ln(4) (daily sd 200%) only to prevent overflow.

Stationarity: GARCH alpha+beta<1; GJR alpha+beta+gamma/2<1; EGARCH |beta|<1, else ValueError.

Reference: Bollerslev (1986) J. Econometrics 31; Glosten, Jagannathan & Runkle (1993) J. Finance
48; Nelson (1991) Econometrica 59; Bollerslev (1987) Rev. Econ. Stat. 69 (t innovations).
"""
from __future__ import annotations

import math
import warnings as _warnings
from typing import Any

import numpy as np
import pandas as pd

from core.types import EngineResult, FitResult, ProgressFn, ppy_of
from engines._arch import fit_arch
from engines._util import VAR_CAP_DAILY, VAR_CAP_WARNING, check_returns, log_paths_to_price
from engines.rng import BLOCK, Streams

MAX_CHUNK_CELLS = 2_000_000
MAX_SIGMA_DAILY = 0.5
PERSISTENCE_WARN = 0.995
BOUNDARY_PERSISTENCE = 0.9999
MIN_OMEGA = 1e-12
_LN_VAR_MAX = math.log(4.0)
_SQRT_2_OVER_PI = math.sqrt(2.0 / math.pi)
_FITTED_EXTRAS = frozenset({"n_obs", "persistence", "loglik", "last_var", "last_resid"})


HEAVY_NU = 4.0


def _sig10(x: float) -> float:
    return float(f"{float(x):.10g}")


def _heavy_msg(nu: float) -> str:
    return (f"Student-t ν={nu:.3g} < 4: extremely heavy tails — mean-based stats (expected return, "
            "mean terminal) are unreliable; use median and quantiles")


def _chi2_block(streams: Streams, nu: float, start: int, stop: int, cols: int) -> np.ndarray:
    """chi2(nu) draws for paths [start, stop), chunk-size invariant (block_rng per 512-path block)."""
    out = np.empty((stop - start, cols))
    for b in range(start // BLOCK, (stop - 1) // BLOCK + 1):
        lo, hi = b * BLOCK, (b + 1) * BLOCK
        blk = streams.block_rng("w", b).chisquare(nu, (BLOCK, cols))
        a, z = max(lo, start), min(hi, stop)
        out[a - start:z - start] = blk[a - lo:z - lo]
    return out


class _GarchBase:
    name = "garch"
    vol = "GARCH"
    param_keys = frozenset({"mu", "omega", "alpha", "beta", "nu"})
    supports_antithetic = True
    supports_qmc = False
    multi_asset = False
    min_obs = 500

    # ------------------------------------------------------------------ helpers
    def _persistence(self, p: dict[str, float]) -> float:
        if self.vol == "GJR":
            return p["alpha"] + p["beta"] + 0.5 * p["gamma"]
        if self.vol == "EGARCH":
            return abs(p["beta"])
        return p["alpha"] + p["beta"]

    def _uncond_var(self, p: dict[str, float]) -> float | None:
        """Closed-form unconditional variance (GARCH/GJR); None for EGARCH."""
        if self.vol == "EGARCH":
            return None
        return p["omega"] / (1.0 - self._persistence(p))

    def _next_var(self, p: dict[str, float], var: float, resid: float) -> float:
        if self.vol == "EGARCH":
            z = resid / math.sqrt(var)
            lv = (p["omega"] + p["alpha"] * (abs(z) - _SQRT_2_OVER_PI) + p["gamma"] * z
                  + p["beta"] * math.log(var))
            return math.exp(min(lv, _LN_VAR_MAX))
        g = p["gamma"] if self.vol == "GJR" else 0.0
        return p["omega"] + (p["alpha"] + (g if resid < 0 else 0.0)) * resid * resid + p["beta"] * var

    # ------------------------------------------------------------------ fit
    def _degenerate(self, af) -> str:
        """Reason string if arch's estimates are unusable (non-finite, absurd last variance, or
        EGARCH shock coefficients far outside any plausible range); '' if fine."""
        vals = list(af.params.values()) + [af.last_var, af.last_resid]
        if not all(np.isfinite(v) for v in vals):
            return "non-finite parameters"
        if not (0.0 < af.last_var < MAX_SIGMA_DAILY ** 2):
            return f"last conditional variance {af.last_var:.3g}"
        if self.vol == "EGARCH" and max(abs(af.params["alpha"]), abs(af.params["gamma"])) > 5.0:
            return f"|alpha|,|gamma| = {abs(af.params['alpha']):.3g},{abs(af.params['gamma']):.3g}"
        return ""

    def fit(self, returns: pd.Series | pd.DataFrame) -> FitResult:
        if isinstance(returns, pd.DataFrame):
            raise ValueError(f"{self.name} is single-asset: pass a Series of daily log returns")
        r = check_returns(returns, self.min_obs)
        af = fit_arch(r, self.vol, "t")
        warns = list(af.notes)
        if self._degenerate(af):
            # e.g. EGARCH on near-iid data: arch returns |alpha| in the hundreds and a last
            # variance >> 1. Retry once from moment-based start values; if still degenerate, fail
            # loudly rather than hand simulate() parameters it must reject.
            warns.append(f"{self.name}: degenerate first fit ({self._degenerate(af)}); "
                         "refitted from fallback start values")
            try:
                af2 = fit_arch(r, self.vol, "t", fallback_start=True)
            except Exception as exc:  # noqa: BLE001
                raise ValueError(f"{self.name}: degenerate fit on this window and refit failed: {exc}") from exc
            if self._degenerate(af2):
                raise ValueError(f"{self.name}: degenerate fit on this window ({self._degenerate(af2)}); "
                                 "series looks too close to i.i.d. for this model")
            af = af2
            warns.extend(af.notes)
        if not af.converged:
            warns.append(f"{self.name}: optimiser did not fully converge; parameters may be unreliable")
        # Round arch's estimates to 10 significant digits: the optimiser is not bit-reproducible
        # across BLAS thread counts (differences ~1e-7 in EGARCH omega); this makes fits
        # reproducible in practice.
        a = {k: _sig10(v) for k, v in af.params.items()}
        af.last_var = _sig10(af.last_var)
        af.loglik = _sig10(af.loglik)
        # Drift comparability: arch's Student-t constant-mean LOCATION is not the mean under fat
        # tails, so mu is the sample arithmetic drift mean(r) + var(r, ddof=1)/2 (as GBM). arch is
        # kept for omega, alpha, beta, gamma, nu and the variance path; the last residual is
        # measured from the sample mean.
        r_mean = float(r.mean())
        mu_arith = r_mean + 0.5 * float(r.var(ddof=1))
        last_resid = float(r[-1]) - r_mean
        params: dict[str, Any] = {
            "mu": mu_arith, "omega": a["omega"], "alpha": a["alpha"], "beta": a["beta"],
            "nu": a["nu"],
        }
        if self.vol != "GARCH":
            params["gamma"] = a["gamma"]
        # Project onto the region simulate() accepts (arch's parameter space can leave it, and
        # rounding can push a boundary value across): omega > 0, alpha, beta >= 0 and, for GJR,
        # alpha + gamma >= 0 (gamma = -alpha + 1e-8 keeps the variance positive).
        if self.vol != "EGARCH":
            orig = dict(a)
            a["omega"] = max(a["omega"], MIN_OMEGA)
            a["alpha"], a["beta"] = max(a["alpha"], 0.0), max(a["beta"], 0.0)
            if self.vol == "GJR" and a["alpha"] + a["gamma"] < 0.0:
                a["gamma"] = -a["alpha"] + 1e-8
            changed = {k: (orig[k], a[k]) for k in ("omega", "alpha", "beta", "gamma")
                       if k in a and a[k] != orig[k]}
            if changed:
                warns.append(f"{self.name}: fitted parameters outside the valid region were projected "
                             f"(original -> used): {changed}")
            params.update({k: a[k] for k in ("omega", "alpha", "beta", "gamma") if k in params})
        pers = self._persistence(a)
        if pers >= BOUNDARY_PERSISTENCE:
            # IGARCH-type boundary solution (common for crypto): shrink the persistence-carrying
            # coefficients proportionally so the fitted model is simulable. Persistence is linear
            # in (alpha, beta, gamma) for GARCH/GJR and equals |beta| for EGARCH.
            k = BOUNDARY_PERSISTENCE / pers
            if self.vol == "EGARCH":
                a["beta"] = math.copysign(BOUNDARY_PERSISTENCE, a["beta"])
            else:
                for key in ("alpha", "beta", "gamma"):
                    a[key] *= k
            params.update({key: a[key] for key in ("alpha", "beta", "gamma") if key in params})
            warns.append(f"{self.name}: fit hit the unit-root boundary (persistence {pers:.6f}); "
                         f"coefficients shrunk to persistence {BOUNDARY_PERSISTENCE}; "
                         "long-run variance is then very sensitive/unreliable")
            pers = self._persistence(a)
        if pers > PERSISTENCE_WARN:
            warns.append(f"{self.name}: persistence {pers:.4f} > {PERSISTENCE_WARN} (near unit root)")
        if a["nu"] < HEAVY_NU:
            warns.append(_heavy_msg(a["nu"]))
        params.update({
            "n_obs": int(r.size), "persistence": pers, "loglik": af.loglik,
            "last_var": af.last_var, "last_resid": last_resid,
        })
        uv = self._uncond_var(a) if pers < 1.0 else None
        lr_var = uv if uv is not None else float(af.cond_var.mean())
        history = {
            "persistence": pers,
            "half_life_days": (math.log(0.5) / math.log(pers)) if 0 < pers < 1 else None,
            "long_run_vol_daily": math.sqrt(lr_var),
            "long_run_vol_annualised_252": math.sqrt(lr_var * 252.0),   # fixed 252 basis, kept
            "long_run_vol_annualised": math.sqrt(lr_var * ppy_of(returns)),
            "periods_per_year": ppy_of(returns),
            "long_run_basis": "closed form" if uv is not None else "mean fitted conditional variance",
            "loglik": af.loglik,
            "converged": bool(af.converged),
            "mu_arch_location": a["mu"],
        }
        return FitResult(params=params, state={"std_resid": af.std_resid}, history=history, warnings=warns)

    # ------------------------------------------------------------------ validation
    def _validate(self, params: dict[str, Any]) -> tuple[dict[str, float], list[str]]:
        known = self.param_keys | _FITTED_EXTRAS | ({"gamma"} if self.vol != "GARCH" else set())
        unknown = set(params) - known
        if unknown:
            raise ValueError(f"unknown {self.name} params {sorted(unknown)}; allowed: {sorted(known)}")
        need = set(self.param_keys) | ({"gamma"} if self.vol != "GARCH" else set())
        missing = need - set(params)
        if missing:
            raise ValueError(f"missing {self.name} params {sorted(missing)}")
        p: dict[str, float] = {}
        for k in need - {"nu"}:
            p[k] = float(params[k])
            if not np.isfinite(p[k]):
                raise ValueError(f"{k} must be finite")
        nu = params["nu"]
        p["nu"] = math.inf if nu is None else float(nu)
        if not p["nu"] > 2.0:
            raise ValueError(f"nu must be > 2 (unit-variance Student-t), got {nu}; use None/inf for normal")
        warns: list[str] = []
        if p["nu"] < HEAVY_NU:
            warns.append(_heavy_msg(p["nu"]))
        if self.vol != "EGARCH":
            if p["omega"] <= 0:
                raise ValueError("omega must be > 0 (DAILY variance units, e.g. 1e-6)")
            if p["alpha"] < 0 or p["beta"] < 0:
                raise ValueError("alpha and beta must be >= 0")
            if self.vol == "GJR" and p["alpha"] + p["gamma"] < 0:
                raise ValueError("alpha + gamma must be >= 0 for a positive variance")
        pers = self._persistence(p)
        if pers >= 1.0:
            raise ValueError(f"non-stationary: persistence {pers:.4f} ≥ 1")
        if pers > PERSISTENCE_WARN:
            warns.append(f"{self.name}: persistence {pers:.4f} > {PERSISTENCE_WARN} (near unit root)")
        # starting state
        lv, lr = params.get("last_var"), params.get("last_resid")
        if lv is None or lr is None:
            uv = self._uncond_var(p)
            p["last_var"] = uv if uv is not None else math.exp(p["omega"] / (1.0 - p["beta"]))
            p["last_resid"] = 0.0
            warns.append("last_var/last_resid absent: starting from the unconditional variance")
        else:
            p["last_var"], p["last_resid"] = float(lv), float(lr)
        if not (np.isfinite(p["last_var"]) and p["last_var"] > 0 and np.isfinite(p["last_resid"])):
            raise ValueError("last_var must be > 0 and last_resid finite (DAILY decimal units)")
        if math.sqrt(p["last_var"]) >= MAX_SIGMA_DAILY:
            raise ValueError("last_var implies daily vol >= 50%: variance looks percent-scaled; use decimals")
        return p, warns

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
        if qmc:
            raise ValueError(f"{self.name} does not support qmc (path-dependent variance recursion)")
        params = fit.params if hasattr(fit, "params") else dict(fit)
        p, warns = self._validate(params)
        S0 = float(S0)
        if not (np.isfinite(S0) and S0 > 0):
            raise ValueError("S0 must be finite and > 0")
        if horizon < 1 or n_paths < 1:
            raise ValueError("horizon and n_paths must be >= 1")

        streams = Streams(seed)
        chunks, nwarns, n = streams.normal_chunks(
            "z", n_paths, horizon, antithetic, False, max_cells=MAX_CHUNK_CELLS
        )
        warns.extend(nwarns)
        nu, mu = p["nu"], p["mu"]
        omega, alpha, beta = p["omega"], p["alpha"], p["beta"]
        gamma = p.get("gamma", 0.0)
        egarch = self.vol == "EGARCH"
        var1 = self._next_var(p, p["last_var"], p["last_resid"])
        half = (n + 1) // 2
        t_scale = (nu - 2.0) if math.isfinite(nu) else None

        paths = np.empty((n, horizon + 1), dtype=np.float32)
        paths[:, 0] = S0
        vpaths = np.empty((n, horizon + 1), dtype=np.float32)
        vpaths[:, 0] = p["last_var"]
        done, last_pct = 0, -100.0
        for rows, Z in chunks:
            R = Z.shape[0]
            if t_scale is not None:
                src = rows.start - half if (antithetic and rows.start >= half) else rows.start
                W = _chi2_block(streams, nu, src, src + R, horizon)
                np.divide(t_scale, W, out=W)
                np.sqrt(W, out=W)
                Z *= W
                del W
            ZT = np.ascontiguousarray(Z.T)           # (horizon, R): contiguous per step
            V = np.empty((horizon, R))
            var = np.full(R, var1)
            lnv = np.log(var) if egarch else None
            for t in range(horizon):
                V[t] = var
                sd = np.sqrt(var)
                z = ZT[t].copy()                      # ZT[t] is overwritten below
                eps = sd * z
                ZT[t] = mu - 0.5 * var + eps          # log increment, in place
                if egarch:
                    lnv = omega + alpha * (np.abs(z) - _SQRT_2_OVER_PI) + gamma * z + beta * lnv
                    np.minimum(lnv, _LN_VAR_MAX, out=lnv)
                    var = np.exp(lnv)
                else:
                    e2 = eps * eps
                    if gamma:
                        var = omega + (alpha + gamma * (eps < 0)) * e2 + beta * var
                    else:
                        var = omega + alpha * e2 + beta * var
                    if var.max() > VAR_CAP_DAILY:
                        np.minimum(var, VAR_CAP_DAILY, out=var)
                        if VAR_CAP_WARNING not in warns:
                            warns.append(f"{self.name}: {VAR_CAP_WARNING}")
            paths[rows, 1:] = log_paths_to_price(S0, ZT.T, warns)
            vpaths[rows, 1:] = V.T
            done += R
            pct = 100.0 * done / n
            if progress is not None and (pct - last_pct >= 2.0 or done == n):
                progress(pct, "simulating")
                last_pct = pct
        out_params = {k: (None if (k == "nu" and not math.isfinite(v)) else float(v))
                      for k, v in p.items()}
        out_params["persistence"] = self._persistence(p)
        return EngineResult(paths=paths, params=out_params, warnings=warns,
                            extra={"variance_paths": vpaths})


class GARCH(_GarchBase):
    """GARCH(1,1) with Student-t innovations (Bollerslev 1986, 1987)."""
    name = "garch"
    vol = "GARCH"
    param_keys = frozenset({"mu", "omega", "alpha", "beta", "nu"})


class GJRGARCH(_GarchBase):
    """GJR-GARCH(1,1): leverage via gamma * eps^2 * 1[eps<0] (Glosten-Jagannathan-Runkle 1993)."""
    name = "gjr_garch"
    vol = "GJR"
    param_keys = frozenset({"mu", "omega", "alpha", "beta", "gamma", "nu"})


class EGARCH(_GarchBase):
    """EGARCH(1,1) on log variance (Nelson 1991), arch parametrisation."""
    name = "egarch"
    vol = "EGARCH"
    param_keys = frozenset({"mu", "omega", "alpha", "gamma", "beta", "nu"})
