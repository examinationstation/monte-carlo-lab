"""Multi-asset Monte Carlo: a Gaussian or Student-t copula joining per-asset marginals.

MODEL
-----
Dependence and marginals are separated (Sklar's theorem).  For one path-step with d assets:

    eps ~ N(0, I_d),  Z = L eps                     (L L' = R, Cholesky of the correlation)
    gaussian :  U_i = Phi(Z_i)
    student_t:  W ~ chi2(df) shared by all assets,  T = Z / sqrt(W / df),  U_i = t_df(T_i)
    log return of asset i:  x_i = F_i^{-1}(U_i)

Steps are i.i.d. over time (no volatility clustering): this engine is about cross-asset
dependence, including joint tail risk (the t-copula has lower/upper tail dependence, the
Gaussian copula has none).

MARGINALS
---------
* "normal":    x_i = mu_i - sigma_i^2/2 + sigma_i * Phi^{-1}(U_i).  mu_i is the ARITHMETIC daily
               drift, so E[S_t] = S0 * exp(mu t) exactly, as in GBM.
* "empirical" (default): x_i = inverse ECDF of the asset's historical daily log returns, with
               plotting positions p_k = (k - 1/2)/n, LINEAR interpolation between order
               statistics, and tails CLIPPED to the historical min / max (no extrapolation: the
               marginals cannot produce a loss worse than the worst day in the sample).  The
               historical mean log return is kept, so the drift is the sample drift.  If the
               user overrides mu or sigma, the empirical sample is standardised and rescaled to
               x = (r - m)/s * sigma + mu - sigma^2/2 so the override is honoured.
               Without fit state (params-only) the engine falls back to normal marginals and
               says so in the warnings.

FITTING
-------
* per asset: sigma = sample std of log returns, mu = mean + sigma^2/2 (arithmetic daily drift).
* gaussian family: R = Pearson correlation of the normal scores Phi^{-1}(rank/(n+1)).
* student_t family: R_ij = sin(pi tau_ij / 2) from Kendall's tau (Lindskog, McNeil & Schmock
  2003), then nearest-PSD repair (eigenvalue clip to 1e-8 and rescale to unit diagonal) with a
  warning if the raw matrix was not PSD.
* df: maximum likelihood over a grid 2.5..30 of the t-copula density on pseudo-observations
  u = rank/(n+1) (canonical maximum likelihood, Cherubini et al. 2004).  Always computed so a
  user can switch family; a value at the grid edge (30) means "close to Gaussian".

UNITS / PARAMS (all DAILY, decimals): family, df, correlation (list of lists), weights (sum 1,
all >= 0, default equal), mu, sigma (per-asset lists), plus fitted extras "n_obs", "names".
A non-PSD or non-unit-diagonal correlation override raises ValueError (it is NOT silently repaired
when simulating; only the estimated matrix is repaired in fit).

OUTPUT: paths float32 (n_assets, n_paths, horizon+1); extra["portfolio_paths"] = buy-and-hold
value of 1.0 at t0 split by `weights` (sum_i w_i S_i,t / S_i,0); extra["sim_correlation"] =
Pearson correlation of the pooled simulated 1-step log returns.  Antithetic variates (Gaussian
family only) negate eps; qmc is unsupported.

REFERENCES: Sklar (1959); Embrechts, McNeil & Straumann (2002) "Correlation and dependence in
risk management"; Demarta & McNeil (2005) "The t copula and related copulas", Int. Stat. Rev.;
Lindskog, McNeil & Schmock (2003) "Kendall's tau for elliptical distributions".
"""
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
from scipy import stats
from scipy.special import gammaln, ndtr, ndtri, stdtr

from core.types import EngineResult, FitResult, ProgressFn
from engines._util import check_returns, log_paths_to_price
from engines.rng import BLOCK, Streams

MAX_CHUNK_CELLS = 2_000_000
MAX_SIGMA_DAILY = 0.5
DF_MIN, DF_MAX = 2.1, 100.0
DF_GRID = np.concatenate([np.arange(2.5, 10.0, 0.5), np.arange(10.0, 30.5, 1.0)])
FAMILIES = ("gaussian", "student_t")
MARGINALS = ("normal", "empirical")
_FITTED_EXTRAS = frozenset({"n_obs", "names"})
_PSD_TOL = 1e-8
_UEPS = 1e-15


