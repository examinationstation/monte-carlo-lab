"""Gaussian hidden-Markov regime-switching model of daily log returns.

Model (Hamilton 1989)
---------------------
A hidden Markov chain s_t in {0..K-1} with transition matrix P (P[i, j] = Pr(s_{t+1}=j | s_t=i))
drives the daily LOG return:

    r_t | s_t = s  ~  N(mean_s, vol_s^2)          simulated as  r_t = mean_s + vol_s * Z_t

Fitting: hmmlearn ``GaussianHMM`` (covariance_type="diag", EM / Baum-Welch, n_iter >= 200) with
several random restarts; the restart with the best log-likelihood is kept. Seeds are fixed
(``seed`` + restart index) so a fit is deterministic. Returns are fitted in PERCENT internally
(numerical conditioning of the variance floor) and converted back to decimals.

LABEL SWITCHING is removed after the fit by sorting the states with a deterministic key:
  * K = 2: ascending mean.
  * K = 3: the highest-variance state is "crisis" and goes FIRST; the other two follow in
    ascending mean (order of every array and every state id).
LABELS (honesty rule): for the two non-crisis states, "bear"/"bull" (lower/higher mean) are used
only when the means have opposite signs; if both means share a sign the states are labelled
"high-vol" / "low-vol" by volatility (array order stays ascending-mean).
means, vols, startprob, transmat and the Viterbi / posterior outputs are permuted consistently.

Units and drift convention (EXCEPTION)
--------------------------------------
Params are DAILY decimals. ``means`` are fitted on LOG returns and are used directly as the
log-drift per step. This is an EXCEPTION to the arithmetic-mu convention of the other engines
(E[S_t] = S0 exp(mu t)): here E[log S_t / S0] = sum of the state means, and the arithmetic
drift per state is mean_s + vol_s^2 / 2.

Initial state: the FILTERED probability of the last historical day (``p_last``, from
predict_proba, which at the last observation equals the filtered posterior), stored in params so
a params-only simulation works. If ``p_last`` is absent the stationary distribution is used.

Annualised numbers in fit.history use core.types.ppy_of(returns) periods per year (the service
stamps returns.attrs["periods_per_year"]: 252 equity, 365 crypto), recorded as "ann_periods".

Model selection: ``HMM(n_states="auto")`` fits K = 2 and 3 and keeps the lower BIC
(BIC = -2 logL + p ln n, p = (K-1) + K(K-1) + 2K); the choice is recorded in history.

Reference: Hamilton, J.D. (1989), "A New Approach to the Economic Analysis of Nonstationary Time
Series and the Business Cycle", Econometrica 57(2), 357-384.
"""
from __future__ import annotations

import warnings as _warnings
from typing import Any

import numpy as np
import pandas as pd

from core.types import EngineResult, FitResult, ProgressFn, ppy_of
from engines._util import CONSTANT_WARNING, check_returns, is_near_constant, log_paths_to_price
from engines.rng import Streams

MAX_CHUNK_CELLS = 2_000_000
MAX_VOL_DAILY = 0.5
_PCT = 100.0
_FITTED_EXTRAS = frozenset({"n_states", "n_obs", "p_last", "loglik", "bic"})
_ROW_TOL = 1e-6


def _pair_labels(m_lo: float, m_hi: float, v_lo: float, v_hi: float) -> list[str]:
    """Labels for two states ordered by ascending mean: bear/bull only when the means have
    opposite signs, otherwise 'high-vol'/'low-vol' by volatility (a positive-mean 'bear'
    would be misleading)."""
    if m_lo < 0.0 < m_hi:
        return ["bear", "bull"]
    return ["high-vol", "low-vol"] if v_lo >= v_hi else ["low-vol", "high-vol"]


def _labels(means: np.ndarray, vols: np.ndarray) -> list[str]:
    """Labels for the already-sorted arrays (see module docstring)."""
    if len(means) == 2:
        return _pair_labels(means[0], means[1], vols[0], vols[1])
    return ["crisis"] + _pair_labels(means[1], means[2], vols[1], vols[2])


