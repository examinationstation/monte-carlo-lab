"""Tests for engines.rng.Streams."""
import numpy as np
import pytest

from engines.rng import BLOCK, SOBOL_MAX_DIM, Streams, child_seeds, normals, path_chunks


def test_same_seed_name_same_stream_and_differs_otherwise():
    a = Streams(1).uniform("x", 100)
    assert np.array_equal(a, Streams(1).uniform("x", 100))
    assert not np.array_equal(a, Streams(2).uniform("x", 100))
    assert not np.array_equal(a, Streams(1).uniform("y", 100))


def test_streams_independent_and_order_free():
    s1 = Streams(7)
    x1, y1 = s1.uniform("x", 5000), s1.uniform("y", 5000)
    s2 = Streams(7)
    y2, x2 = s2.uniform("y", 5000), s2.uniform("x", 5000)     # opposite call order
    assert np.array_equal(x1, x2) and np.array_equal(y1, y2)
    assert abs(np.corrcoef(x1, y1)[0, 1]) < 0.06
    # drawing from another stream first does not change normals
    s3 = Streams(7)
    s3.poisson("jumps", 3.0, 100)
    z3 = s3.normals("z", 600, 4)[0]
    assert np.array_equal(z3, Streams(7).normals("z", 600, 4)[0])


def test_same_name_continues_stream():
    s = Streams(3)
    a, b = s.uniform("x", 10), s.uniform("x", 10)
    assert not np.array_equal(a, b)
    assert np.array_equal(np.concatenate([a, b]), Streams(3).uniform("x", 20))


def test_integer_poisson_gamma_chisq_t_reproducible():
    def draw(seed):
        s = Streams(seed)
        return (s.integers("i", 10, (4, 5)), s.poisson("p", 2.5, 4000), s.gamma("g", 2.0, 3.0, 4000),
                s.chisquare("c", 4.0, 4000), s.standard_t("t", 5.0, 4000))
    a, b = draw(11), draw(11)
    for u, v in zip(a, b):
        assert np.array_equal(u, v)
    assert a[0].shape == (4, 5) and a[0].min() >= 0 and a[0].max() < 10
    assert abs(a[1].mean() - 2.5) < 0.15
    assert abs(a[2].mean() - 6.0) < 0.35
    assert abs(a[3].mean() - 4.0) < 0.25
    assert abs(a[4].mean()) < 0.1
    assert not np.array_equal(a[1], draw(12)[1])


def test_generator_cached():
    s = Streams(5)
    assert s.generator("a") is s.generator("a")
    assert isinstance(s.generator("a"), np.random.Generator)


def test_normals_block_matches_any_split():
    s = Streams(4)
    full = s.normals_block("z", 0, 1700, 6)
    parts = np.vstack([s.normals_block("z", 0, 700, 6), s.normals_block("z", 700, 1111, 6),
                       s.normals_block("z", 1111, 1700, 6)])
    assert np.array_equal(full, parts)
    assert np.array_equal(full, Streams(4).normals("z", 1700, 6)[0])


@pytest.mark.parametrize("mode", ["pseudo", "antithetic", "qmc"])
def test_chunk_invariance(mode):
    kw = {"antithetic": mode == "antithetic", "qmc": mode == "qmc"}
    n, cols = 1536 if mode == "qmc" else 1701, 9
    ref, w0, n0 = Streams(8).normals("z", n, cols, **kw)
    for max_cells in (1, 3 * cols, 600 * cols, 10**9):
        it, w1, n1 = Streams(8).normal_chunks("z", n, cols, max_cells=max_cells, **kw)
        z = np.full((n1, cols), np.nan)
        covered = 0
        for rows, blk in it:
            assert np.isnan(z[rows]).all()                 # each row produced exactly once
            z[rows] = blk
            covered += blk.shape[0]
        assert covered == n1 == n0 and w1 == w0
        assert np.array_equal(z, ref), f"{mode}: max_cells={max_cells} changed the draws"


def test_antithetic_pairs_and_odd_warning():
    z, w, n = Streams(1).normals("z", 8, 5, antithetic=True)
    assert np.array_equal(z[4:], -z[:4]) and not [x for x in w if "standard error is approximate" not in x]
    z, w, n = Streams(1).normals("z", 5, 4, antithetic=True)
    assert n == 5 and any("unpaired" in x for x in w)
    assert np.array_equal(z[3], -z[0]) and np.array_equal(z[4], -z[1])   # row 2 is the unpaired one


def test_qmc_rounding_fallback_and_quality():
    z, w, n = Streams(1).normals("z", 100, 8, qmc=True)
    assert n == 128 and "qmc: n_paths rounded to 128" in w and z.shape == (128, 8)
    _, w, n = Streams(1).normal_chunks("z", 4, SOBOL_MAX_DIM + 1, qmc=True)
    assert n == 4 and any("fell back" in x for x in w)
    z, w, n = Streams(2).normals("z", 4096, 3, qmc=True)
    assert not [x for x in w if "standard error is approximate" not in x] and abs(z.mean()) < 0.01 and abs(z.std() - 1) < 0.02
    with pytest.raises(ValueError):
        Streams(1).normals("z", 10, 3, antithetic=True, qmc=True)
    with pytest.raises(ValueError):
        Streams(1).normals("z", 0, 3)
    z, w, n = Streams(1).normals("z", 1, 3, qmc=True)
    assert n == 1 and z.shape == (1, 3)


def test_path_chunks_cover_and_aligned():
    for n, cols, mc in [(10, 5, 100), (5000, 100, 100_000), (100_000, 500, 2_000_000), (1, 1, 1)]:
        ch = list(path_chunks(n, cols, mc))
        assert ch[0][0] == 0 and ch[-1][1] == n
        assert all(b == c for (_, b), (c, _) in zip(ch, ch[1:]))
        assert all(a % BLOCK == 0 for a, _ in ch)
    assert list(Streams.path_chunks(3, 2)) == [(0, 3)]


def test_legacy_wrapper_and_child_seeds():
    z, w, n = normals(5, 4, 1, antithetic=True)
    assert n == 5 and z.shape == (5, 4)
    z, w, n = normals(100, 8, 1, qmc=True)
    assert n == 128
    s = child_seeds(1, 3)
    assert len(set(s)) == 3 and s == child_seeds(1, 3)
    with pytest.raises(ValueError):
        Streams(-1)
