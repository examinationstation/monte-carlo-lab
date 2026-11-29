"""Classical time-series forecasters: ARIMA on log returns, ETS on log price.

Both return SAMPLES of cumulative log returns y_k = log(P[t+k] / P[t]) (contract rev 4).
Quantiles come from the samples, the point forecast is the sample mean (notes["point"]).

Private helpers live here on purpose (no dependency on models._common).
"""
from __future__ import annotations

import warnings
from typing import Any

import numpy as np
import pandas as pd

from core.types import FORECAST_QUANTILES, ForecastOut
from engines._arch import _single_thread

_SCALE = 100.0          # fit on percent units: statsmodels optimisers behave better at O(1)
_MAX_ARIMA_FITS = 12


# --------------------------------------------------------------------------- helpers
def _log_price(frame: pd.DataFrame, min_obs: int, window: int) -> np.ndarray:
    if frame is None or "adj_close" not in frame.columns:
        raise ValueError("frame must have an adj_close column")
    p = frame["adj_close"].to_numpy(dtype=float)
    if len(p) < min_obs:      # min_obs counts frame rows (the rolling-origin convention)
        raise ValueError(f"need >= {min_obs} observations, got {len(p)} rows")
    if not np.isfinite(p).all() or (p <= 0).any():
        raise ValueError("adj_close must be finite and > 0")
    lp = np.log(p)
    return lp[-(window + 1):]          # window returns need window + 1 prices


def _pack(name: str, samples: np.ndarray, warns: list[str], notes: dict[str, Any]) -> ForecastOut:
    samples = np.ascontiguousarray(samples, dtype=np.float64)
    quantiles = {q: np.quantile(samples, q, axis=0) for q in FORECAST_QUANTILES}
    notes = {**notes, "point": "mean"}
    return ForecastOut(model=name, point=samples.mean(axis=0), quantiles=quantiles,
                       samples=samples, warnings=list(warns), notes=notes)


def _check_predict_args(horizon: int, n_samples: int) -> None:
    if int(horizon) < 1:
        raise ValueError("horizon must be >= 1")
    if int(n_samples) < 1:
        raise ValueError("n_samples must be >= 1")


# --------------------------------------------------------------------------- ARIMA
class ARIMAModel:
    """ARIMA(p, 0, q) with constant on daily log returns (percent units internally).

    Order search: small Hyndman-Khandakar-style stepwise on AICc, p, q in 0..3, d = 0,
    <= 12 fits. Starts from (0,0), (1,0), (0,1), (2,2) and then walks to +-1 neighbours of the
    current best until nothing improves. Pass order=(p, q) to skip the search.
    Simulation: statsmodels `simulate(anchor="end")` (conditions on the filtered end state).
    resid="bootstrap": the forecast mean plus psi-weight convolution of resampled fitted residuals
    (statsmodels' simulate reuses one shock vector for all repetitions, so it cannot bootstrap).
    """
    name = "arima"
    min_obs = 250
    uses_features = False

    def __init__(self, window: int = 1000, resid: str = "gaussian",
                 order: tuple[int, int] | None = None, max_order: int = 3):
        if resid not in ("gaussian", "bootstrap"):
            raise ValueError("resid must be 'gaussian' or 'bootstrap'")
        if window < self.min_obs:
            raise ValueError(f"window must be >= {self.min_obs}")
        self.window, self.resid, self.fixed_order, self.max_order = int(window), resid, order, int(max_order)
        self._res = None
        self._warnings: list[str] = []
        self._info: dict[str, Any] = {}

    # -- fitting
    def _fit_one(self, y: np.ndarray, p: int, q: int):
        from statsmodels.tsa.arima.model import ARIMA
        with warnings.catch_warnings(), _single_thread():
            warnings.simplefilter("ignore")
            res = ARIMA(y, order=(p, 0, q), trend="c").fit()
        if not np.isfinite(res.aicc) or not np.isfinite(res.params).all():
            raise ValueError("non-finite fit")
        return res

    def fit(self, frame: pd.DataFrame, ppy: int) -> "ARIMAModel":
        lp = _log_price(frame, self.min_obs, self.window)
        y = np.diff(lp) * _SCALE
        self._warnings = []
        fits: dict[tuple[int, int], Any] = {}
        n_fits = 0

        def try_fit(pq: tuple[int, int]) -> None:
            nonlocal n_fits
            if pq in fits or n_fits >= _MAX_ARIMA_FITS:
                return
            n_fits += 1
            try:
                fits[pq] = self._fit_one(y, *pq)
            except Exception:  # noqa: BLE001 - statsmodels raises assorted numerical errors
                fits[pq] = None

        m = self.max_order
        if self.fixed_order is not None:
            try_fit(tuple(self.fixed_order))
        else:
            for pq in ((0, 0), (1, 0), (0, 1), (min(2, m), min(2, m))):
                try_fit(pq)
            while n_fits < _MAX_ARIMA_FITS:
                ok = {k: v for k, v in fits.items() if v is not None}
                if not ok:
                    break
                best = min(ok, key=lambda k: ok[k].aicc)
                before = len(fits)
                for dp, dq in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1)):
                    cand = (best[0] + dp, best[1] + dq)
                    if 0 <= cand[0] <= m and 0 <= cand[1] <= m:
                        try_fit(cand)
                if len(fits) == before:      # every neighbour already tried: converged
                    break
        ok = {k: v for k, v in fits.items() if v is not None}
        if not ok:
            self._warnings.append("all ARIMA candidate fits failed; fell back to (0,0,0)")
            order = (0, 0)
            res = self._fit_one(y, 0, 0)
        else:
            order = min(ok, key=lambda k: ok[k].aicc)
            res = ok[order]
        self._res = res
        self._info = {"order": [int(order[0]), 0, int(order[1])], "aicc": float(res.aicc),
                      "n_fits": int(n_fits), "n_train": int(len(y)),
                      "resid": self.resid}
        return self

    # -- prediction
    def predict(self, horizon: int, n_samples: int, seed: int) -> ForecastOut:
        if self._res is None:
            raise ValueError("ARIMAModel.predict called before fit")
        _check_predict_args(horizon, n_samples)
        h, n = int(horizon), int(n_samples)
        rng = np.random.default_rng(seed)
        res = self._res
        with warnings.catch_warnings(), _single_thread():
            warnings.simplefilter("ignore")
            if self.resid == "gaussian":
                sim = np.asarray(res.simulate(h, anchor="end", repetitions=n, rng=rng))  # (h, 1, n)
                steps = sim.reshape(h, n).T
            else:
                steps = self._bootstrap_steps(res, h, n, rng)
        samples = np.cumsum(steps, axis=1) / _SCALE
        return _pack(self.name, samples, self._warnings, dict(self._info))

    @staticmethod
    def _bootstrap_steps(res, h: int, n: int, rng: np.random.Generator) -> np.ndarray:
        from statsmodels.tsa.arima_process import arma2ma
        mean = np.asarray(res.get_forecast(h).predicted_mean, dtype=float)
        ar = np.r_[1.0, -np.asarray(res.arparams, dtype=float)]
        ma = np.r_[1.0, np.asarray(res.maparams, dtype=float)]
        psi = arma2ma(ar, ma, lags=h)                    # psi_0 = 1
        e = np.asarray(res.resid, dtype=float)
        e = e - e.mean()
        draws = e[rng.integers(0, len(e), size=(n, h))]  # (n, h) innovations at T+1..T+h
        out = np.empty((n, h))
        for k in range(h):                               # step k = sum_j psi_{k-j} e_j
            out[:, k] = draws[:, : k + 1] @ psi[: k + 1][::-1]
        return mean[None, :] + out


