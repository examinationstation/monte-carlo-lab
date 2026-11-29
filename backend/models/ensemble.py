"""Ensemble: a linear opinion pool of the other forecasting models (spec section 5).

Design
------
* members: registry names (default random_walk, drift, garch_vol, bayes_drift, arima). "ensemble"
  itself is rejected (no recursion).
* fit(frame, ppy) fits every member on the FULL frame (for the real forecast) and keeps a private
  copy of the frame. The weights are computed LAZILY, in the first predict(h, ...) for a given
  weighting horizon, because fit() does not know the horizon (the weights are CRPS at the requested
  h). They are cached on the instance per horizon (no module-level state).
* Weights come from an INTERNAL rolling-origin evaluation of each member on the frame's OWN recent
  history (models.evaluate.rolling_origin on the frame, which ends at the origin). holdout =
  calib_origins * calib_step + h, so only targets that were fully observed by the origin are
  scored; rolling_origin's actuals beyond the frame end are NaN and are excluded. No row after the
  ensemble's origin is ever read (there is none in the frame).
* method:
    "equal"        w_i = 1/M (no calibration is run).
    "crps_weights" w_i proportional to exp(-CRPS_i / tau), tau = 0.1 * median_i(CRPS_i).
                   Why not inverse-CRPS: members' CRPS usually differ by a few percent, and
                   1/CRPS barely separates 0.020 from 0.030 (0.6 / 0.4). The exponential form is a
                   softmax of the relative CRPS gap: a member 10% above the median gets weight
                   e^-1 relative to the median one, a member 50% worse gets e^-5. tau is a fraction
                   of the median CRPS, so it is scale-free (CRPS is in log-return units, and grows
                   with horizon). tau = 10% of the median keeps weights from collapsing onto one
                   member on the noise of ~20 overlapping calibration origins (the mean CRPS SE is
                   several percent). This is a fixed rule, not tuned on any data.
    "stacking"     minimise the CRPS of the linear pool over the weight simplex (softmax
                   parametrisation, scipy L-BFGS-B, start at equal weights). The CRPS of the pool
                   (mixture of the members' empirical sample distributions) is computed EXACTLY as
                   sum_i w_i A_ij - 1/2 sum_ik w_i w_k D_ikj averaged over calibration origins j,
                   with A_ij = mean|X_i - y_j| and D_ikj = mean|X_i - X_k| (the i = k block uses the
                   n/(n-1) fair correction). This equals the CRPS of pooling samples in proportion to
                   w; it is a convex quadratic in w. Deterministic subsample: S = 100 evenly spaced
                   kept samples per member and origin.
* predict(h, n, seed): linear pool. Member i supplies round(w_i * n) samples (largest-remainder
  rounding so the counts sum to n) from its own predict() with a seed derived from `seed`;
  rows are then shuffled deterministically. Quantiles are exact empirical quantiles of the pool;
  notes["point"] == "median".
* Members that fail during calibration are dropped (warning). If none is left, ValueError. If the
  frame is too short to calibrate at the requested horizon (only possible when h > h_max), the
  weights fall back to equal with a warning.
* calib_origins defaults to 10 (not 20). Measured on 2,500 rows with the default members: 20
  origins cost about 15.5 s of calibration (garch_vol and arima dominate) plus 2.4 s of member
  fits, over the 15 s budget; 12 origins cost 12.5 s (14.9 s in total, too tight). Fewer origins
  means noisier weights, which is why crps_weights uses a soft tau. Raise it where time allows.
* Speed: ARIMA's order search costs about 3 s per fit, so 20 internal fits would take about a
  minute. ARIMA is therefore calibrated with the order it chose in the full-frame fit
  (order=(p, q)), one fit per origin. That order was selected on rows that include the calibration
  windows (but never on rows after the ensemble origin), so ARIMA's calibration CRPS is slightly
  optimistic. It is recorded in notes["calib_arima_order_fixed"].
* min_obs = max(member min_obs) + calib_origins * calib_step + h_max, h_max defaulting to 60.
  With the defaults this is 501 + 50 + 60 = 611 rows. Larger h is allowed; it just calibrates on
  fewer origins if the frame is short.
* uses_features = any(member.uses_features).
"""
from __future__ import annotations