def _sort_order(means: np.ndarray, vols: np.ndarray) -> list[int]:
    """Old-state indices in the stable output order (see module docstring)."""
    k = len(means)
    if k == 2:
        return [int(i) for i in np.argsort(means, kind="stable")]
    crisis = int(np.argmax(vols))
    rest = [i for i in np.argsort(means, kind="stable") if i != crisis]
    return [crisis] + [int(i) for i in rest]


def _stationary(P: np.ndarray) -> np.ndarray:
    """Stationary distribution: left eigenvector of P for eigenvalue 1 (or solve (P^T-I)pi=0)."""
    k = P.shape[0]
    A = np.vstack([P.T - np.eye(k), np.ones(k)])
    b = np.zeros(k + 1)
    b[-1] = 1.0
    pi = np.linalg.lstsq(A, b, rcond=None)[0]
    pi = np.clip(pi, 0.0, None)
    return pi / pi.sum()


class HMM:
    """Gaussian K-state HMM on daily log returns. See module docstring."""

    name = "hmm"
    # n_states is deliberately NOT overridable (it fixes the shape of the other three); choose it
    # via the constructor: get_engine("hmm", n_states=2|3|"auto"). It is still reported in params.
    param_keys = frozenset({"means", "vols", "transition_matrix"})
    supports_antithetic = False
    supports_qmc = False
    multi_asset = False
    min_obs = 500

    def __init__(self, n_states: int | str = 2, n_restarts: int = 5, n_iter: int = 300, seed: int = 12345):
        if n_states not in (2, 3, "auto"):
            raise ValueError("n_states must be 2, 3 or 'auto'")
        if n_restarts < 1 or n_iter < 200:
            raise ValueError("need n_restarts >= 1 and n_iter >= 200")
        self.n_states = n_states
        self.n_restarts = int(n_restarts)
        self.n_iter = int(n_iter)
        self.seed = int(seed)

    # ------------------------------------------------------------------ fitting
    def _fit_k(self, X: np.ndarray, k: int) -> tuple[Any, float, bool]:
        from hmmlearn.hmm import GaussianHMM

        best, best_ll, conv = None, -np.inf, False
        for i in range(self.n_restarts):
            m = GaussianHMM(n_components=k, covariance_type="diag", n_iter=self.n_iter, tol=1e-4,
                            min_covar=1e-4, random_state=self.seed + 1000 * k + i)
            try:
                with _warnings.catch_warnings():
                    _warnings.simplefilter("ignore")
                    m.fit(X)
                    ll = float(m.score(X))
            except Exception:
                continue
            if np.isfinite(ll) and ll > best_ll:
                best, best_ll, conv = m, ll, bool(m.monitor_.converged)
        if best is None:
            raise ValueError("HMM fit failed for every restart; check the return series")
        return best, best_ll, conv

    @staticmethod
    def _bic(ll: float, k: int, n: int) -> float:
        p = (k - 1) + k * (k - 1) + 2 * k
        return float(-2.0 * ll + p * np.log(n))

    def fit(self, returns: pd.Series | pd.DataFrame) -> FitResult:
        if isinstance(returns, pd.DataFrame):
            raise ValueError("hmm is single-asset: pass a Series of daily log returns")
        r = check_returns(returns, self.min_obs)
        n = int(r.size)
        X = (r * _PCT).reshape(-1, 1)
        warns: list[str] = []
        if is_near_constant(r):
            warns.append(f"hmm: {CONSTANT_WARNING}")

        cands = [2, 3] if self.n_states == "auto" else [int(self.n_states)]
        fits = {}
        for k in cands:
            model, ll, conv = self._fit_k(X, k)
            # GaussianHMM.score returns the TOTAL log-likelihood of X
            fits[k] = (model, ll, conv, self._bic(ll, k, n))
        k =min(fits, key=lambda j: fits[j][3])
        model, ll, conv, _ = fits[k]
        # report likelihood/BIC for the decimal-return density (Jacobian of the x100 rescaling)
        ll = ll + n * np.log(_PCT)
        bic = self._bic(ll, k, n)
        fits = {j: (m, l, c, b + (-2.0 * n * np.log(_PCT))) for j, (m, l, c, b) in fits.items()}
        if not conv:
            warns.append("HMM EM did not reach the tolerance within n_iter; using the best restart")

        means = model.means_[:, 0] / _PCT
        vols = np.sqrt(model.covars_.reshape(k, -1)[:, 0]) / _PCT
        order = _sort_order(means, vols)
        inv = np.empty(k, dtype=int)
        inv[order] = np.arange(k)
        means, vols = means[order], vols[order]
        P = model.transmat_[np.ix_(order, order)]
        P = P / P.sum(axis=1, keepdims=True)
        with _warnings.catch_warnings():
            _warnings.simplefilter("ignore")
            post = model.predict_proba(X)
            vit = model.predict(X)
        p_last = post[-1][order]
        p_last = p_last / p_last.sum()
        hist_states = inv[vit].astype(int)

        if k == 3 and int(np.argmax(vols)) != 0:  # cannot happen by construction
            warns.append("internal: crisis state is not the highest-vol state")
        occ = np.bincount(hist_states, minlength=k) / n
        if (occ < 0.02).any():
            warns.append("a regime occupies < 2% of the Viterbi path; consider n_states=2")
        if (np.diag(P) > 0.999).any():
            warns.append("a regime is almost absorbing (p_ii > 0.999)")

        pii = np.diag(P)
        with np.errstate(divide="ignore"):
            durations = np.where(pii < 1.0, 1.0 / (1.0 - pii), np.inf)
        durations_json = [float(d) if np.isfinite(d) else None for d in durations]
        ann = ppy_of(returns)
        sqa = float(np.sqrt(ann))
        pi = _stationary(P)
        labels = _labels(means, vols)

        params = {
            "n_states": int(k),
            "means": [float(x) for x in means],
            "vols": [float(x) for x in vols],
            "transition_matrix": [[float(x) for x in row] for row in P],
            "p_last": [float(x) for x in p_last],
            "n_obs": n,
            "loglik": float(ll),
            "bic": float(bic),
        }
        history = {
            "labels": labels,
            "transition_matrix": params["transition_matrix"],
            "history_states": [int(s) for s in hist_states],
            "state_means": params["means"],
            "state_vols": params["vols"],
            "state_means_ann": [float(x * ann) for x in means],
            "state_vols_ann": [float(x * sqa) for x in vols],
            "ann_periods": ann,
            "expected_durations": durations_json,
            "stationary_distribution": [float(x) for x in pi],
            "p_last": params["p_last"],
            "bic": float(bic),
            "bic_by_n_states": {str(j): float(fits[j][3]) for j in fits},
            "n_states": int(k),
            "n_states_choice": "auto (BIC)" if self.n_states == "auto" else "fixed",
        }
        return FitResult(params=params, state=None, history=history, warnings=warns)

    # ------------------------------------------------------------------ validation
    def _validate(self, params: dict[str, Any]):
        unknown = set(params) - self.param_keys - _FITTED_EXTRAS
        if unknown:
            raise ValueError(f"unknown hmm params {sorted(unknown)}; allowed: {sorted(self.param_keys)}")
        missing = self.param_keys - set(params)
        if missing:
            raise ValueError(f"missing hmm params {sorted(missing)}")
        # n_states is a fit-time choice (constructor option), not overridable; here it is derived
        # from len(means) and, if present in params, must agree.
        try:
            k = len(params["means"])
        except TypeError as exc:
            raise ValueError("means must be a list of daily mean log returns") from exc
        if k not in (2, 3):
            raise ValueError("hmm supports 2 or 3 states: means/vols/transition_matrix must have "
                             "length 2 or 3")
        ns = params.get("n_states")
        if ns is not None and (isinstance(ns, bool) or ns != k):
            raise ValueError("n_states does not match means/vols/transition_matrix; n_states is a "
                             "fit-time choice (HMM(n_states=...)), not an override")
        try:
            means = np.asarray(params["means"], dtype=float)
            vols = np.asarray(params["vols"], dtype=float)
            P = np.asarray(params["transition_matrix"], dtype=float)
        except (TypeError, ValueError) as exc:
            raise ValueError(f"means, vols and transition_matrix must be numeric: {exc}") from exc
        if means.shape != (k,) or vols.shape != (k,):
            raise ValueError(f"means and vols must be lists of length n_states={k}")
        if P.shape != (k, k):
            raise ValueError(f"transition_matrix must be {k}x{k}")
        if not (np.isfinite(means).all() and np.isfinite(vols).all() and np.isfinite(P).all()):
            raise ValueError("means, vols and transition_matrix must be finite")
        if (vols < 0).any():
            raise ValueError("vols must be >= 0 (DAILY decimal volatilities)")
        if (vols >= MAX_VOL_DAILY).any():
            raise ValueError("a vol >= 0.5 per day is implausible: vols look annualised or in percent; "
                             "pass DAILY decimals (e.g. 0.012)")
        if (np.abs(means) >= MAX_VOL_DAILY).any():
            raise ValueError("a daily mean log return >= 50% in magnitude is implausible: check units")
        if (P < 0).any() or (P > 1).any():
            raise ValueError("transition probabilities must lie in [0, 1]")
        if not np.allclose(P.sum(axis=1), 1.0, atol=_ROW_TOL):
            raise ValueError(f"each transition_matrix row must sum to 1 (got {P.sum(axis=1).tolist()})")
        P = P / P.sum(axis=1, keepdims=True)
        if params.get("p_last") is not None:
            p0 = np.asarray(params["p_last"], dtype=float)
            if p0.shape != (k,) or not np.isfinite(p0).all() or (p0 < 0).any() \
                    or abs(p0.sum() - 1.0) > _ROW_TOL:
                raise ValueError(f"p_last must be a probability vector of length {k}")
            p0 = p0 / p0.sum()
        else:
            p0 = _stationary(P)
        return k, means, vols, P, p0

    # ------------------------------------------------------------------ simulation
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
        k, means, vols, P, p0 = self._validate(params)
        if antithetic:
            raise ValueError("hmm does not support antithetic sampling (regime draws are not symmetric)")
        if qmc:
            raise ValueError("hmm does not support qmc (the regime chain needs pseudo-random uniforms)")
        S0 = float(S0)
        if not (np.isfinite(S0) and S0 > 0):
            raise ValueError("S0 must be finite and > 0")
        if horizon < 1 or n_paths < 1:
            raise ValueError("horizon and n_paths must be >= 1")

        st = Streams(seed)
        cumP = np.cumsum(P, axis=1)
        cumP[:, -1] = 1.0
        cum0 = np.cumsum(p0)
        cum0[-1] = 1.0
        chunks, warnings, n = st.normal_chunks("z", n_paths, horizon, False, False, max_cells=MAX_CHUNK_CELLS)

        paths = np.empty((n, horizon + 1), dtype=np.float32)
        paths[:, 0] = S0
        regimes = np.empty((n, horizon + 1), dtype=np.int8)
        done, last_pct = 0, -100.0
        for rows, Z in chunks:
            a, b = rows.start, rows.stop
            U = self._uniform_block(st, a, b, horizon + 1)
            s = np.minimum((U[:, 0, None] > cum0[None, :]).sum(axis=1), k - 1)
            R = np.empty((b - a, horizon + 1), dtype=np.int8)
            R[:, 0] = s
            for t in range(1, horizon + 1):
                s = np.minimum((U[:, t, None] > cumP[s]).sum(axis=1), k - 1)
                R[:, t] = s
            idx = R[:, 1:]
            Z *= vols[idx]
            Z += means[idx]
            paths[rows, 1:] = log_paths_to_price(S0, Z, warnings)
            regimes[rows] = R
            done += Z.shape[0]
            pct = 100.0 * done / n
            if progress is not None and (pct - last_pct >= 2.0 or done == n):
                progress(pct, "simulating")
                last_pct = pct
        return EngineResult(
            paths=paths,
            params={"n_states": k, "means": means.tolist(), "vols": vols.tolist(),
                    "transition_matrix": P.tolist(), "p_last": p0.tolist()},
            warnings=warnings,
            extra={"regime_paths": regimes},
        )

    @staticmethod
    def _uniform_block(st: Streams, start: int, stop: int, cols: int) -> np.ndarray:
        """Uniforms for paths [start, stop): chunk-invariant (per-512 block generators)."""
        from engines.rng import BLOCK
        out = np.empty((stop - start, cols))
        for blk in range(start // BLOCK, (stop - 1) // BLOCK + 1):
            lo, hi = blk * BLOCK, (blk + 1) * BLOCK
            u = st.block_rng("state", blk).random((BLOCK, cols))
            a, z = max(lo, start), min(hi, stop)
            out[a - start:z - start] = u[a - lo:z - lo]
        return out