# --------------------------------------------------------------------------- helpers
def _nearest_psd(R: np.ndarray) -> tuple[np.ndarray, bool]:
    """Eigenvalue-clip repair to a unit-diagonal PSD matrix. Returns (matrix, was_repaired)."""
    R = 0.5 * (R + R.T)
    w, V = np.linalg.eigh(R)
    if w.min() >= 1e-8:
        return R, False
    w = np.clip(w, 1e-8, None)
    A = (V * w) @ V.T
    d = np.sqrt(np.diag(A))
    A = A / np.outer(d, d)
    np.fill_diagonal(A, 1.0)
    return 0.5 * (A + A.T), True


def _pseudo_obs(x: np.ndarray) -> np.ndarray:
    n = x.shape[0]
    return np.column_stack([stats.rankdata(x[:, j]) for j in range(x.shape[1])]) / (n + 1.0)


def _t_copula_loglik(u: np.ndarray, R: np.ndarray, nu: float) -> float:
    n, d = u.shape
    x = stats.t.ppf(u, nu)
    sign, logdet = np.linalg.slogdet(R)
    q = np.einsum("ij,ij->i", x @ np.linalg.inv(R), x)
    joint = (gammaln((nu + d) / 2) - gammaln(nu / 2) - 0.5 * d * np.log(nu * np.pi)
             - 0.5 * logdet - 0.5 * (nu + d) * np.log1p(q / nu))
    marg = stats.t.logpdf(x, nu).sum(axis=1)
    return float(np.sum(joint - marg))


