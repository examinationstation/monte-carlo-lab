"""Volatility / parameter-uncertainty forecast models: GarchVol, BayesDrift, HybridMC.

Target (all models): y_k = log(adj_close[t+k] / adj_close[t]), k = 1..h, t = LAST row of the frame
given to fit(). `min_obs` counts FRAME ROWS (len(frame)); an engine needing N returns therefore needs N + 1 rows.

Drift. GarchVol and HybridMC use the engines' sample drift mean(r) + var(r)/2 (project rule), with
HybridMC replacing it per path by the posterior draw mu_d + sigma_d^2/2. EXCEPTION: BayesDrift works
directly on log returns; its drift is the posterior mean of the log-return mean, i.e. the sample mean
shrunk toward mu0 = 0 by kappa0/(n + kappa0) (no sigma^2/2 adjustment is involved).
Quantiles are empirical quantiles of the samples; `notes["point"]` is "median" for every model here.

* GarchVol   - GJR-GARCH(1,1) Student-t, REUSES engines.garch.GJRGARCH (fit + simulate).
* BayesDrift - conjugate Normal-Inverse-Gamma model of daily log returns (Murphy 2007).
* HybridMC   - posterior draws of (mu, sigma) from BayesDrift override the drift (and, for gbm/merton,
               the volatility) of a fitted MC engine; paths are pooled. = engine dynamics + parameter
               uncertainty.
"""
from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd
from scipy import stats

from core.types import FORECAST_QUANTILES, ForecastOut, log_returns
from engines._arch import _single_thread
from engines.registry import get_engine

_CI = (0.05, 0.95)


# ----------------------------------------------------------------------------- private helpers
def _returns_window(frame: pd.DataFrame, window: int | None, min_obs: int, name: str) -> np.ndarray:
    if "adj_close" not in frame.columns:
        raise ValueError("frame needs an 'adj_close' column")
    if len(frame) < min_obs:
        raise ValueError(f"{name}: need >= {min_obs} observations (frame rows), got {len(frame)}")
    r = log_returns(frame["adj_close"]).to_numpy(dtype=float)
    if window is not None:
        r = r[-int(window):]
    return r


def _check_predict(horizon: int, n_samples: int) -> None:
    if int(horizon) < 1 or int(n_samples) < 1:
        raise ValueError("horizon and n_samples must be >= 1")


def _forecast_out(model: str, samples: np.ndarray, notes: dict[str, Any],
                  warnings: list[str] | None = None) -> ForecastOut:
    samples = np.ascontiguousarray(samples, dtype=np.float64)
    quantiles = {q: np.quantile(samples, q, axis=0) for q in FORECAST_QUANTILES}
    notes = {"point": "median", **notes}
    return ForecastOut(model=model, point=quantiles[0.50].copy(), quantiles=quantiles,
                       samples=samples, warnings=list(warnings or []), notes=notes)


def _f(x: float) -> float:
    return float(x)


