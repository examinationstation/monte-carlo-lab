"""Split generators with purge / embargo, in ROW positions.

Every index here is a ROW position (np.int64, sorted), never a time or a count of calendar days.
Test sets are unions of contiguous blocks [a, b]. A training row j is removed when its label
horizon [j, j + span] touches a test block, i.e. j in [a - span, b] (purge), and also when it falls
in the embargo window (b, b + embargo] right after a test block.
"""
from __future__ import annotations

from itertools import combinations
from math import comb

import numpy as np

from core.types import LABEL_SPAN, Fold

__all__ = ["train_test_split", "walk_forward", "purged_kfold", "cpcv", "purged_train_idx"]


def _blocks(test_idx: np.ndarray) -> list[tuple[int, int]]:
    """Maximal contiguous runs [a, b] (inclusive) of a sorted integer index array."""
    t = np.asarray(test_idx, dtype=np.int64)
    if t.size == 0:
        return []
    breaks = np.flatnonzero(np.diff(t) != 1)
    starts = np.concatenate(([0], breaks + 1))
    ends = np.concatenate((breaks, [t.size - 1]))
    return [(int(t[s]), int(t[e])) for s, e in zip(starts, ends)]


def purged_train_idx(n: int, test_idx, embargo: int = 0, span: int = LABEL_SPAN) -> np.ndarray:
    """Training rows 0..n-1 minus the test rows, minus [a-span, b] and (b, b+embargo] per test block."""
    if n < 1:
        raise ValueError(f"n must be >= 1, got {n}")
    if embargo < 0 or span < 0:
        raise ValueError(f"embargo and span must be >= 0, got embargo={embargo}, span={span}")
    t = np.unique(np.asarray(test_idx, dtype=np.int64))
    if t.size and (t[0] < 0 or t[-1] >= n):
        raise ValueError("test_idx out of range [0, n)")
    drop = np.zeros(n, dtype=bool)
    drop[t] = True
    for a, b in _blocks(t):
        drop[max(0, a - span): min(n, b + embargo + 1)] = True
    return np.flatnonzero(~drop).astype(np.int64)


def train_test_split(n: int, train_fraction: float, span: int = LABEL_SPAN) -> list[Fold]:
    """One chronological split: test = [cut, n), train = [0, cut - span) with cut = floor(n * frac)."""
    if not (0.0 < train_fraction < 1.0):
        raise ValueError(f"train_fraction must be in (0, 1), got {train_fraction}")
    cut = int(np.floor(n * train_fraction))
    test = np.arange(cut, n, dtype=np.int64)
    if cut < 1 or test.size < 1:
        raise ValueError(f"n={n} too small for train_fraction={train_fraction}")
    train = purged_train_idx(n, test, 0, span)
    if train.size < 1:
        raise ValueError(f"n={n}, train_fraction={train_fraction}: purge leaves an empty train set")
    return [Fold(fold=0, train_idx=train, test_idx=test)]


def walk_forward(n: int, train_bars: int, test_bars: int, scheme: str = "anchored",
                 span: int = LABEL_SPAN) -> list[Fold]:
    """Consecutive non-overlapping test blocks of `test_bars` rows starting at row `train_bars`.

    anchored: train = [0, s - span); rolling: train = [s - train_bars, s - span) (never < 0).
    The last test block may be shorter, so the blocks partition rows [train_bars, n) exactly.
    """
    if scheme not in ("anchored", "rolling"):
        raise ValueError(f"scheme must be 'anchored' or 'rolling', got {scheme!r}")
    if train_bars < 1 or test_bars < 1:
        raise ValueError("train_bars and test_bars must be >= 1")
    if train_bars <= span:
        raise ValueError(f"train_bars={train_bars} must exceed the purge span {span}")
    if n < train_bars + 1:
        raise ValueError(f"n={n} too small: need at least train_bars + 1 = {train_bars + 1} rows")
    folds: list[Fold] = []
    s = train_bars
    while s < n:
        e = min(s + test_bars, n)
        lo = 0 if scheme == "anchored" else s - train_bars
        train = np.arange(lo, s - span, dtype=np.int64)
        folds.append(Fold(fold=len(folds), train_idx=train, test_idx=np.arange(s, e, dtype=np.int64)))
        s = e
    return folds


def _groups(n: int, n_groups: int) -> list[np.ndarray]:
    return [g.astype(np.int64) for g in np.array_split(np.arange(n, dtype=np.int64), n_groups)]


def purged_kfold(n: int, n_splits: int, embargo: int = 0, span: int = LABEL_SPAN) -> list[Fold]:
    """K contiguous test folds (np.array_split sizes); train = everything else, purged + embargoed."""
    if n_splits < 2:
        raise ValueError(f"n_splits must be >= 2, got {n_splits}")
    if n < n_splits:
        raise ValueError(f"n={n} is smaller than n_splits={n_splits}")
    folds = []
    for i, test in enumerate(_groups(n, n_splits)):
        train = purged_train_idx(n, test, embargo, span)
        if train.size < 1:
            raise ValueError(f"n={n}, n_splits={n_splits}, embargo={embargo}: fold {i} has an empty train set")
        folds.append(Fold(fold=i, train_idx=train, test_idx=test))
    return folds


def cpcv(n: int, n_groups: int, n_test_groups: int, embargo: int = 0, span: int = LABEL_SPAN
         ) -> tuple[list[Fold], list[list[tuple[int, int]]]]:
    """Combinatorial purged CV (Lopez de Prado, AFML ch.12).

    N contiguous groups; one Fold per C(N, k) choice of k test groups (lexicographic order, so the
    split index is the position in itertools.combinations). Each group is in C(N-1, k-1) test sets;
    path p takes, for every group g, the p-th split (in split order) whose test set contains g.
    Returns (folds, paths), paths[p] = [(split_index, group) for group 0..N-1]; the groups tile
    all rows once, so each path covers every row exactly once.
    """
    N, k = n_groups, n_test_groups
    if not (1 <= k < N):
        raise ValueError(f"need 1 <= n_test_groups < n_groups, got N={N}, k={k}")
    if n < N:
        raise ValueError(f"n={n} is smaller than n_groups={N}")
    groups = _groups(n, N)
    folds: list[Fold] = []
    occ: dict[int, list[int]] = {g: [] for g in range(N)}
    for i, combo in enumerate(combinations(range(N), k)):
        test = np.concatenate([groups[g] for g in combo])
        train = purged_train_idx(n, test, embargo, span)
        if train.size < 1:
            raise ValueError(f"n={n}, N={N}, k={k}, embargo={embargo}: split {i} has an empty train set")
        folds.append(Fold(fold=i, train_idx=train, test_idx=test, test_groups=tuple(combo)))
        for g in combo:
            occ[g].append(i)
    n_paths = comb(N - 1, k - 1)
    paths = [[(occ[g][p], g) for g in range(N)] for p in range(n_paths)]
    return folds, paths
