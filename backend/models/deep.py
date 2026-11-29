"""Deep sequence models: LSTM, GRU and a small TFT-style transformer (contract rev 4).

LSTM      "lstm"      1-layer nn.LSTM over the last L standardised returns
GRU       "gru"       1-layer nn.GRU, same input and head
TFTLite   "tft_lite"  linear embedding + gated residual block + one multi-head attention layer + head

torch is imported at module top: if it is missing the import fails and models.registry marks the
three models unavailable (the API answers 501). Nothing else in the project imports torch.

DESIGN (a DIRECT multi-horizon QUANTILE network, the deep analogue of models.ml)
--------------------------------------------------------------------------------
* Target: y_k = ln p[t+k] - ln p[t], k = 1..h, t = the LAST row of the frame given to fit. The
  network predicts quantiles of z_k = Z_SCALE * y_k / sqrt(k) at LEVELS_13 for the knot horizons
  (1, 5, 10, 20, 40, 60, 120, 252 below h, and h itself), trained with the pinball loss.
* Input: the last WINDOW = 24 daily log returns, standardised with TRAINING statistics, as two
  channels per step: r and |r| (both standardised returns, clipped at +-6; |r| lets a small net
  see volatility clustering). No other features, so uses_features = False.
* Training rows: sliding windows built ONLY from the frame given to fit (it ends at the origin).
  A row is a window ending at row t with t + h <= origin, so every target lies inside the frame
  (purge rule; `build_windows` asserts it). The last 15% of the windows (time order) are held out
  for early stopping, with a gap of h rows (purge) between the fit part and the held-out part.
  The best-validation weights are restored. Standardisation uses only returns that appear as
  inputs of the fit part.
* Initialisation = the unconditional model: the output bias is set to the empirical quantiles of
  the training z (per knot and level) and the last layer starts small, so epoch 0 is already a
  calibrated "no signal" forecast and early stopping can only move away from it when the held-out
  loss improves. The epoch-0 weights are a candidate for "best", so a net that learns nothing
  returns the unconditional quantile forecast.
* Quantiles are sorted across levels (no crossing), interpolated in sqrt(k) between the knots
  (models.ml.interpolate_in_sqrt_k) and sampled by inverse transform with ONE uniform per path
  shared by all horizons (models.ml.inverse_transform_samples, a comonotone copula across k: each
  marginal is right if the net is, the dependence between horizons is NOT modelled).
* Lazy per-horizon training: fit() stores the returns and validates; the first predict(h) trains
  and caches the net for that h (like ml.py), so OriginRecord.fit_seconds is ~0 and the cost
  sits in the first predict.
* Determinism: torch seeds are fixed (inside torch.random.fork_rng, so the global torch RNG is
  not touched), shuffling uses an explicit torch.Generator, torch.set_num_threads(1) during the
  fit (restored afterwards), float32 CPU. Same frame -> bit-identical forecast, also in a fresh
  process. Sampling randomness comes only from np.random.default_rng(seed).
* Point forecast = sample median (notes["point"] = "median").
* No drift term is imposed: the net learns the conditional location (it starts from the
  training-sample median of z).

TFTLite is "lite": it keeps the TFT's gated residual network (GLU gate, layer norm, skip) and
interpretable multi-head attention idea, but has no variable-selection network, no static
covariates, no LSTM encoder/decoder and no known-future inputs (there are none in a returns-only
setting). Position comes from a learned positional embedding (instead of the TFT's LSTM encoder).
One attention layer over the window, read out at the last time step.

Defaults: hidden 16 (LSTM/GRU), d_model 16 with 2 heads (TFTLite), Adam lr 3e-3, weight decay
1e-5, batch 256, max 30 epochs, patience 5, gradient clip 1.0.

MEASURED COST (CPU torch 2.15, 1 thread, synthetic GARCH-t frame of 2,500 rows, h = 20, first
fit + predict at n_samples = 1000, torch warmed up; tests/test_models_deep.py::test_performance):
lstm 0.31 s, gru 0.66 s, tft_lite 2.14 s per origin (epochs run 9 / 9 / 14, early stopping on the
held-out 15%); later predicts on a fitted model ~0.001 s. Cold first call in a process adds ~1 s
of torch warm-up. Measured on simulated data only (no real market data was used for tuning).
"""
from __future__ import annotations

import copy
import time

import numpy as np
import pandas as pd
import torch
from torch import nn

from core.types import ForecastOut

