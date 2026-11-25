"""Thin scaling shim around the `arch` package (Sheppard et al.).

`arch` converges badly on decimal returns (variances ~1e-4), so every fit is done on
returns x 100 (percent) and EVERYTHING is converted back to DECIMAL DAILY units here:

  mu        -> mu / 100
  omega     -> omega / 100^2                     (GARCH, GJR: variance units)
  omega     -> omega - (1 - beta) * ln(100^2)    (EGARCH: omega lives on ln-variance.
              ln s2_dec = ln s2_pct - L with L = ln(1e4), and the recursion
              ln s2_pct,t = w_pct + a(|z|-sqrt(2/pi)) + g z + b ln s2_pct,t-1
              becomes the same recursion with w_dec = w_pct - (1-b) L; alpha, gamma act on
              the unit-free standardised residual z and beta is a pure coefficient, so they
              do not change.)
  alpha, beta, gamma, nu                          (unit-free, unchanged)
  conditional variance series / 100^2, residuals / 100, standardised residuals unchanged.

Model conventions are arch's: GARCH s2 = w + a e^2 + b s2 ; GJR adds g e^2 1[e<0] ;
EGARCH ln s2 = w + a(|z| - sqrt(2/pi)) + g z + b ln s2, z = e / s.
Innovations are Student-t standardised to unit variance (dist="t") or normal.
"""
from __future__ import annotations

import contextlib
import warnings as _warnings
from dataclasses import dataclass, field
from typing import Any

import numpy as np
from arch import arch_model

try:
    from threadpoolctl import threadpool_limits as _tpl
except ImportError:  # pragma: no cover
    _tpl = None


def _single_thread():
    return _tpl(limits=1) if _tpl is not None else contextlib.nullcontext()


SCALE = 100.0
_VOLS = {"GARCH": 0, "GJR": 1, "EGARCH": 1}      # value = o (asymmetry order)


@dataclass
class ArchFit:
    params: dict[str, float]        # decimal daily units: mu, omega, alpha, beta, gamma, [nu]
    last_var: float                 # conditional variance at the last observation (decimal)
    last_resid: float               # last residual (decimal)
    loglik: float
    converged: bool
    std_resid: np.ndarray           # standardised residuals
    cond_var: np.ndarray            # conditional variance series (decimal)
    resid: np.ndarray               # residuals (decimal)
    vol: str = "GARCH"
    dist: str = "t"
    n_obs: int = 0
    notes: list[str] = field(default_factory=list)


def make_arch_model(y_scaled: np.ndarray, vol: str, dist: str):
    """arch model on ALREADY-SCALED (x100) data. Exposed so tests can build the reference."""
    if vol not in _VOLS:
        raise ValueError(f"vol must be one of {sorted(_VOLS)}")
    kind = "EGARCH" if vol == "EGARCH" else "GARCH"
    return arch_model(
        y_scaled, mean="Constant", vol=kind, p=1, o=_VOLS[vol], q=1,
        dist=("t" if dist == "t" else "normal"), rescale=False,
    )


def _convert(raw: dict[str, float], vol: str) -> dict[str, float]:
    beta = float(raw["beta[1]"])
    if vol == "EGARCH":
        omega = float(raw["omega"]) - (1.0 - beta) * np.log(SCALE * SCALE)
    else:
        omega = float(raw["omega"]) / (SCALE * SCALE)
    out = {
        "mu": float(raw["mu"]) / SCALE,
        "omega": omega,
        "alpha": float(raw["alpha[1]"]),
        "beta": beta,
        "gamma": float(raw.get("gamma[1]", 0.0)),
    }
    if "nu" in raw:
        out["nu"] = float(raw["nu"])
    return out


def _start_values(am, y: np.ndarray, vol: str, dist: str) -> np.ndarray:
    v = float(np.var(y))
    sv = {"mu": float(np.mean(y)), "alpha[1]": 0.05, "beta[1]": 0.9, "nu": 8.0}
    if vol == "EGARCH":
        sv.update({"omega": (1 - 0.9) * np.log(v), "alpha[1]": 0.1, "gamma[1]": -0.03})
        sv["beta[1]"] = 0.9
    elif vol == "GJR":
        sv.update({"omega": 0.05 * v, "alpha[1]": 0.03, "gamma[1]": 0.06})
    else:
        sv["omega"] = 0.05 * v
    names = (list(am.parameter_names()) + list(am.volatility.parameter_names())
             + list(am.distribution.parameter_names()))
    return np.array([sv[n] for n in names], dtype=float)


def fit_arch(returns_decimal, vol: str = "GARCH", dist: str = "t",
             fallback_start: bool = False) -> ArchFit:
    """Fit GARCH / GJR / EGARCH(1,1) by quasi-ML on decimal log returns; return decimal units.

    Convergence failure is not an exception: it is retried once from fallback start values and
    the better likelihood is kept, with `converged=False` and a note if neither converged."""
    r = np.asarray(returns_decimal, dtype=float)
    if r.ndim != 1:
        raise ValueError("fit_arch needs a 1-D return series")
    y = r * SCALE
    am = make_arch_model(y, vol, dist)
    notes: list[str] = []

    def _fit(**kw):
        # Pin BLAS/OpenMP to ONE thread: multi-threaded reductions change the summation order and
        # make the optimiser's result differ at ~1e-7 relative across thread counts.
        with _warnings.catch_warnings(), _single_thread():
            _warnings.simplefilter("ignore")
            return am.fit(disp="off", show_warning=False, **kw)

    if fallback_start:
        res = _fit(starting_values=_start_values(am, y, vol, dist))
    else:
        res = _fit()
    ok = res.convergence_flag == 0
    if not ok and not fallback_start:
        notes.append("arch did not converge from default start values; retried with fallback start values")
        try:
            res2 = _fit(starting_values=_start_values(am, y, vol, dist))
        except Exception as exc:  # noqa: BLE001 - arch raises assorted numerical errors
            notes.append(f"fallback fit failed: {exc}")
        else:
            if res2.convergence_flag == 0 or res2.loglikelihood > res.loglikelihood:
                res, ok = res2, res2.convergence_flag == 0
    raw = {k: float(v) for k, v in res.params.items()}
    cond_var = np.asarray(res.conditional_volatility, dtype=float) ** 2 / (SCALE * SCALE)
    resid = np.asarray(res.resid, dtype=float) / SCALE
    return ArchFit(
        params=_convert(raw, vol),
        last_var=float(cond_var[-1]),
        last_resid=float(resid[-1]),
        loglik=float(res.loglikelihood),
        converged=bool(ok),
        std_resid=np.asarray(res.std_resid, dtype=float),
        cond_var=cond_var,
        resid=resid,
        vol=vol,
        dist=dist,
        n_obs=int(r.size),
        notes=notes,
    )


def forecast_variance_1(fit: ArchFit) -> float:
    """One-step-ahead conditional variance sigma^2_{T+1} (decimal) from the converted params.
    Used for the shim's known-answer test against arch's own forecast / 1e4."""
    p = fit.params
    e, v = fit.last_resid, fit.last_var
    if fit.vol == "EGARCH":
        z = e / np.sqrt(v)
        return float(np.exp(p["omega"] + p["alpha"] * (abs(z) - np.sqrt(2 / np.pi))
                            + p["gamma"] * z + p["beta"] * np.log(v)))
    g = p["gamma"] if fit.vol == "GJR" else 0.0
    return float(p["omega"] + (p["alpha"] + (g if e < 0 else 0.0)) * e * e + p["beta"] * v)
