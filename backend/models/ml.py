"""Direct multi-horizon quantile models on technical features (contract rev 4).

QuantileReg          "quantile_reg"   linear quantile regression (statsmodels IRLS) per level and knot
LightGBMQuantile     "lightgbm"       LGBMRegressor(objective="quantile") per level and knot
RandomForestQuantile "random_forest"  quantile regression forest (Meinshausen 2006) on sklearn's forest

COMMON DESIGN
-------------
* Features: models.features (uses_features = True, min_obs = 300 frame rows; the warm-up drops about
  126 rows). Training set = make_supervised(frame, ppy, h) on the frame ENDING AT THE ORIGIN, so the
  purge rule holds (every training target lies inside the frame). The query is
  latest_features(frame, ppy), the feature row at the origin. Nothing else is read.
* DIRECT models: the target of horizon h is y_k = ln p[t+k] - ln p[t], k = 1..h. predict() receives
  the horizon, so fit() only stores the frame and validates it (features at the origin must exist);
  the training happens LAZILY in predict() for the requested horizon and is CACHED per horizon
  (so repeated predict calls and different seeds reuse the same fit; the fit is deterministic and
  the seed only drives the sampling). Consequence: OriginRecord.fit_seconds (which times fit() only)
  is ~0 for these models; the cost sits in the first predict() call.
* KNOTS (QuantileReg, LightGBMQuantile): fitting all k = 1..h is too slow, so the models are fit at a
  subset of horizons (`horizon_knots`, always including h) and the quantiles at the other k are
  interpolated: q_k / sqrt(k) is interpolated linearly in sqrt(k) between the neighbouring knots
  (exact for a pure-volatility q ~ sqrt(k) and for a pure-drift q ~ k scaling). Targets are fit as
  z = 100 * y_k / sqrt(k) (a positive rescaling, quantile-equivariant, keeps the numerics well scaled).
* SAMPLES: quantiles are predicted on a grid of levels, sorted across levels per k (this removes
  quantile crossing), and samples are drawn by inverse transform: u ~ U(0,1), x = Q_k(u) with linear
  interpolation between levels and LINEAR TAIL EXTRAPOLATION beyond the outermost level using the
  slope of the outermost segment, with the extension clipped to TAIL_CAP (0.5) times the distance
  between the outermost quantiles. THE JOINT PATH across k uses ONE uniform per sample path shared
  by all horizons (a comonotone copula across k): path ranks are the same at every k, so paths are
  monotone in rank. This is an APPROXIMATION: each marginal y_k is right (if the quantile model is),
  the dependence between horizons is not modelled (it overstates the correlation of y_k and y_j and
  the step returns y_k - y_{k-1} are not realistic on single paths).
  RandomForestQuantile instead resamples whole training PATHS (y_1..y_h) from the forest's weights,
  so its joint structure is the empirical one (no copula).
* Features are not standardised for the trees. QuantileReg standardises with the TRAINING rows' mean
  and std, drops zero-variance columns and the last day-of-week dummy (collinear with the intercept),
  and clips the standardised values to +-5 (training and query) so one extreme feature cannot
  extrapolate a linear model wildly.
* Randomness only through np.random.default_rng(seed) in predict(); library seeds are fixed (0).
  Every library fit is wrapped in engines._arch._single_thread().
* The point forecast is the sample MEDIAN (notes["point"] == "median"). No drift term is imposed:
  the models learn the conditional location from the features (an intercept in the linear model).
"""
from __future__ import annotations

import warnings

import numpy as np
import pandas as pd

from core.types import ForecastOut
from engines._arch import _single_thread

from ._common import check_fitted, check_predict_args, forecast_from_samples, validate_frame
from .features import latest_features, make_supervised

TAIL_CAP = 0.5            # max tail extension, as a fraction of the (outer quantile) range
MIN_TRAIN_ROWS = 100      # fewer training rows than this -> ValueError (e.g. a very long horizon)
Z_SCALE = 100.0