# ----------------------------------------------------------------------------- GarchVol
class GarchVol:
    """GJR-GARCH(1,1) with Student-t innovations (engine "gjr_garch").

    Fit on the last `window` (default 1500) daily log returns (min_obs 501 rows). predict() simulates
    the engine from S0 = 1 and returns y_k = log(paths[:, k] / paths[:, 0]). The drift is the engine's
    sample drift (project rule). No re-implementation of GARCH here."""

    name = "garch_vol"
    min_obs = 501      # rows: the engine needs 500 returns
    uses_features = False

    def __init__(self, window: int | None = 1500, min_obs: int = 501):
        self.window = window
        self._engine = get_engine("gjr_garch")
        self.min_obs = max(int(min_obs), self._engine.min_obs + 1)
        self._fit = None
        self._ppy = 252
        self._n = 0

    def fit(self, frame: pd.DataFrame, ppy: int) -> "GarchVol":
        r = _returns_window(frame, self.window, self.min_obs, self.name)
        with _single_thread():
            self._fit = self._engine.fit(pd.Series(r))
        self._ppy = int(ppy)
        self._n = int(r.size)
        return self

    def var_forecast_1(self) -> float:
        """Analytic sigma^2_{T+1} implied by the fitted GJR recursion (decimal daily variance)."""
        if self._fit is None:
            raise ValueError("GarchVol.fit must be called before var_forecast_1")
        p = self._fit.params
        e = p["last_resid"]
        return float(p["omega"] + (p["alpha"] + (p["gamma"] if e < 0 else 0.0)) * e * e
                     + p["beta"] * p["last_var"])

    def predict(self, horizon: int, n_samples: int, seed: int) -> ForecastOut:
        if self._fit is None:
            raise ValueError("GarchVol.predict called before fit")
        _check_predict(horizon, n_samples)
        res = self._engine.simulate(self._fit, 1.0, int(horizon), int(n_samples), int(seed))
        paths = res.paths.astype(np.float64)
        samples = np.log(paths[:, 1:] / paths[:, :1])
        p = self._fit.params
        notes = {
            "engine": "gjr_garch", "window": self._n,
            "persistence": _f(p["persistence"]), "nu": _f(p["nu"]),
            "vol_1step_annualised": _f(math.sqrt(self.var_forecast_1() * self._ppy)),
            "long_run_vol_annualised": _f(self._fit.history["long_run_vol_daily"] * math.sqrt(self._ppy)),
        }
        warns = list(self._fit.warnings) + list(res.warnings)
        return _forecast_out(self.name, samples, notes, warns)


# ----------------------------------------------------------------------------- BayesDrift
def nig_posterior(x: np.ndarray, mu0: float, kappa0: float, alpha0: float, beta0: float
                  ) -> tuple[float, float, float, float]:
    """Normal-Inverse-Gamma update (Murphy 2007, eqs. for unknown mean and variance):
    mu|s2 ~ N(mu0, s2/kappa0), s2 ~ IG(alpha0, beta0).
        kappa_n = kappa0 + n;  mu_n = (kappa0 mu0 + n xbar) / kappa_n;  alpha_n = alpha0 + n/2
        beta_n  = beta0 + SS/2 + kappa0 n (xbar - mu0)^2 / (2 kappa_n),  SS = sum (x - xbar)^2."""
    n = x.size
    xbar = float(x.mean())
    ss = float(((x - xbar) ** 2).sum())
    kn = kappa0 + n
    mn = (kappa0 * mu0 + n * xbar) / kn
    an = alpha0 + 0.5 * n
    bn = beta0 + 0.5 * ss + kappa0 * n * (xbar - mu0) ** 2 / (2.0 * kn)
    return mn, kn, an, bn


