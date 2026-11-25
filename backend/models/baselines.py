"""Mandatory baselines. Every other model is compared with these.

All three: uses_features False, fit is O(n) (a mean and a std), min_obs 30 rows, samples are
cumulative sums of iid steps, point = the closed-form median of y_k (mu*k, or 0 for RandomWalk),
notes["point"] == "median".

RandomWalk  zero drift. Steps N(0, s^2), s = std of the last `window` returns (default 252, or all
            if fewer). dist="bootstrap" resamples the window's returns, demeaned, instead.
Drift       steps N(mu, s^2), mu = mean daily log return of the last `window` returns (the honest
            TRAIN-window sample drift, CLAUDE.md "Drift comparability"), s = std of the same window.
HistMean    like Drift but over the FULL train window: mu = long-run historical mean of every
            return up to the origin, s = the expanding std evaluated at the origin (std of all
            returns so far). Difference from Drift: Drift adapts to the recent `window`
            (252 days), HistMean uses all the history (more stable mean, slower to adapt, and its
            sigma includes old high/low-vol regimes).
"""
from __future__ import annotations

import numpy as np

from core.types import ForecastOut

from ._common import ReturnsModel, forecast_from_samples, normal_path_samples


def _std(x: np.ndarray) -> float:
    return float(np.std(x, ddof=1)) if len(x) > 1 else 0.0


class RandomWalk(ReturnsModel):
    """Zero-drift random walk, volatility from the last `window` returns."""

    name = "random_walk"
    min_obs = 30
    uses_features = False

    def __init__(self, window: int = 252, dist: str = "normal"):
        if dist not in ("normal", "bootstrap"):
            raise ValueError("dist must be 'normal' or 'bootstrap'")
        if int(window) < 2:
            raise ValueError("window must be >= 2")
        self.window, self.dist = int(window), dist

    def _fit(self, returns, ppy):
        w = returns[-self.window:]
        self.sigma_ = _std(w)
        self.n_used_ = len(w)
        self._pool = (w - w.mean()) if self.dist == "bootstrap" else None

    def _predict(self, horizon, n_samples, rng):
        if self.dist == "bootstrap":
            idx = rng.integers(0, len(self._pool), size=(n_samples, horizon))
            samples = np.cumsum(self._pool[idx], axis=1)
        else:
            samples = normal_path_samples(0.0, self.sigma_, horizon, n_samples, rng)
        warns = ["zero volatility in the train window"] if self.sigma_ == 0.0 else []
        return forecast_from_samples(
            self.name, samples, point=np.zeros(horizon),
            notes={"point": "median", "mu_daily": 0.0, "sigma_daily": self.sigma_,
                   "window": self.n_used_, "dist": self.dist}, warnings=warns)


class Drift(ReturnsModel):
    """Random walk with the recent-window sample drift: steps N(mu_log, sigma^2)."""

    name = "drift"
    min_obs = 30
    uses_features = False

    def __init__(self, window: int = 252):
        if int(window) < 2:
            raise ValueError("window must be >= 2")
        self.window = int(window)

    def _window(self, returns: np.ndarray) -> np.ndarray:
        return returns[-self.window:]

    def _fit(self, returns, ppy):
        w = self._window(returns)
        self.mu_log_ = float(np.mean(w))
        self.sigma_ = _std(w)
        self.n_used_ = len(w)

    def _predict(self, horizon, n_samples, rng):
        samples = normal_path_samples(self.mu_log_, self.sigma_, horizon, n_samples, rng)
        warns = ["zero volatility in the train window"] if self.sigma_ == 0.0 else []
        return forecast_from_samples(
            self.name, samples, point=self.mu_log_ * np.arange(1, horizon + 1, dtype=float),
            notes={"point": "median", "mu_daily": self.mu_log_, "sigma_daily": self.sigma_,
                   "window": self.n_used_}, warnings=warns)


class HistMean(Drift):
    """Long-run historical mean of the FULL train window with the expanding std at the origin.

    Differs from Drift only in using all history instead of the recent `window`."""

    name = "hist_mean"

    def __init__(self):
        self.window = None              # full history

    def _window(self, returns: np.ndarray) -> np.ndarray:
        return returns