# 13 levels, symmetric, containing the 5/25/50/75/95 quantiles of FORECAST_QUANTILES exactly
LEVELS_13 = (0.02, 0.05, 0.10, 0.18, 0.25, 0.35, 0.50, 0.65, 0.75, 0.82, 0.90, 0.95, 0.98)
# 7 levels for the boosted trees (the cost is levels x knots fits)
LEVELS_7 = (0.02, 0.05, 0.25, 0.50, 0.75, 0.95, 0.98)

_KNOTS_FEW = (1, 5, 10, 20, 40, 60, 120, 252)


def _knots(h: int, candidates) -> list[int]:
    ks = sorted({int(k) for k in candidates if 1 <= int(k) < h} | {int(h)})
    return ks


def interpolate_in_sqrt_k(knots: list[int], Qknot: np.ndarray, h: int) -> np.ndarray:
    """Qknot (n_knots, L) quantiles at the knot horizons (any scaling constant) -> (h, L) for k = 1..h.

    q_k / sqrt(k) is linear in sqrt(k) between knots (h is always a knot, so no extrapolation)."""
    ks = np.asarray(knots, dtype=float)
    r = Qknot / np.sqrt(ks)[:, None]
    grid = np.arange(1, h + 1, dtype=float)
    out = np.empty((h, Qknot.shape[1]))
    for j in range(Qknot.shape[1]):
        out[:, j] = np.interp(np.sqrt(grid), np.sqrt(ks), r[:, j]) * np.sqrt(grid)
    return out


def inverse_transform_samples(levels, Q: np.ndarray, u: np.ndarray, cap: float = TAIL_CAP) -> np.ndarray:
    """Draw samples x[i, k] = Q_k(u_i): linear interpolation between levels, linear tail extrapolation.

    levels (L,) ascending in (0,1); Q (h, L) quantiles per horizon (made monotone by sorting);
    u (n,) uniforms in (0,1) SHARED across horizons (comonotone). Beyond the outer level the
    quantile function is extended with the slope of the outermost segment, the extension limited to
    cap * (Q[-1] - Q[0]). Returns (n, h) float64."""
    lv = np.asarray(levels, dtype=float)
    Q = np.sort(np.asarray(Q, dtype=float), axis=1)
    u = np.asarray(u, dtype=float)
    lo, hi = u < lv[0], u > lv[-1]
    h = Q.shape[0]
    out = np.empty((u.size, h))
    for k in range(h):
        q = Q[k]
        s = np.interp(u, lv, q)
        width = q[-1] - q[0]
        if lo.any():
            slope = (q[1] - q[0]) / (lv[1] - lv[0])
            s[lo] = q[0] - np.minimum((lv[0] - u[lo]) * slope, cap * width)
        if hi.any():
            slope = (q[-1] - q[-2]) / (lv[-1] - lv[-2])
            s[hi] = q[-1] + np.minimum((u[hi] - lv[-1]) * slope, cap * width)
        out[:, k] = s
    return out


