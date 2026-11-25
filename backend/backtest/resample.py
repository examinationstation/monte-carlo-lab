"""Resampling nulls for the backtest suite: block bootstrap, trade shuffle, permutation null.

Units: everything is in ROWS (bars). Returns are per-bar simple returns (decimals).
Randomness only through the caller's ``np.random.Generator``; output is deterministic per seed.

block_bootstrap_returns
    Politis-Romano stationary bootstrap (circular) of a return series, reusing
    ``engines.bootstrap.stationary_indices(rng, rows, steps, n, p)`` with ``n = T`` and
    ``p = 1 / block_len`` (restart probability; block lengths are Geometric with mean block_len).
    Each draw is a whole path of length T. Marginally every row index is Uniform{0..T-1}, so
    E[resampled value] = sample mean.

trade_shuffle
    A TRADE is a maximal run of consecutive bars with the same non-zero held value (a sign
    flip or a size change starts a new trade). A FLAT bar has held == 0 or NaN. The series is
    split, in time order, into flat gaps and trades. The layout is kept as
        gap_0, trade_slot_0, gap_1, trade_slot_1, ..., trade_slot_{k-1}, gap_k
    where gap_s is the run of flat bars that sits in that slot (its own bars, in their
    original order, so gap lengths and order are preserved) and trade_slot_s is filled
    with a whole trade (its internal returns, in order) chosen by a uniform random
    permutation of the k trades. Trades keep their own lengths, so the output length is
    still T (the total number of gap and trade bars is invariant). Consequences: the
    multiset of all bars, the set of trade segments, and the compounded product of
    (1 + r) over all bars are preserved exactly; only the trade order changes.

permutation_returns
    Null strategy P&L: the fixed held positions are multiplied by a permuted MARKET return
    series. method="shuffle_returns": iid permutation of the T market returns per row.
    method="block_shuffle_returns": split the market series into consecutive blocks of
    ``block_len`` rows and permute the order of the full blocks; a trailing partial block
    stays in place at the end. The p-value is computed by the caller as
    (1 + #null >= observed) / (1 + n_perm).
"""
from __future__ import annotations

import numpy as np

from engines.bootstrap import stationary_indices

PERM_METHODS = ("shuffle_returns", "block_shuffle_returns")


def _check_rng(rng: object) -> None:
    if not isinstance(rng, np.random.Generator):
        raise TypeError("rng must be a numpy.random.Generator (use np.random.default_rng(seed))")


def _check_count(n: object, name: str) -> int:
    try:
        ok = int(n) == n and int(n) >= 1  # type: ignore[call-overload]
    except (TypeError, ValueError):
        ok = False
    if not ok:
        raise ValueError(f"{name} must be an integer >= 1, got {n!r}")
    return int(n)  # type: ignore[call-overload]


def _as_1d_finite(x: object, name: str) -> np.ndarray:
    a = np.asarray(x, dtype=float)
    if a.ndim != 1:
        raise ValueError(f"{name} must be 1-D, got shape {a.shape}")
    if a.size == 0:
        raise ValueError(f"{name} must not be empty")
    if not np.all(np.isfinite(a)):
        raise ValueError(f"{name} must be finite (drop or fill NaN bars before resampling)")
    return a


def block_bootstrap_returns(returns: np.ndarray, n_boot: int, block_len: float, rng: np.random.Generator) -> np.ndarray:
    """Stationary (circular) block bootstrap of a return series.

    Returns an array of shape (n_boot, T) whose rows are resampled paths of the same length.
    ``block_len`` is the mean block length in rows; ``block_len == 1`` gives the iid bootstrap.
    """
    r = _as_1d_finite(returns, "returns")
    T = int(r.size)
    n = _check_count(n_boot, "n_boot")
    L = float(block_len)
    if not np.isfinite(L) or L < 1.0:
        raise ValueError(f"block_len must be a finite number >= 1 (rows), got {block_len!r}")
    _check_rng(rng)
    idx = stationary_indices(rng, n, T, T, 1.0 / L)
    return r[idx]