def _chi2_block(streams: Streams, name: str, start: int, stop: int, cols: int, df: float) -> np.ndarray:
    """chi2(df) draws for paths [start, stop): chunk-invariant (per-BLOCK generators)."""
    out = np.empty((stop - start, cols))
    for b in range(start // BLOCK, (stop - 1) // BLOCK + 1):
        blk = streams.block_rng(name, b).chisquare(df, size=(BLOCK, cols))
        lo = b * BLOCK
        a, z = max(lo, start), min(lo + BLOCK, stop)
        out[a - start:z - start] = blk[a - lo:z - lo]
    return out


def _as_list(x: Any) -> list:
    return np.asarray(x, dtype=float).tolist()


class Copula:
    """Gaussian / Student-t copula with normal or empirical marginals (see module docstring)."""

    name = "copula"
    param_keys = frozenset({"family", "df", "correlation", "weights", "mu", "sigma"})
    supports_antithetic = True      # Gaussian family only; ValueError for student_t
    supports_qmc = False
    multi_asset = True
    min_obs = 250

    def __init__(self, family: str = "gaussian", marginals: str = "empirical"):
        if family not in FAMILIES:
            raise ValueError(f"family must be one of {FAMILIES}, got {family!r}")
        if marginals not in MARGINALS:
            raise ValueError(f"marginals must be one of {MARGINALS}, got {marginals!r}")
        self.family = family
        self.marginals = marginals

    # ------------------------------------------------------------------ fit
    def fit(self, returns: pd.Series | pd.DataFrame) -> FitResult:
        arr = check_returns(returns, self.min_obs)
        if arr.ndim != 2 or arr.shape[1] < 2:
            raise ValueError("copula is multi-asset: pass a DataFrame of daily log returns "
                             "with at least 2 columns (primary asset first)")
        n, d = arr.shape
        names = [str(c) for c in returns.columns] if isinstance(returns, pd.DataFrame) \
            else [f"asset{i}" for i in range(d)]
        sigma = arr.std(axis=0, ddof=1)
        if not (sigma > 0).all():
            raise ValueError("an asset has zero return variance; copula cannot be fitted")
        mean = arr.mean(axis=0)
        mu = mean + 0.5 * sigma ** 2
        warns: list[str] = []

        if self.family == "gaussian":
            R = np.corrcoef(ndtri(_pseudo_obs(arr)), rowvar=False)
            R = 0.5 * (R + R.T)
            R, fixed = _nearest_psd(R)
        else:
            R = np.eye(d)
            for i in range(d):
                for j in range(i + 1, d):
                    tau = stats.kendalltau(arr[:, i], arr[:, j]).statistic
                    R[i, j] = R[j, i] = np.sin(np.pi * tau / 2.0)
            R, fixed = _nearest_psd(R)
            if fixed:
                warns.append("Kendall-tau correlation matrix was not positive semi-definite; "
                             "repaired by eigenvalue clipping")
        u = _pseudo_obs(arr)
        ll = np.array([_t_copula_loglik(u, R, float(nu)) for nu in DF_GRID])
        k = int(np.argmax(ll))
        df_hat = float(DF_GRID[k])
        if self.family == "student_t" and k == len(DF_GRID) - 1:
            warns.append("t-copula df MLE at grid edge (30): dependence is close to Gaussian")

        params = {
            "family": self.family, "df": df_hat, "correlation": R.tolist(),
            "weights": [1.0 / d] * d, "mu": mu.tolist(), "sigma": sigma.tolist(),
            "n_obs": int(n), "names": names,
        }
        state = {"sorted": np.sort(arr, axis=0), "mean": mean.copy(), "std": sigma.copy(),
                 "mu": mu.copy(), "sigma": sigma.copy()}
        history = {"df_grid": DF_GRID.tolist(), "df_loglik": ll.tolist(), "marginals": self.marginals}
        return FitResult(params=params, state=state, history=history, warnings=warns)

    # ------------------------------------------------------------------ validation
    def _validate(self, params: dict[str, Any]):
        unknown = set(params) - self.param_keys - _FITTED_EXTRAS
        if unknown:
            raise ValueError(f"unknown copula params {sorted(unknown)}; allowed: {sorted(self.param_keys)}")
        missing = {"correlation", "mu", "sigma"} - set(params)
        if missing:
            raise ValueError(f"missing copula params {sorted(missing)}")
        family = params.get("family", self.family)
        if family not in FAMILIES:
            raise ValueError(f"family must be one of {FAMILIES}, got {family!r}")
        R = np.asarray(params["correlation"], dtype=float)
        if R.ndim != 2 or R.shape[0] != R.shape[1] or R.shape[0] < 1:
            raise ValueError("correlation must be a square matrix (list of lists)")
        d = R.shape[0]
        if not np.isfinite(R).all() or np.abs(R).max() > 1 + 1e-9:
            raise ValueError("correlation entries must be finite and within [-1, 1]")
        if not np.allclose(R, R.T, atol=1e-8) or not np.allclose(np.diag(R), 1.0, atol=1e-8):
            raise ValueError("correlation must be symmetric with a unit diagonal")
        R = 0.5 * (R + R.T)
        if np.linalg.eigvalsh(R).min() < -_PSD_TOL:
            raise ValueError("correlation matrix is not positive semi-definite")
        mu = np.asarray(params["mu"], dtype=float)
        sigma = np.asarray(params["sigma"], dtype=float)
        if mu.shape != (d,) or sigma.shape != (d,):
            raise ValueError(f"mu and sigma must be lists of length {d} (one per asset)")
        if not (np.isfinite(mu).all() and np.isfinite(sigma).all()):
            raise ValueError("mu and sigma must be finite")
        if (sigma < 0).any():
            raise ValueError("sigma must be >= 0")
        if (sigma >= MAX_SIGMA_DAILY).any():
            raise ValueError("sigma per day is implausible: looks annualised or in percent; "
                             "pass DAILY decimal volatility (e.g. 0.012)")
        w = params.get("weights")
        w = np.full(d, 1.0 / d) if w is None else np.asarray(w, dtype=float)
        if w.shape != (d,) or not np.isfinite(w).all():
            raise ValueError(f"weights must be a list of {d} finite numbers")
        if (w < 0).any():
            raise ValueError("weights must be >= 0 (long-only portfolio)")
        if abs(w.sum() - 1.0) > 1e-6:
            raise ValueError(f"weights must sum to 1, got {w.sum():.6g}")
        df = float(params.get("df", 5.0))
        if family == "student_t" and not (np.isfinite(df) and DF_MIN <= df <= DF_MAX):
            raise ValueError(f"df must be within [{DF_MIN}, {DF_MAX}] for student_t, got {df}")
        return family, R, mu, sigma, w, df

    @staticmethod
    def _factor(R: np.ndarray) -> np.ndarray:
        try:
            return np.linalg.cholesky(R)
        except np.linalg.LinAlgError:       # PSD but singular
            w, V = np.linalg.eigh(R)
            return V * np.sqrt(np.clip(w, 0.0, None))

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
        family, R, mu, sigma, w, df = self._validate(params)
        d = R.shape[0]
        if qmc:
            raise ValueError("copula does not support qmc")
        if antithetic and family != "gaussian":
            raise ValueError("antithetic sampling is only supported for the gaussian copula family")
        S0 = np.asarray(S0, dtype=float).reshape(-1)
        if S0.shape != (d,):
            raise ValueError(f"S0 must be an array of {d} prices (one per asset)")
        if not (np.isfinite(S0).all() and (S0 > 0).all()):
            raise ValueError("S0 must be finite and > 0")
        if horizon < 1 or n_paths < 1:
            raise ValueError("horizon and n_paths must be >= 1")

        warnings: list[str] = []
        # marginal inverse CDFs: normal, or empirical (needs consistent fit state)
        emp = None
        if self.marginals == "empirical":
            if isinstance(state, dict) and state.get("sorted") is not None and state["sorted"].shape[1] == d:
                srt = np.array(state["sorted"], dtype=float)
                same = np.allclose(mu, state["mu"], rtol=1e-9, atol=1e-12) and \
                    np.allclose(sigma, state["sigma"], rtol=1e-9, atol=1e-12)
                if not same:        # user override: standardise and rescale the empirical sample
                    srt = (srt - state["mean"]) / state["std"] * sigma + (mu - 0.5 * sigma ** 2)
                    warnings.append("mu/sigma overridden: empirical marginals rescaled to the override")
                n_h = srt.shape[0]
                emp = (srt, (np.arange(n_h) + 0.5) / n_h)
            else:
                warnings.append("no fit state (params-only): using normal marginals instead of empirical")
        use_emp = emp is not None
        names = params.get("names")
        names = [str(s) for s in names] if names and len(names) == d else [f"asset{i}" for i in range(d)]

        L = self._factor(R)
        cols = horizon * d
        streams = Streams(seed)
        chunks, warns2, n = streams.normal_chunks(
            "z", n_paths, cols, antithetic, False, max_cells=MAX_CHUNK_CELLS)
        warnings += warns2
        drift = mu - 0.5 * sigma ** 2

        paths = np.empty((d, n, horizon + 1), dtype=np.float32)
        paths[:, :, 0] = S0[:, None].astype(np.float32)
        port = np.empty((n, horizon + 1), dtype=np.float32)
        port[:, 0] = 1.0
        sx = np.zeros(d)
        sxx = np.zeros((d, d))
        cnt = 0
        done, last_pct = 0, -100.0
        for rows, Z in chunks:
            m = Z.shape[0]
            Zc = Z.reshape(m, horizon, d) @ L.T
            if family == "student_t":
                W = _chi2_block(streams, "w", rows.start, rows.stop, horizon, df)
                Zc /= np.sqrt(W / df)[:, :, None]
                U = stdtr(df, Zc)
            elif use_emp:
                U = ndtr(Zc)
            else:
                U = None            # gaussian + normal marginals: Z is already standard normal
            X = np.empty((m, horizon, d))
            for i in range(d):
                if use_emp:
                    X[:, :, i] = np.interp(U[:, :, i], emp[1], emp[0][:, i])
                else:
                    z = Zc[:, :, i] if U is None else ndtri(np.clip(U[:, :, i], _UEPS, 1 - _UEPS))
                    X[:, :, i] = drift[i] + sigma[i] * z
            flat = X.reshape(-1, d)
            sx += flat.sum(axis=0)
            sxx += flat.T @ flat
            cnt += flat.shape[0]
            pv = np.zeros((m, horizon))
            for i in range(d):
                P = log_paths_to_price(S0[i], X[:, :, i], warnings)
                paths[i, rows, 1:] = P
                pv += w[i] * (P.astype(np.float64) / S0[i])
            port[rows, 1:] = pv
            done += m
            pct = 100.0 * done / n
            if progress is not None and (pct - last_pct >= 2.0 or done == n):
                progress(pct, "simulating")
                last_pct = pct

        mean = sx / cnt
        cov = sxx / cnt - np.outer(mean, mean)
        sd = np.sqrt(np.diag(cov))
        with np.errstate(invalid="ignore", divide="ignore"):
            simc = cov / np.outer(sd, sd)
        simc = np.where(np.isfinite(simc), simc, 0.0)
        np.fill_diagonal(simc, 1.0)
        out_params = {"family": family, "df": df, "correlation": R.tolist(), "weights": w.tolist(),
                      "mu": mu.tolist(), "sigma": sigma.tolist(), "names": names,
                      "marginals": "empirical" if use_emp else "normal"}
        return EngineResult(paths=paths, params=out_params, warnings=warnings,
                            extra={"portfolio_paths": port, "sim_correlation": simc},
                            asset_names=names)