# --------------------------------------------------------------------------- shared base
class _DirectModel:
    """Lazy per-horizon training on make_supervised, deterministic, cached per horizon."""

    name = "ml"
    min_obs = 300
    uses_features = True

    def __init__(self):
        self._fitted = False

    # -- protocol
    def fit(self, frame: pd.DataFrame, ppy: int):
        validate_frame(frame, self.min_obs, self.name)
        self._fitted = False
        self._frame = frame.copy()
        self.ppy = int(ppy)
        self._x0 = latest_features(self._frame, self.ppy)        # ValueError if NaN at the origin
        self._cache: dict[int, dict] = {}
        self.n_rows_ = len(frame)
        self._fitted = True
        return self

    def predict(self, horizon: int, n_samples: int, seed: int) -> ForecastOut:
        check_fitted(self)
        h, n = check_predict_args(horizon, n_samples)
        art = self._artifacts(h)
        rng = np.random.default_rng(seed)
        samples = self._draw(art, h, n, rng)
        notes = dict(art["notes"])
        notes.update({"point": "median", "horizon": h, "n_train": art["n_train"]})
        return forecast_from_samples(self.name, samples, point="median", notes=notes,
                                     warnings=list(art["warnings"]))

    # -- internals
    def _artifacts(self, h: int) -> dict:
        if h not in self._cache:
            X, Y = make_supervised(self._frame, self.ppy, h)       # purge rule: frame ends at origin
            if len(X) < MIN_TRAIN_ROWS:
                raise ValueError(f"{self.name}: only {len(X)} training rows for horizon {h} "
                                 f"(need >= {MIN_TRAIN_ROWS}); use a shorter horizon or more history")
            with _single_thread(), warnings.catch_warnings():
                warnings.simplefilter("ignore")
                art = self._train(X, Y, self._x0[X.columns], h)
            art["n_train"] = int(len(X))
            art.setdefault("warnings", [])
            if len(X) < 250:
                art["warnings"] = list(art["warnings"]) + [f"short training set ({len(X)} rows)"]
            self._cache[h] = art
        return self._cache[h]

    def _train(self, X: pd.DataFrame, Y: pd.DataFrame, x0: pd.Series, h: int) -> dict:  # pragma: no cover
        raise NotImplementedError

    def _draw(self, art: dict, h: int, n: int, rng: np.random.Generator) -> np.ndarray:
        u = rng.random(n)                       # ONE uniform per path, shared by all k (comonotone)
        u = np.clip(u, 1e-12, 1.0 - 1e-12)
        return inverse_transform_samples(art["levels"], art["Q"], u)

    def quantile_grid(self, horizon: int):
        """(levels, Q) with Q (horizon, L) = fitted conditional quantiles of y_k at the origin, in
        log-return units, sorted over levels. Only for the grid models (QuantileReg, LightGBMQuantile)."""
        check_fitted(self)
        art = self._artifacts(int(horizon))
        if "Q" not in art:
            raise NotImplementedError(f"{self.name} has no quantile grid")
        return np.asarray(art["levels"]), art["Q"].copy()

    def _grid_artifacts(self, levels, knots, Qz: np.ndarray, h: int, extra: dict) -> dict:
        """Qz (n_knots, L) fitted in z units -> sorted, interpolated (h, L) log-return grid."""
        Qz = np.sort(Qz, axis=1)                                   # fix crossing at the knots
        qk = Qz / Z_SCALE * np.sqrt(np.asarray(knots, dtype=float))[:, None]   # y_k quantiles
        Q = interpolate_in_sqrt_k(knots, qk, h)                    # log-return units, k = 1..h
        Q = np.sort(Q, axis=1)
        notes = {"levels": [float(v) for v in levels], "knots": [int(k) for k in knots],
                 "samples": "inverse transform of the quantile grid, comonotone across horizons",
                 "tail_cap": TAIL_CAP}
        notes.update(extra)
        return {"levels": tuple(float(v) for v in levels), "Q": Q, "notes": notes}


def _targets(Y: pd.DataFrame, knots) -> np.ndarray:
    return np.column_stack([Z_SCALE * Y[f"y_{k}"].to_numpy() / np.sqrt(k) for k in knots])


CAL_FRACTION = 0.2        # share of the purged training rows held out for self-calibration
CAL_ALPHA = 0.10          # target miscoverage of the 5-95 interval that is recalibrated
MIN_CAL_ROWS = 60