import warnings as _warnings
from typing import Any

import numpy as np
import pandas as pd
from scipy.optimize import minimize

from backtest import Cancelled

from core.types import ForecastOut
from metrics.forecast import crps_samples

from ._common import check_fitted, check_predict_args, forecast_from_samples, validate_frame
from .evaluate import rolling_origin
from .registry import get_model

DEFAULT_MEMBERS = ["random_walk", "drift", "garch_vol", "bayes_drift", "arima"]
METHODS = ("crps_weights", "equal", "stacking")
_CALIB_SEED = 20240611          # fixed: calibration is deterministic, independent of predict seeds
_CALIB_SAMPLES = 200
_STACK_SUB = 100
_TAU_FRAC = 0.1


# --------------------------------------------------------------------------- weight maths
def pool_crps(w: np.ndarray, A: np.ndarray, D: np.ndarray) -> float:
    """Mean over origins of the CRPS of the linear pool with weights w.

    A (M, J): mean|X_i - y_j|.  D (M, M, J): mean|X_i - X_k| (diagonal fair-corrected)."""
    w = np.asarray(w, dtype=float)
    lin = w @ A                                                   # (J,)
    quad = np.einsum("i,ikj,k->j", w, D, w)
    return float(np.mean(lin - 0.5 * quad))


def _softmax(theta: np.ndarray) -> np.ndarray:
    z = theta - theta.max()
    e = np.exp(z)
    return e / e.sum()


def crps_exp_weights(crps: np.ndarray, tau_frac: float = _TAU_FRAC) -> np.ndarray:
    """w_i proportional to exp(-CRPS_i / tau), tau = tau_frac * median(CRPS). Equal if tau <= 0."""
    c = np.asarray(crps, dtype=float)
    tau = tau_frac * float(np.median(c))
    if not np.isfinite(tau) or tau <= 0:
        return np.full(len(c), 1.0 / len(c))
    return _softmax(-(c - c.min()) / tau)


def stacking_weights(A: np.ndarray, D: np.ndarray) -> np.ndarray:
    """Minimise pool_crps over the simplex (softmax parametrisation)."""
    m = A.shape[0]
    eq = np.full(m, 1.0 / m)
    if m == 1:
        return eq
    res = minimize(lambda th: pool_crps(_softmax(th), A, D), np.zeros(m), method="L-BFGS-B")
    w = _softmax(res.x)
    return w if pool_crps(w, A, D) <= pool_crps(eq, A, D) else eq