class BayesDrift:
    """Bayesian Normal model for daily log returns with unknown mean and variance.

    Prior (weakly informative, all documented): mu0 = 0, kappa0 = 1, alpha0 = 2,
    beta0 = sample_var * (alpha0 - 1) so that the prior MEAN of sigma^2 equals the window's sample
    variance (empirical-Bayes scale; with alpha0 = 2 the prior is only worth ~4 observations).
    The posterior mean of mu is shrunk by kappa0/(n+kappa0) toward 0, i.e. it is the sample mean of
    LOG returns up to that tiny shrinkage (a documented exception to the arithmetic sample-drift rule:
    this model works directly on log returns, so no sigma^2/2 adjustment is involved).

    predict(): per path draw (mu, sigma^2) from the posterior, then the h daily steps
    ~ N(mu, sigma^2) given them; samples are cumulative sums, so they carry the posterior's
    parameter uncertainty (Student-t-like heavier tails; the 1-step predictive is exactly
    t_{2 alpha_n}(mu_n, beta_n (kappa_n+1) / (alpha_n kappa_n)))."""

    name = "bayes_drift"
    min_obs = 60
    uses_features = False

    def __init__(self, window: int | None = None, mu0: float = 0.0, kappa0: float = 1.0,
                 alpha0: float = 2.0, beta0: float | None = None, min_obs: int = 60):
        if kappa0 <= 0 or alpha0 <= 1:
            raise ValueError("need kappa0 > 0 and alpha0 > 1")
        self.window, self.mu0, self.kappa0, self.alpha0, self.beta0 = window, mu0, kappa0, alpha0, beta0
        self.min_obs = int(min_obs)
        self.post: tuple[float, float, float, float] | None = None
        self._ppy = 252
        self._n = 0

    def fit(self, frame: pd.DataFrame, ppy: int) -> "BayesDrift":
        r = _returns_window(frame, self.window, self.min_obs, self.name)
        self.fit_returns(r, ppy)
        return self

    def fit_returns(self, r: np.ndarray, ppy: int) -> None:
        r = np.asarray(r, dtype=float)
        beta0 = self.beta0 if self.beta0 is not None else float(r.var(ddof=1)) * (self.alpha0 - 1.0)
        self.prior = (self.mu0, self.kappa0, self.alpha0, beta0)
        self.post = nig_posterior(r, *self.prior)
        self._ppy, self._n = int(ppy), int(r.size)

    def posterior_draws(self, n: int, rng: np.random.Generator) -> tuple[np.ndarray, np.ndarray]:
        """n draws of (mu, sigma): DAILY log-return mean and daily volatility (not annualised)."""
        if self.post is None:
            raise ValueError("BayesDrift.fit must be called before posterior_draws")
        mn, kn, an, bn = self.post
        s2 = bn / rng.gamma(an, 1.0, size=n)            # 1/Gamma(an, rate=bn) = IG(an, bn)
        mu = mn + np.sqrt(s2 / kn) * rng.standard_normal(n)
        return mu, np.sqrt(s2)

    def credible_intervals(self) -> dict[str, Any]:
        """Closed-form posterior summaries: mu ~ t_{2an}(mn, bn/(an kn)); s2 ~ IG(an, bn)."""
        if self.post is None:
            raise ValueError("BayesDrift.fit must be called before credible_intervals")
        mn, kn, an, bn = self.post
        ppy = self._ppy
        t_mu = stats.t(2 * an, loc=mn, scale=math.sqrt(bn / (an * kn)))
        lo, hi = t_mu.ppf(_CI)
        ig = stats.invgamma(an, scale=bn)
        slo, shi = np.sqrt(ig.ppf(_CI))
        smed = math.sqrt(ig.ppf(0.5))
        return {
            "mu_annualised_mean": _f(mn * ppy),
            "mu_annualised_ci90": [_f(lo * ppy), _f(hi * ppy)],
            "sigma_annualised_median": _f(smed * math.sqrt(ppy)),
            "sigma_annualised_ci90": [_f(slo * math.sqrt(ppy)), _f(shi * math.sqrt(ppy))],
        }

    def predict(self, horizon: int, n_samples: int, seed: int) -> ForecastOut:
        if self.post is None:
            raise ValueError("BayesDrift.predict called before fit")
        _check_predict(horizon, n_samples)
        rng = np.random.default_rng(seed)
        mu, sigma = self.posterior_draws(int(n_samples), rng)
        steps = mu[:, None] + sigma[:, None] * rng.standard_normal((int(n_samples), int(horizon)))
        samples = np.cumsum(steps, axis=1)
        mn, kn, an, bn = self.post
        notes = {"window": self._n, "prior": {"mu0": self.prior[0], "kappa0": self.prior[1],
                                              "alpha0": self.prior[2], "beta0": self.prior[3]},
                 "posterior": {"mu_n": _f(mn), "kappa_n": _f(kn), "alpha_n": _f(an), "beta_n": _f(bn)},
                 **self.credible_intervals()}
        return _forecast_out(self.name, samples, notes)