def trade_segments(held: np.ndarray) -> list[tuple[int, int]]:
    """Project-wide trade definition: maximal runs of consecutive bars with a non-zero held
    position of the SAME SIGN. Sizes may change inside a trade (0.5 -> 0.7 is one trade); a sign
    flip (1 -> -1) or going flat (0 or NaN) ends it. Returns [start, end) row ranges in order.
    """
    h = np.asarray(held, dtype=float)
    if h.ndim != 1:
        raise ValueError(f"held must be 1-D, got shape {h.shape}")
    active = np.isfinite(h) & (h != 0.0)
    sign = np.sign(h)
    segs: list[tuple[int, int]] = []
    T = int(h.size)
    i = 0
    while i < T:
        if not active[i]:
            i += 1
            continue
        j = i + 1
        while j < T and active[j] and sign[j] == sign[i]:
            j += 1
        segs.append((i, j))
        i = j
    return segs


def trade_shuffle(returns: np.ndarray, positions: np.ndarray, n_boot: int, rng: np.random.Generator) -> np.ndarray:
    """Shuffle whole trades while keeping the flat-gap layout (see module docstring).

    ``returns`` are the per-bar returns the trades earn (e.g. open-to-open asset returns);
    ``positions`` are the held positions defining trades (see ``trade_segments``) and gaps.
    Returns shape (n_boot, T). With zero or one trade every row equals ``returns``.
    """
    r = _as_1d_finite(returns, "returns")
    h = np.asarray(positions, dtype=float)
    if h.shape != r.shape:
        raise ValueError(f"positions shape {h.shape} must equal returns shape {r.shape}")
    n = _check_count(n_boot, "n_boot")
    _check_rng(rng)
    T = int(r.size)

    flat = ~(np.isfinite(h) & (h != 0.0))
    trades = trade_segments(h)
    # gap_len[s] = flat bars between the end of trade s-1 and the start of trade s (last entry: tail)
    gap_len: list[int] = []
    prev_end = 0
    for a, b in trades:
        gap_len.append(a - prev_end)
        prev_end = b
    gap_len.append(T - prev_end)

    k = len(trades)
    out = np.empty((n, T), dtype=float)
    if k <= 1:
        out[:] = r
        return out

    flat_vals = r[flat]
    trade_vals = [r[a:b] for a, b in trades]
    cuts = np.concatenate([[0], np.cumsum(gap_len)])
    for row in range(n):
        perm = rng.permutation(k)
        parts = []
        for slot in range(k + 1):
            parts.append(flat_vals[cuts[slot]:cuts[slot + 1]])
            if slot < k:
                parts.append(trade_vals[perm[slot]])
        out[row] = np.concatenate(parts)
    return out


def permutation_returns(
    market_r: np.ndarray,
    held: np.ndarray,
    n_perm: int,
    method: str,
    block_len: int,
    rng: np.random.Generator,
) -> np.ndarray:
    """Null strategy P&L ``held * permuted(market_r)`` of shape (n_perm, T).

    ``method``: "shuffle_returns" (iid row permutation) or "block_shuffle_returns"
    (permute full blocks of ``block_len`` rows; trailing partial block fixed in place;
    needs at least 2 full blocks).
    """
    m = _as_1d_finite(market_r, "market_r")
    h = np.asarray(held, dtype=float)
    if h.shape != m.shape:
        raise ValueError(f"held shape {h.shape} must equal market_r shape {m.shape}")
    if not np.all(np.isfinite(h)):
        raise ValueError("held must be finite")
    n = _check_count(n_perm, "n_perm")
    if method not in PERM_METHODS:
        raise ValueError(f"method must be one of {list(PERM_METHODS)}, got {method!r}")
    _check_rng(rng)
    T = int(m.size)

    if method == "shuffle_returns":
        permuted = rng.permuted(np.tile(m, (n, 1)), axis=1)
    else:
        L = int(block_len) if float(block_len) == int(block_len) else 0
        if L < 1:
            raise ValueError(f"block_len must be an integer >= 1, got {block_len!r}")
        n_full = T // L
        if n_full < 2:
            raise ValueError(f"block_shuffle_returns needs at least 2 full blocks: T={T}, block_len={L}")
        body = m[: n_full * L].reshape(n_full, L)
        permuted = np.tile(m, (n, 1))
        for row in range(n):
            order = rng.permutation(n_full)
            permuted[row, : n_full * L] = body[order].reshape(-1)

    return permuted * h