class _GridModel(_DirectModel):
    """Models that fit a quantile grid. Subclasses implement
    `_grid_predict(X, Z, Xq) -> (len(Xq), n_knots, L)` (z units): fit on (X, Z), predict at Xq.

    SELF-CALIBRATION (`self_calibrate=True`, no lookahead): quantile learners under-disperse out of
    sample. The last 20% of the purged training rows (time ordered) are held out; the model is fit on
    the earlier rows only, leaving a gap of h rows (the purge between the parts, so no fit target
    overlaps a holdout feature/target window), and the CQR nonconformity (Romano et al. 2019)
    E_i = max(q05(x_i) - z_i, z_i - q95(x_i)) is measured on the holdout per knot. The grid is then
    widened by s = the (1 - alpha)(1 + 1/n) empirical quantile of E (alpha = 0.10; s may be negative,
    which tightens): levels below 0.5 move down by s, levels above 0.5 up by s, the median stays.
    The reported model is REFIT on all training rows and the shifts s from the fit-part model are
    applied to it (slightly conservative: the full fit has more data). Overlapping targets make the
    holdout scores serially dependent, so the finite-sample guarantee is only approximate."""

    self_calibrate = True

    def _train(self, X, Y, x0, h):
        knots = _knots(h, self.horizon_knots)
        Z = _targets(Y, knots)
        Xq = x0.to_frame().T.astype(float)
        P = self._grid_predict(X, Z, Xq)[0]                       # (K, L) at the origin, all rows
        extra = dict(self._extra)
        n = len(X)
        nh = int(round(CAL_FRACTION * n))
        nfit = n - nh - h
        extra["self_calibrate"] = bool(self.self_calibrate)
        if self.self_calibrate and nh >= MIN_CAL_ROWS and nfit >= MIN_TRAIN_ROWS:
            Ph = np.sort(self._grid_predict(X.iloc[:nfit], Z[:nfit], X.iloc[n - nh:]), axis=2)
            lv = np.asarray(self.levels)
            ilo, ihi = int(np.argmin(np.abs(lv - CAL_ALPHA / 2))), int(np.argmin(np.abs(lv - (1 - CAL_ALPHA / 2))))
            zt = Z[n - nh:]                                        # (nh, K)
            E = np.maximum(Ph[:, :, ilo] - zt, zt - Ph[:, :, ihi])
            level = min(1.0, (1 - CAL_ALPHA) * (1 + 1.0 / nh))
            s = np.quantile(E, level, axis=0, method="higher")     # (K,)
            P = np.sort(P, axis=1)
            sign = np.sign(lv - 0.5)[None, :]
            P = P + sign * s[:, None]
            extra.update({"calibration_shift_z": [float(v) for v in s], "calibration_rows": int(nh),
                          "calibration_purge_gap": int(h)})
        self._extra = {}
        return self._grid_artifacts(self.levels, knots, P, h, extra)