# ----------------------------------------------------------------------------- HybridMC
class HybridMC:
    """Model forecasts (mu_t, sigma_t); the MC engine simulates around them.

    `engine`: any single-asset engine from engines.registry. Supported overrides:
      gbm, merton   drift := mu_d + sigma_d^2/2 AND volatility := drawn sigma_d (merton: the diffusion
                    sigma is scaled by sigma_d / sample_std, since sigma_d is TOTAL volatility and the
                    jump part must not be double counted)
      garch, gjr_garch, egarch, heston   drift := mu_d + sigma_d^2/2 only; the engine keeps its own
                    volatility dynamics (the drawn sigma_d contributes only through the drift convert).
    Other engines are rejected (need a "mu" param and a daily-variance meaning).
    Each predict: n_param posterior draws (BayesDrift on the same window), n_samples/n_param paths per
    draw, pooled and shuffled (so any sub-sample of the rows is representative). The result is the
    engine's dynamics PLUS parameter uncertainty. min_obs (rows, instance attribute) = max(250, engine.min_obs + 1)."""

    name = "hybrid_mc"
    min_obs = 250
    uses_features = False
    SUPPORTED = ("gbm", "merton", "garch", "gjr_garch", "egarch", "heston")

    def __init__(self, engine: str = "gbm", n_param: int = 50, window: int | None = None,
                 min_obs: int = 250):
        if engine not in self.SUPPORTED:
            raise ValueError(f"HybridMC engine must be one of {self.SUPPORTED}, got {engine!r}")
        if n_param < 1:
            raise ValueError("n_param must be >= 1")
        self.engine_name, self.n_param, self.window = engine, int(n_param), window
        self._engine = get_engine(engine)
        self.min_obs = max(int(min_obs), self._engine.min_obs + 1)
        self._fit = None
        self._bayes: BayesDrift | None = None
        self._sd = 0.0
        self._ppy = 252

    def fit(self, frame: pd.DataFrame, ppy: int) -> "HybridMC":
        r = _returns_window(frame, self.window, self.min_obs, self.name)
        with _single_thread():
            self._fit = self._engine.fit(pd.Series(r))
        self._bayes = BayesDrift(window=None)
        self._bayes.fit_returns(r, ppy)
        self._sd = float(r.std(ddof=1))
        self._ppy = int(ppy)
        return self

    def _params_for(self, mu_d: float, sig_d: float) -> dict[str, Any]:
        p = dict(self._fit.params)
        p["mu"] = float(mu_d + 0.5 * sig_d * sig_d)
        if self.engine_name == "gbm":
            p["sigma"] = float(sig_d)
        elif self.engine_name == "merton":
            p["sigma"] = float(p["sigma"] * sig_d / self._sd)
        return p

    def predict(self, horizon: int, n_samples: int, seed: int) -> ForecastOut:
        if self._fit is None or self._bayes is None:
            raise ValueError("HybridMC.predict called before fit")
        _check_predict(horizon, n_samples)
        h, n = int(horizon), int(n_samples)
        n_param = min(self.n_param, n)
        rng = np.random.default_rng(seed)
        mu_d, sig_d = self._bayes.posterior_draws(n_param, rng)
        seeds = rng.integers(0, 2**31 - 1, size=n_param)
        counts = np.full(n_param, n // n_param)
        counts[: n % n_param] += 1
        FitCls = type(self._fit)
        out = np.empty((n, h))
        warns = list(self._fit.warnings)
        row = 0
        for i in range(n_param):
            fit_i = FitCls(params=self._params_for(mu_d[i], sig_d[i]), state=self._fit.state,
                           history=self._fit.history)
            res = self._engine.simulate(fit_i, 1.0, h, int(counts[i]), int(seeds[i]))
            paths = res.paths.astype(np.float64)
            out[row: row + counts[i]] = np.log(paths[:, 1:] / paths[:, :1])
            row += counts[i]
            for w in res.warnings:
                if w not in warns:
                    warns.append(w)
        out = out[rng.permutation(n)]
        ci = self._bayes.credible_intervals()
        notes = {"engine": self.engine_name, "n_param": n_param, "window": self._bayes._n,
                 "mu_annualised_mean": ci["mu_annualised_mean"],
                 "mu_annualised_ci90": ci["mu_annualised_ci90"]}
        return _forecast_out(self.name, out, notes, warns)