from ._common import check_cancel, check_fitted, check_predict_args, forecast_from_samples, validate_frame
from .ml import (
    LEVELS_13, TAIL_CAP, Z_SCALE, _knots, interpolate_in_sqrt_k, inverse_transform_samples,
)

WINDOW = 24
KNOTS = (1, 5, 10, 20, 40, 60, 120, 252)
MIN_TRAIN_ROWS = 150
VAL_FRACTION = 0.15
CLIP = 6.0
SEED = 20240607


# --------------------------------------------------------------------------- data
def build_windows(lp: np.ndarray, window: int, h: int, knots) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Training windows from the log prices `lp` (the frame ending at the origin).

    Row i ends at price row t = window + i; its input is the `window` returns r[t-window .. t-1]
    (r[j] = lp[j+1] - lp[j]) and its targets are y_k = lp[t+k] - lp[t] for the knots. Only rows with
    t + h <= len(lp) - 1 are returned, so every target (and input) lies inside `lp`.
    Returns (R (n, window) raw returns, Y (n, K) y at the knots, t (n,) the end rows)."""
    lp = np.asarray(lp, dtype=float)
    n_rows = len(lp)
    r = np.diff(lp)
    ts = np.arange(window, n_rows - h)                       # t + h <= n_rows - 1
    if len(ts) == 0:
        return np.empty((0, window)), np.empty((0, len(knots))), ts
    assert ts.max() + h <= n_rows - 1, "training target beyond the origin"
    idx = ts[:, None] + np.arange(-window, 0)[None, :]       # return j ends at row j + 1 <= t
    assert idx.max() <= n_rows - 2 and idx.min() >= 0
    R = r[idx]
    Y = np.column_stack([lp[ts + k] - lp[ts] for k in knots])
    return R, Y, ts


def _channels(R: np.ndarray, mu: float, sd: float) -> np.ndarray:
    z = np.clip((R - mu) / sd, -CLIP, CLIP)
    return np.stack([z, np.abs(z)], axis=-1).astype(np.float32)        # (n, L, 2)


def pinball(pred: torch.Tensor, target: torch.Tensor, taus: torch.Tensor) -> torch.Tensor:
    """pred (B, K, Lv), target (B, K), taus (Lv,) -> mean pinball loss."""
    d = target.unsqueeze(-1) - pred
    return torch.maximum(taus * d, (taus - 1.0) * d).mean()


# --------------------------------------------------------------------------- networks
class _Head(nn.Module):
    def __init__(self, width: int, n_out: int, bias: np.ndarray):
        super().__init__()
        self.lin = nn.Linear(width, n_out)
        with torch.no_grad():
            self.lin.weight.mul_(0.1)
            self.lin.bias.copy_(torch.as_tensor(bias, dtype=torch.float32).reshape(-1))

    def forward(self, x):
        return self.lin(x)


class _RNNNet(nn.Module):
    def __init__(self, cell, hidden: int, K: int, Lv: int, bias: np.ndarray):
        super().__init__()
        self.rnn = cell(2, hidden, num_layers=1, batch_first=True)
        self.head = _Head(hidden, K * Lv, bias)
        self.K, self.Lv = K, Lv

    def forward(self, x):
        out, _ = self.rnn(x)
        return self.head(out[:, -1]).view(-1, self.K, self.Lv)


class _GRN(nn.Module):
    """Gated residual network (TFT): LayerNorm(x + GLU(W2 ELU(W1 x)))."""

    def __init__(self, d: int):
        super().__init__()
        self.w1, self.w2 = nn.Linear(d, d), nn.Linear(d, 2 * d)
        self.act, self.glu, self.norm = nn.ELU(), nn.GLU(dim=-1), nn.LayerNorm(d)

    def forward(self, x):
        return self.norm(x + self.glu(self.w2(self.act(self.w1(x)))))


class _TFTNet(nn.Module):
    def __init__(self, d: int, heads: int, window: int, K: int, Lv: int, bias: np.ndarray):
        super().__init__()
        self.embed = nn.Linear(2, d)
        self.pos = nn.Parameter(torch.zeros(window, d))
        self.grn = _GRN(d)
        self.attn = nn.MultiheadAttention(d, heads, batch_first=True)
        self.norm = nn.LayerNorm(d)
        self.post = _GRN(d)
        self.head = _Head(d, K * Lv, bias)
        self.K, self.Lv = K, Lv

    def forward(self, x):
        h = self.grn(self.embed(x) + self.pos)
        a, _ = self.attn(h, h, h, need_weights=False)
        h = self.post(self.norm(h + a))
        return self.head(h[:, -1]).view(-1, self.K, self.Lv)


# --------------------------------------------------------------------------- shared base
class _DeepModel:
    """Lazy per-horizon training of a small quantile network; deterministic; cached per horizon."""

    name = "deep"
    description = "Deep sequence model."
    min_obs = 400
    uses_features = False

    def __init__(self, window: int = WINDOW, hidden: int = 16, lr: float = 3e-3,
                 weight_decay: float = 1e-5, batch_size: int = 256, max_epochs: int = 30,
                 patience: int = 5, levels=LEVELS_13, horizon_knots=KNOTS, seed: int = SEED):
        self.window, self.hidden, self.lr = int(window), int(hidden), float(lr)
        self.weight_decay, self.batch_size = float(weight_decay), int(batch_size)
        self.max_epochs, self.patience, self.seed = int(max_epochs), int(patience), int(seed)
        self.levels = tuple(float(v) for v in levels)
        self.horizon_knots = tuple(int(k) for k in horizon_knots)
        if len(self.levels) < 2 or sorted(self.levels) != list(self.levels) or not 0 < self.levels[0] \
                or self.levels[-1] >= 1:
            raise ValueError("levels must be >= 2 ascending values in (0, 1)")
        if self.window < 2 or self.max_epochs < 1 or self.batch_size < 1:
            raise ValueError("window >= 2, max_epochs >= 1 and batch_size >= 1 are required")
        self._fitted = False

    # -- protocol
    def fit(self, frame: pd.DataFrame, ppy: int):
        p = validate_frame(frame, self.min_obs, self.name)
        self._fitted = False
        self._lp = np.log(p)                                  # the frame ends at the origin
        self.ppy = int(ppy)
        self.n_rows_ = len(p)
        self._cache: dict[int, dict] = {}
        self._fitted = True
        return self

    def predict(self, horizon: int, n_samples: int, seed: int) -> ForecastOut:
        check_fitted(self)
        h, n = check_predict_args(horizon, n_samples)
        art = self._artifacts(h)
        rng = np.random.default_rng(seed)
        u = np.clip(rng.random(n), 1e-12, 1.0 - 1e-12)         # one uniform per path (comonotone)
        samples = inverse_transform_samples(art["levels"], art["Q"], u)
        notes = dict(art["notes"])
        notes.update({"point": "median", "horizon": h})
        return forecast_from_samples(self.name, samples, point="median", notes=notes,
                                     warnings=list(art["warnings"]))

    # -- internals
    def _make_net(self, K: int, Lv: int, bias: np.ndarray) -> nn.Module:  # pragma: no cover
        raise NotImplementedError

    def _artifacts(self, h: int) -> dict:
        if h not in self._cache:
            self._cache[h] = self._train(h)
        return self._cache[h]

    def _train(self, h: int) -> dict:
        knots = _knots(h, self.horizon_knots)
        K, Lv = len(knots), len(self.levels)
        R, Y, ts = build_windows(self._lp, self.window, h, knots)
        n = len(R)
        nval = int(round(VAL_FRACTION * n))
        ntr = n - nval - h                                    # gap of h rows between fit and held-out
        if ntr < MIN_TRAIN_ROWS or nval < 20:
            raise ValueError(f"{self.name}: only {max(ntr, 0)} training rows for horizon {h} "
                             f"(need >= {MIN_TRAIN_ROWS}); use a shorter horizon or more history")
        assert ts[ntr - 1] + h < ts[n - nval], "fit targets overlap the held-out windows"
        # standardise with returns that appear as inputs of the fit part only
        r_fit = np.diff(self._lp[: ts[ntr - 1] + 1])
        mu, sd = float(r_fit.mean()), float(r_fit.std())
        if not sd > 0:
            raise ValueError(f"{self.name}: returns have zero variance")
        X = torch.from_numpy(_channels(R, mu, sd))
        Z = Z_SCALE * Y / np.sqrt(np.asarray(knots, dtype=float))[None, :]
        Zt = torch.from_numpy(Z.astype(np.float32))
        taus = torch.as_tensor(self.levels, dtype=torch.float32)
        bias = np.stack([np.quantile(Z[:ntr, i], self.levels) for i in range(K)])      # (K, Lv)
        xq = torch.from_numpy(_channels(np.diff(self._lp[-(self.window + 1):])[None, :], mu, sd))

        prev_threads = torch.get_num_threads()
        torch.set_num_threads(1)
        t0 = time.perf_counter()
        try:
            with torch.random.fork_rng(devices=[]):
                torch.manual_seed(self.seed)
                net = self._make_net(K, Lv, bias)
                gen = torch.Generator().manual_seed(self.seed)
                opt = torch.optim.Adam(net.parameters(), lr=self.lr, weight_decay=self.weight_decay)

                def val_loss() -> float:
                    net.eval()
                    with torch.no_grad():
                        return float(pinball(net(X[n - nval:]), Zt[n - nval:], taus))

                best, best_state, best_epoch, bad, epochs = val_loss(), copy.deepcopy(net.state_dict()), 0, 0, 0
                for ep in range(1, self.max_epochs + 1):
                    check_cancel()
                    net.train()
                    perm = torch.randperm(ntr, generator=gen)
                    for i in range(0, ntr, self.batch_size):
                        b = perm[i: i + self.batch_size]
                        opt.zero_grad()
                        loss = pinball(net(X[b]), Zt[b], taus)
                        loss.backward()
                        nn.utils.clip_grad_norm_(net.parameters(), 1.0)
                        opt.step()
                    epochs = ep
                    v = val_loss()
                    if v < best - 1e-5:
                        best, best_state, best_epoch, bad = v, copy.deepcopy(net.state_dict()), ep, 0
                    else:
                        bad += 1
                        if bad >= self.patience:
                            break
                net.load_state_dict(best_state)
                net.eval()
                with torch.no_grad():
                    Qz = net(xq)[0].numpy().astype(np.float64)                      # (K, Lv)
        finally:
            torch.set_num_threads(prev_threads)
        train_seconds = time.perf_counter() - t0

        Qz = np.sort(Qz, axis=1)
        qk = Qz / Z_SCALE * np.sqrt(np.asarray(knots, dtype=float))[:, None]
        Q = np.sort(interpolate_in_sqrt_k(knots, qk, h), axis=1)
        notes = {"levels": [float(v) for v in self.levels], "knots": [int(k) for k in knots],
                 "window": self.window, "train_rows": int(ntr), "val_rows": int(nval),
                 "epochs_run": int(epochs), "best_epoch": int(best_epoch),
                 "best_val_pinball": float(best), "train_seconds": float(train_seconds),
                 "samples": "inverse transform of the quantile grid, comonotone across horizons",
                 "tail_cap": TAIL_CAP, "torch": str(torch.__version__)}
        warns = [f"short training set ({ntr} rows)"] if ntr < 400 else []
        if best_epoch == 0:
            warns.append("held-out loss never improved: unconditional quantile forecast")
        return {"levels": self.levels, "Q": Q, "notes": notes, "warnings": warns}

    def quantile_grid(self, horizon: int):
        """(levels, Q) with Q (horizon, L): the net's conditional quantiles of y_k at the origin."""
        check_fitted(self)
        art = self._artifacts(int(horizon))
        return np.asarray(art["levels"]), art["Q"].copy()