# --------------------------------------------------------------------------- linear quantile regression
class QuantileReg(_GridModel):
    """Linear quantile regression of y_k on the standardised technical features, one fit per level
    and knot horizon (statsmodels QuantReg IRLS, ~10x faster than sklearn's HiGHS, which takes
    0.43 s per fit here). IRLS stops at p_tol 1e-4: the fitted quantile at the origin then differs
    from the exact LP solution by ~0.001-0.006 in z units (checked against HiGHS), far below its
    sampling error. `self_calibrate` (default False, see _GridModel): QR is already calibrated on a
    well-specified DGP with >= 1000 rows, so it is off by default; see the tests for the numbers."""

    name = "quantile_reg"

    def __init__(self, levels=LEVELS_13, horizon_knots=_KNOTS_FEW, clip: float = 5.0,
                 max_iter: int = 2000, p_tol: float = 1e-4, self_calibrate: bool = False):
        super().__init__()
        self.self_calibrate = bool(self_calibrate)
        self.levels = tuple(float(v) for v in levels)
        self.horizon_knots = tuple(int(k) for k in horizon_knots)
        self.clip, self.max_iter, self.p_tol = float(clip), int(max_iter), float(p_tol)
        if not self.levels or sorted(self.levels) != list(self.levels) or not 0 < self.levels[0] \
                or self.levels[-1] >= 1 or len(self.levels) < 2:
            raise ValueError("levels must be >= 2 ascending values in (0, 1)")

    def _design(self, X: pd.DataFrame):
        """Columns kept, training mean/std, and the standardised+clipped training matrix."""
        cols = [c for c in X.columns if c != "dow_4"]
        A = X[cols].to_numpy(dtype=float)
        mu, sd = A.mean(axis=0), A.std(axis=0)
        keep = sd > 1e-12
        cols = [c for c, k in zip(cols, keep) if k]
        return cols, mu[keep], sd[keep]

    def _grid_predict(self, X, Z, Xq):
        from statsmodels.regression.quantile_regression import QuantReg
        cols, mu, sd = self._design(X)
        A = np.clip((X[cols].to_numpy(float) - mu) / sd, -self.clip, self.clip)
        Aq = np.clip((Xq[cols].to_numpy(float) - mu) / sd, -self.clip, self.clip)
        D = np.column_stack([np.ones(len(A)), A])
        Dq = np.column_stack([np.ones(len(Aq)), Aq])
        out = np.empty((len(Dq), Z.shape[1], len(self.levels)))
        for i in range(Z.shape[1]):
            for j, tau in enumerate(self.levels):
                beta = QuantReg(Z[:, i], D).fit(q=tau, max_iter=self.max_iter, p_tol=self.p_tol).params
                out[:, i, j] = Dq @ np.asarray(beta)
        self._extra = {"features": cols, "fit": "statsmodels QuantReg (IRLS)", "clip_std": self.clip}
        return out


# --------------------------------------------------------------------------- LightGBM
class LightGBMQuantile(_GridModel):
    """LightGBM quantile regression (objective="quantile", alpha = level), one booster per level and
    knot horizon. Conservative settings: num_leaves 7, min_child_samples 150 (the brief's 15 / 50 gave
    90% intervals that covered only 76-82% on a GARCH DGP with 1000 training rows: boosted quantile
    trees overfit the tails, so the regularisation was raised for calibration, not for accuracy),
    subsample 0.8 (bagging, seed 0), deterministic, one thread, max_bin 63. n_estimators 150 /
    learning_rate 0.07 (instead of 200 / 0.05) and 7 levels, to keep fit+predict at h = 20 near 3 s;
    knots 1, 5, 10, 20, ... and h. `self_calibrate=True` (default) adds the holdout CQR widening of
    _GridModel (it doubles the fit cost)."""

    name = "lightgbm"

    def __init__(self, levels=LEVELS_7, horizon_knots=_KNOTS_FEW, n_estimators: int = 150,
                 learning_rate: float = 0.07, num_leaves: int = 7, min_child_samples: int = 150,
                 subsample: float = 0.8, max_bin: int = 63, random_state: int = 0,
                 self_calibrate: bool = True):
        super().__init__()
        self.self_calibrate = bool(self_calibrate)
        self.levels = tuple(float(v) for v in levels)
        self.horizon_knots = tuple(int(k) for k in horizon_knots)
        self.n_estimators, self.learning_rate = int(n_estimators), float(learning_rate)
        self.num_leaves, self.min_child_samples = int(num_leaves), int(min_child_samples)
        self.subsample, self.max_bin, self.random_state = float(subsample), int(max_bin), int(random_state)
        if len(self.levels) < 2 or sorted(self.levels) != list(self.levels) or not 0 < self.levels[0] \
                or self.levels[-1] >= 1:
            raise ValueError("levels must be >= 2 ascending values in (0, 1)")

    def _grid_predict(self, X, Z, Xq):
        import lightgbm as lgb
        A = X.to_numpy(float)
        Aq = Xq.to_numpy(float)
        out = np.empty((len(Aq), Z.shape[1], len(self.levels)))
        ds = lgb.Dataset(A, label=Z[:, 0], params={"max_bin": self.max_bin, "verbose": -1},
                         free_raw_data=False)
        ds.construct()
        for i in range(Z.shape[1]):
            ds.set_label(Z[:, i])                               # binning is shared across fits
            for j, tau in enumerate(self.levels):
                params = dict(objective="quantile", alpha=tau, num_leaves=self.num_leaves,
                              learning_rate=self.learning_rate, min_data_in_leaf=self.min_child_samples,
                              bagging_fraction=self.subsample, bagging_freq=1, seed=self.random_state,
                              deterministic=True, force_row_wise=True, num_threads=1, verbose=-1,
                              max_bin=self.max_bin)
                booster = lgb.train(params, ds, num_boost_round=self.n_estimators)
                out[:, i, j] = booster.predict(Aq)
        self._extra = {"features": list(X.columns), "n_estimators": self.n_estimators,
                       "learning_rate": self.learning_rate}
        return out