# --------------------------------------------------------------------------- ETS
class ETSModel:
    """Additive-error ETS on LOG PRICE (percent units relative to the last price).

    Candidates {A,N,N}, {A,A,N}, {A,Ad,N}; no seasonality; chosen by AICc. Forecast samples come
    from statsmodels' ETSResults.simulate(anchor="end"), converted to y_k = sim - last log price.
    Note: ANN has zero drift by construction; a drift enters only if AAN/AAdN wins on AICc.
    """
    name = "ets"
    min_obs = 250
    uses_features = False
    _CANDIDATES = (("ANN", None, False), ("AAN", "add", False), ("AAdN", "add", True))

    def __init__(self, window: int = 1000):
        if window < self.min_obs:
            raise ValueError(f"window must be >= {self.min_obs}")
        self.window = int(window)
        self._res = None
        self._warnings: list[str] = []
        self._info: dict[str, Any] = {}

    def fit(self, frame: pd.DataFrame, ppy: int) -> "ETSModel":
        from statsmodels.tsa.exponential_smoothing.ets import ETSModel as _SMETS
        lp = _log_price(frame, self.min_obs, self.window)
        z = (lp - lp[-1]) * _SCALE            # last value 0; simulated z_k is directly y_k * 100
        self._warnings = []
        best = None
        aiccs: dict[str, float] = {}
        for label, trend, damped in self._CANDIDATES:
            try:
                with warnings.catch_warnings(), _single_thread():
                    warnings.simplefilter("ignore")
                    res = _SMETS(z, error="add", trend=trend, damped_trend=damped,
                                 initialization_method="estimated").fit(disp=False, maxiter=200)
                a = float(res.aicc)
                if not np.isfinite(a):
                    continue
            except Exception:  # noqa: BLE001
                continue
            aiccs[label] = a
            if best is None or a < best[0]:
                best = (a, label, res)
        if best is None:
            raise ValueError("all ETS candidate fits failed")
        a, label, res = best
        self._res = res
        p = {k: float(v) for k, v in zip(res.param_names, np.asarray(res.params))}
        self._info = {"spec": label, "aicc": float(a), "aicc_by_spec": aiccs,
                      "n_fits": len(self._CANDIDATES), "n_train": int(len(z) - 1), "params": p}
        return self

    def predict(self, horizon: int, n_samples: int, seed: int) -> ForecastOut:
        if self._res is None:
            raise ValueError("ETSModel.predict called before fit")
        _check_predict_args(horizon, n_samples)
        h, n = int(horizon), int(n_samples)
        rng = np.random.default_rng(seed)
        with warnings.catch_warnings(), _single_thread():
            warnings.simplefilter("ignore")
            sim = np.asarray(self._res.simulate(h, anchor="end", repetitions=n, rng=rng))
        samples = sim.reshape(h, n).T / _SCALE        # sim - last log price (z already relative)
        return _pack(self.name, samples, self._warnings, dict(self._info))