def _pool_terms(samples: list[np.ndarray], y: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """samples[i]: (J, S) member i's samples per origin; y (J,). Returns A (M, J), D (M, M, J)."""
    m, (j, s) = len(samples), samples[0].shape
    A = np.empty((m, j))
    D = np.empty((m, m, j))
    for i in range(m):
        A[i] = np.abs(samples[i] - y[:, None]).mean(axis=1)
    for i in range(m):
        for k in range(i, m):
            d = np.abs(samples[i][:, :, None] - samples[k][:, None, :]).mean(axis=(1, 2))
            if i == k:
                d = d * s / (s - 1.0)
            D[i, k] = D[k, i] = d
    return A, D


def _counts(w: np.ndarray, n: int) -> np.ndarray:
    """round(w_i n) with largest-remainder correction so that the counts sum to n."""
    raw = np.asarray(w, dtype=float) * n
    c = np.floor(raw).astype(int)
    short = n - int(c.sum())
    if short > 0:
        order = np.argsort(-(raw - c), kind="stable")
        c[order[:short]] += 1
    return c


# --------------------------------------------------------------------------- the model
class Ensemble:
    """Linear pool of member forecasts, weighted by out-of-sample CRPS (see module docstring)."""

    name = "ensemble"
    uses_features = False

    def __init__(self, members: list[str] | None = None, method: str = "crps_weights",
                 calib_origins: int = 10, calib_step: int = 5, horizon_for_weights: int | None = None,
                 h_max: int = 60, member_options: dict[str, dict] | None = None):
        members = list(DEFAULT_MEMBERS if members is None else members)
        if not members:
            raise ValueError("members must not be empty")
        if "ensemble" in members:
            raise ValueError("an ensemble cannot contain 'ensemble'")
        if len(set(members)) != len(members):
            raise ValueError("members must be unique")
        if method not in METHODS:
            raise ValueError(f"method must be one of {METHODS}")
        if int(calib_origins) < 2 or int(calib_step) < 1 or int(h_max) < 1:
            raise ValueError("calib_origins >= 2, calib_step >= 1, h_max >= 1 required")
        if horizon_for_weights is not None and int(horizon_for_weights) < 1:
            raise ValueError("horizon_for_weights must be >= 1")
        self.members = members
        self.method = method
        self.calib_origins = int(calib_origins)
        self.calib_step = int(calib_step)
        self.horizon_for_weights = None if horizon_for_weights is None else int(horizon_for_weights)
        self.h_max = int(h_max)
        self.member_options = {k: dict(v) for k, v in (member_options or {}).items()}
        probes = {n: get_model(n, **self.member_options.get(n, {})) for n in members}
        self.uses_features = bool(any(getattr(p, "uses_features", False) for p in probes.values()))
        self.min_obs = int(max(int(p.min_obs) for p in probes.values())
                           + self.calib_origins * self.calib_step + self.h_max)
        self._fitted = False

    # -- fit
    def fit(self, frame: pd.DataFrame, ppy: int) -> "Ensemble":
        validate_frame(frame, self.min_obs, self.name)
        self._fitted = False
        self.ppy = int(ppy)
        self._frame = frame.copy()                       # private copy; rows <= origin only
        self._cache: dict[int, dict[str, Any]] = {}
        self._fit_warnings: list[str] = []
        fitted: dict[str, Any] = {}
        for n in self.members:
            try:
                fitted[n] = get_model(n, **self.member_options.get(n, {})).fit(frame, self.ppy)
            except Cancelled:
                raise
            except Exception as exc:                     # noqa: BLE001 - any member failure drops it
                self._fit_warnings.append(f"member {n} dropped (fit failed: {exc})")
        if not fitted:
            raise ValueError("ensemble: every member failed to fit")
        self.members_ = fitted
        self._fitted = True
        return self

    # -- calibration (lazy, per weighting horizon)
    def _calib_options(self, name: str) -> dict:
        opts = dict(self.member_options.get(name, {}))
        if name == "arima" and "order" not in opts:
            info = getattr(self.members_[name], "_info", {}) or {}
            o = info.get("order")
            if o is not None and len(o) == 3:
                opts["order"] = (int(o[0]), int(o[2]))
        return opts

    def _calibrate(self, hw: int) -> dict[str, Any]:
        if hw in self._cache:
            return self._cache[hw]
        names = list(self.members_)
        m = len(names)
        warns = list(self._fit_warnings)
        info: dict[str, Any] = {"horizon": hw}
        equal = np.full(m, 1.0 / m)
        if self.method == "equal":
            out = {"names": names, "w": equal, "crps": {}, "warnings": warns, "info": info}
            self._cache[hw] = out
            return out
        n_rows = len(self._frame)
        holdout = self.calib_origins * self.calib_step + hw
        need = max(int(self.members_[n].min_obs) for n in names)
        if n_rows - need - hw < 3 * self.calib_step:
            warns.append("frame too short to calibrate weights at this horizon; equal weights used")
            out = {"names": names, "w": equal, "crps": {}, "warnings": warns, "info": info}
            self._cache[hw] = out
            return out
        recs: dict[str, dict] = {}
        for n in names:
            opts = self._calib_options(n)
            if n == "arima" and "order" in opts and "order" not in self.member_options.get(n, {}):
                info["calib_arima_order_fixed"] = list(opts["order"])
            try:
                with _warnings.catch_warnings():
                    _warnings.simplefilter("ignore")
                    rs = rolling_origin(self._frame, self.ppy, n, hw, holdout, self.calib_step,
                                        _CALIB_SAMPLES, _CALIB_SEED, max_origins=holdout,
                                        model_options=opts, keep_samples=_CALIB_SAMPLES)
                recs[n] = {r.origin: r for r in rs if np.isfinite(r.actual[hw - 1])}
                if not recs[n]:
                    raise ValueError("no calibration origins with an observed target")
            except Cancelled:
                raise
            except Exception as exc:                     # noqa: BLE001
                warns.append(f"member {n} dropped (calibration failed: {exc})")
        if not recs:
            raise ValueError("ensemble: every member failed during calibration")
        common = sorted(set.intersection(*[set(v) for v in recs.values()]))
        if len(common) < 3:
            raise ValueError(f"ensemble: only {len(common)} common calibration origins")
        kept = [n for n in names if n in recs]
        y = np.array([recs[kept[0]][o].actual[hw - 1] for o in common])
        crps = {n: float(np.mean([crps_samples(recs[n][o].samples[:, hw - 1], recs[n][o].actual[hw - 1])
                                  for o in common])) for n in kept}
        info["n_calib_origins"] = len(common)
        info["calib_last_target_row_time"] = str(common[-1])
        c = np.array([crps[n] for n in kept])
        if self.method == "crps_weights":
            w = crps_exp_weights(c)
        else:                                            # stacking
            sub = np.linspace(0, _CALIB_SAMPLES - 1, _STACK_SUB).round().astype(int)
            xs = [np.stack([recs[n][o].samples[:, hw - 1] for o in common])[:, sub] for n in kept]
            A, D = _pool_terms(xs, y)
            w = stacking_weights(A, D)
            info["calib_pool_crps"] = pool_crps(w, A, D)
            info["calib_pool_crps_equal"] = pool_crps(np.full(len(kept), 1.0 / len(kept)), A, D)
            self._pool_A, self._pool_D = A, D            # kept for inspection / tests
        self.calib_records_ = {n: [recs[n][o] for o in common] for n in kept}
        out = {"names": kept, "w": w, "crps": crps, "warnings": warns, "info": info}
        self._cache[hw] = out
        return out

    # -- predict
    def predict(self, horizon: int, n_samples: int, seed: int) -> ForecastOut:
        check_fitted(self)
        h, n = check_predict_args(horizon, n_samples)
        hw = self.horizon_for_weights or h
        cal = self._calibrate(hw)
        names, w = cal["names"], np.asarray(cal["w"], dtype=float)
        counts = _counts(w, n)
        child = np.random.SeedSequence([int(seed), 0xE5]).spawn(len(names) + 1)
        parts, warns = [], list(cal["warnings"])
        for i, nm in enumerate(names):
            if counts[i] == 0:
                continue
            msd = int(child[i].generate_state(1)[0])
            o = self.members_[nm].predict(h, int(max(counts[i], 2)), msd)
            parts.append(np.asarray(o.samples, dtype=np.float64)[: counts[i]])
            warns += [f"{nm}: {x}" for x in o.warnings]
        pool = np.concatenate(parts, axis=0)
        rng = np.random.default_rng(child[-1])
        pool = pool[rng.permutation(len(pool))]
        notes = {"point": "median", "method": self.method, "members": names,
                 "weights": {nm: float(w[i]) for i, nm in enumerate(names)},
                 "calib_crps": cal["crps"], "counts": {nm: int(counts[i]) for i, nm in enumerate(names)},
                 "calib_origins": self.calib_origins, "calib_step": self.calib_step, **cal["info"]}
        return forecast_from_samples(self.name, pool, point="median", notes=notes, warnings=warns)
