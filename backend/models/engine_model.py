"""EngineModel: any single-asset MC engine from engines.registry as a forecast Model (contract rev 4).

Target (as every model): y_k = log(adj_close[t+k] / adj_close[t]), k = 1..h, t = LAST row of the frame
given to fit(). The engine is fitted on the daily log returns of `adj_close` (same ppy stamping as
api.services.simulate._fit; the FitResult, including `state` for needs_state engines, is kept) and
predict() simulates from S0 = 1, so the engine's own drift convention applies unchanged (sample drift
mean(r) + var(r)/2 for the plain engines, project rule). `min_obs` counts FRAME ROWS: engine.min_obs + 1.

Not in models.registry (it is not a ModelName): the forecast service builds it directly and scores it
under the name "mc:<engine>". Multi-asset engines (copula) are rejected with ValueError.
"""
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

from core.types import FORECAST_QUANTILES, ForecastOut, log_returns
from engines._arch import _single_thread
from engines.registry import get_engine

PREFIX = "mc:"


class EngineModel:
    uses_features = False

    def __init__(self, engine: str = "gbm", window: int | None = None, **engine_options: Any):
        eng = get_engine(engine, **engine_options)          # KeyError / NotImplementedError pass through
        if getattr(eng, "multi_asset", False):
            raise ValueError(f"engine {engine!r} is multi-asset and cannot be scored as a single-asset forecast")
        self.engine_name = engine
        self.name = f"{PREFIX}{engine}"
        self.window = window
        self._engine = eng
        self.min_obs = int(eng.min_obs) + 1
        self._fit = None
        self._ppy = 252
        self._n = 0

    def fit(self, frame: pd.DataFrame, ppy: int) -> "EngineModel":
        if "adj_close" not in frame.columns:
            raise ValueError("frame needs an 'adj_close' column")
        if len(frame) < self.min_obs:
            raise ValueError(f"{self.name}: need >= {self.min_obs} observations (frame rows), got {len(frame)}")
        r = log_returns(frame["adj_close"])
        if self.window is not None:
            r = r.iloc[-int(self.window):]
        r.attrs["periods_per_year"] = int(ppy)
        with _single_thread():
            self._fit = self._engine.fit(r)
        self._ppy, self._n = int(ppy), int(len(r))
        return self

    def predict(self, horizon: int, n_samples: int, seed: int) -> ForecastOut:
        if self._fit is None:
            raise ValueError("EngineModel.predict called before fit")
        h, n = int(horizon), int(n_samples)
        if h < 1 or n < 1:
            raise ValueError("horizon and n_samples must be >= 1")
        res = self._engine.simulate(self._fit, 1.0, h, n, int(seed))
        paths = np.asarray(res.paths, dtype=np.float64)
        samples = np.ascontiguousarray(np.log(paths[:, 1:] / paths[:, :1]), dtype=np.float64)
        q = {lv: np.quantile(samples, lv, axis=0) for lv in FORECAST_QUANTILES}
        warns = list(dict.fromkeys(list(self._fit.warnings) + list(res.warnings)))
        notes = {"point": "median", "engine": self.engine_name, "window": self._n, "ppy": self._ppy}
        return ForecastOut(model=self.name, point=q[0.50].copy(), quantiles=q, samples=samples,
                           warnings=warns, notes=notes)
