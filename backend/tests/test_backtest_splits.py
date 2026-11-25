"""Splits: brute-force checks of purge/embargo, partitions, CPCV counts. Everything is in ROWS."""
from itertools import combinations
from math import comb

import numpy as np
import pytest

from backtest.splits import cpcv, purged_kfold, purged_train_idx, train_test_split, walk_forward


def brute_train(n, test, embargo, span):
    """Independent re-statement: keep j iff for every test row t, not (t - span <= j <= t + embargo)."""
    test = set(int(t) for t in test)
    out = []
    for j in range(n):
        if j in test:
            continue
        bad = False
        for t in test:
            # j within span before a test row, or within embargo after a test row. Using
            # per-row distances is equivalent to per-block [a-span, b+embargo] for contiguous blocks.
            if t - span <= j < t or t < j <= t + embargo:
                bad = True
                break
        if not bad:
            out.append(j)
    return np.array(out, dtype=np.int64)


@pytest.mark.parametrize("n,test,embargo,span", [
    (50, range(10, 20), 0, 2), (50, range(10, 20), 3, 2), (60, list(range(0, 5)) + list(range(30, 40)), 4, 3),
    (40, range(35, 40), 5, 2), (40, list(range(5, 8)) + list(range(9, 12)), 2, 1), (30, [15], 0, 0),
])
def test_purge_embargo_matches_brute_force(n, test, embargo, span):
    test = np.array(sorted(test), dtype=np.int64)
    got = purged_train_idx(n, test, embargo, span)
    assert np.array_equal(got, brute_train(n, test, embargo, span))
    assert got.dtype == np.int64
    assert not set(got) & set(test)


def check_no_leak(folds, n, embargo, span):
    for f in folds:
        assert np.all(np.diff(f.train_idx) > 0) and np.all(np.diff(f.test_idx) > 0)
        assert not set(f.train_idx) & set(f.test_idx)
        for j in f.train_idx:
            for t in f.test_idx:
                assert not (t - span <= j < t), (j, t)       # label of j reaches the test block
                assert not (t < j <= t + embargo), (j, t)


def test_train_test_split():
    (f,) = train_test_split(100, 0.7)
    assert list(f.test_idx) == list(range(70, 100))
    assert list(f.train_idx) == list(range(0, 68))            # span 2 purged
    with pytest.raises(ValueError):
        train_test_split(100, 1.0)
    with pytest.raises(ValueError):
        train_test_split(1, 0.5)


@pytest.mark.parametrize("scheme", ["anchored", "rolling"])
def test_walk_forward(scheme):
    n, tr, te, span = 103, 40, 10, 2
    folds = walk_forward(n, tr, te, scheme, span=span)
    assert len(folds) == 7                                    # 63 tail rows -> 6 full + 1 of 3
    tests = np.concatenate([f.test_idx for f in folds])
    assert np.array_equal(tests, np.arange(tr, n))            # blocks partition the tail
    check_no_leak(folds, n, 0, span)
    for f in folds:
        s = f.test_idx[0]
        assert f.train_idx[-1] == s - span - 1
        assert f.train_idx[0] == (0 if scheme == "anchored" else s - tr)
        assert f.fold == folds.index(f)
    if scheme == "rolling":
        assert all(f.train_idx.size == tr - span for f in folds)


def test_walk_forward_errors():
    with pytest.raises(ValueError):
        walk_forward(100, 40, 10, "bogus")
    with pytest.raises(ValueError):
        walk_forward(30, 40, 10, "anchored")
    with pytest.raises(ValueError):
        walk_forward(100, 2, 10, "anchored", span=2)


@pytest.mark.parametrize("n,k,embargo", [(100, 5, 0), (101, 4, 3), (57, 7, 2)])
def test_purged_kfold(n, k, embargo):
    folds = purged_kfold(n, k, embargo)
    assert len(folds) == k
    allt = np.concatenate([f.test_idx for f in folds])
    assert np.array_equal(np.sort(allt), np.arange(n)) and allt.size == n   # tests partition rows
    for f in folds:
        assert np.array_equal(f.train_idx, brute_train(n, f.test_idx, embargo, 2))
    check_no_leak(folds, n, embargo, 2)
    # fold sizes follow np.array_split
    assert [f.test_idx.size for f in folds] == [len(a) for a in np.array_split(np.arange(n), k)]


def test_purged_kfold_errors():
    with pytest.raises(ValueError):
        purged_kfold(100, 1)
    with pytest.raises(ValueError):
        purged_kfold(3, 5)


@pytest.mark.parametrize("N,k", [(6, 2), (5, 2), (6, 3), (4, 1), (7, 3), (8, 2)])
def test_cpcv_counts_and_paths(N, k):
    n, embargo, span = 211, 2, 2
    folds, paths = cpcv(n, N, k, embargo, span)
    assert len(folds) == comb(N, k)
    assert len(paths) == comb(N - 1, k - 1) == k * comb(N, k) // N
    assert [f.test_groups for f in folds] == list(combinations(range(N), k))
    groups = np.array_split(np.arange(n), N)
    for f in folds:
        assert np.array_equal(f.test_idx, np.concatenate([groups[g] for g in f.test_groups]))
        assert np.array_equal(f.train_idx, brute_train(n, f.test_idx, embargo, span))
    check_no_leak(folds, n, embargo, span)
    used = set()
    for path in paths:
        assert [g for _, g in path] == list(range(N))
        rows = np.concatenate([folds[si].test_idx[np.isin(folds[si].test_idx, groups[g])] for si, g in path])
        assert np.array_equal(np.sort(rows), np.arange(n))    # every row exactly once
        for si, g in path:
            assert g in folds[si].test_groups
            assert (si, g) not in used                        # no (split, group) reused across paths
            used.add((si, g))
    assert len(used) == N * comb(N - 1, k - 1) == len(folds) * k   # every test occurrence is used once


def test_cpcv_6_2_known_answer():
    folds, paths = cpcv(60, 6, 2, 0, 0)
    assert len(folds) == 15 and len(paths) == 5               # AFML ch.12 example
    assert folds[0].test_groups == (0, 1) and folds[-1].test_groups == (4, 5)


def test_cpcv_errors():
    with pytest.raises(ValueError):
        cpcv(100, 6, 6)
    with pytest.raises(ValueError):
        cpcv(100, 6, 0)
    with pytest.raises(ValueError):
        cpcv(4, 6, 2)
    with pytest.raises(ValueError):
        cpcv(12, 6, 5, embargo=3, span=2)                     # purge leaves an empty train set


def test_purged_train_idx_validation():
    with pytest.raises(ValueError):
        purged_train_idx(10, [3, 12], 0)
    with pytest.raises(ValueError):
        purged_train_idx(10, [3], -1)