# --------------------------------------------------------------------------- quantile regression forest
class RandomForestQuantile(_DirectModel):
    """Quantile regression forest (Meinshausen 2006) on sklearn's RandomForestRegressor.

    ONE multi-output forest per horizon: the targets are z_k = 100 y_k / sqrt(k) at the knot horizons
    (1, 5, 10, 20, ..., h; every knot weighs the same in the split criterion). The conditional
    distribution at the origin is the weighted empirical distribution of the training PATHS
    (y_1..y_h): training row j gets weight w_j = (1/T) sum_trees 1{j in the leaf of x_origin} /
    |leaf| (all training rows are used, not only the in-bag ones, as in the original paper).
    Samples are whole training paths drawn with those weights (no copula; the joint structure over k
    is the empirical one). Deviation from "one forest per k": a single multi-output forest is ~4x
    cheaper and gives consistent weights across k. n_estimators 200, min_samples_leaf 20,
    max_features 1/3 (speed and tree decorrelation), random_state 0, n_jobs 1."""

    name = "random_forest"

    def __init__(self, n_estimators: int = 200, min_samples_leaf: int = 20, max_features: float = 1 / 3,
                 horizon_knots=(1, 5, 10, 20, 40, 60, 120, 252), random_state: int = 0):
        super().__init__()
        self.n_estimators, self.min_samples_leaf = int(n_estimators), int(min_samples_leaf)
        self.max_features, self.random_state = max_features, int(random_state)
        self.horizon_knots = tuple(int(k) for k in horizon_knots)

    def _train(self, X, Y, x0, h):
        from sklearn.ensemble import RandomForestRegressor
        A = X.to_numpy(float)
        a0 = x0.to_numpy(float)[None, :]
        knots = _knots(h, self.horizon_knots)
        Z = _targets(Y, knots)
        rf = RandomForestRegressor(n_estimators=self.n_estimators, min_samples_leaf=self.min_samples_leaf,
                                   max_features=self.max_features, random_state=self.random_state,
                                   n_jobs=1)
        rf.fit(A, Z)
        leaves = rf.apply(A)                                    # (n, T)
        match = leaves == rf.apply(a0)                          # (n, T): same leaf as the origin
        w = (match / match.sum(axis=0)).sum(axis=1) / match.shape[1]
        w = w / w.sum()
        ess = float(1.0 / np.sum(w * w))
        notes = {"features": list(X.columns), "knots": [int(k) for k in knots],
                 "n_estimators": self.n_estimators, "min_samples_leaf": self.min_samples_leaf,
                 "effective_sample_size": ess,
                 "samples": "weighted resampling of training paths (Meinshausen 2006), no copula"}
        return {"w_cdf": np.cumsum(w), "paths": Y.to_numpy(float), "notes": notes}

    def _draw(self, art, h, n, rng):
        cdf = art["w_cdf"]
        idx = np.searchsorted(cdf, rng.random(n) * cdf[-1], side="right")
        idx = np.minimum(idx, len(cdf) - 1)
        return art["paths"][idx]