class LSTM(_DeepModel):
    """LSTM quantile network (1 layer, hidden 16) on the last 24 standardised returns."""

    name = "lstm"
    description = "LSTM (1 layer) direct multi-horizon quantile forecaster on recent returns."

    def _make_net(self, K, Lv, bias):
        return _RNNNet(nn.LSTM, self.hidden, K, Lv, bias)


class GRU(_DeepModel):
    """GRU quantile network (1 layer, hidden 16) on the last 24 standardised returns."""

    name = "gru"
    description = "GRU (1 layer) direct multi-horizon quantile forecaster on recent returns."

    def _make_net(self, K, Lv, bias):
        return _RNNNet(nn.GRU, self.hidden, K, Lv, bias)


class TFTLite(_DeepModel):
    """Temporal-Fusion-style lite model: embedding + gated residual block + 1 attention layer."""

    name = "tft_lite"
    description = "Small Temporal-Fusion-style attention model, direct multi-horizon quantiles."

    def __init__(self, heads: int = 2, **kw):
        super().__init__(**kw)
        self.heads = int(heads)
        if self.hidden % self.heads:
            raise ValueError("hidden must be divisible by heads")

    def _make_net(self, K, Lv, bias):
        return _TFTNet(self.hidden, self.heads, self.window, K, Lv, bias)
