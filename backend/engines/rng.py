"""Random-number streams for all engines (no global RNG anywhere).

`Streams(seed)` hands out INDEPENDENT NAMED streams. Each stream is seeded by
SeedSequence([seed, crc32(key), adler32(key)]), so

* the same (seed, name) always gives the same stream,
* different names are statistically independent,
* the result for a name does not depend on which other names were used, or in what order.

Calling a draw method twice with the SAME name continues that stream (the Generator is cached),
so two calls never return identical numbers by accident.

CHUNK-INVARIANCE (paths must not depend on memory chunking)
-----------------------------------------------------------
Pseudo-random shocks are produced in fixed blocks of `BLOCK` (=512) paths; block b of stream
`name` has its own generator keyed by f"{name}:blk:{b}". Path i therefore always comes from
block i // BLOCK, whatever chunk size the engine uses. `path_chunks` returns chunk boundaries
that are multiples of BLOCK. QMC uses ONE scrambled Sobol sequence consumed in order, which is
also independent of the chunk size. Antithetic pairs path i with path i + ceil(n/2).

Engines that chunk over paths should either iterate `Streams.normal_chunks(...)` (yields
`(rows, Z)` where `rows` is a slice of output rows) or use `path_chunks` together with
`normals_block` / `block_rng` for any other per-path randomness.
"""
from __future__ import annotations

import math
import warnings as _warnings
import zlib
from typing import Iterator

import numpy as np
from scipy.special import ndtri
from scipy.stats import qmc as _qmc

SOBOL_MAX_DIM = 21201
BLOCK = 512                       # paths per RNG block (fixed; changing it changes all results)
MAX_CELLS = 2_000_000             # default cells per chunk


def _key_entropy(seed: int, key: str) -> list[int]:
    b = key.encode("utf-8")
    return [int(seed), zlib.crc32(b), zlib.adler32(b)]


def child_seeds(seed: int, k: int) -> list[int]:
    """k independent integer seeds derived from `seed` via SeedSequence.spawn."""
    kids = np.random.SeedSequence(seed).spawn(k)
    return [int(c.generate_state(1, dtype=np.uint64)[0] >> np.uint64(1)) for c in kids]


def path_chunks(n_paths: int, cols: int, max_cells: int = MAX_CELLS) -> Iterator[tuple[int, int]]:
    """Yield (start, stop) path ranges of about max_cells cells; boundaries are multiples of BLOCK."""
    rows = max(BLOCK, (max_cells // max(1, cols)) // BLOCK * BLOCK)
    for a in range(0, n_paths, rows):
        yield a, min(n_paths, a + rows)


SE_APPROX_WARNING = ("convergence standard error is approximate: it assumes independent draws, which "
                     "antithetic and quasi Monte Carlo sampling are not")


class Streams:
    """Named independent random streams derived from one integer seed."""

    path_chunks = staticmethod(path_chunks)

    def __init__(self, seed: int):
        seed = int(seed)
        if seed < 0:
            raise ValueError("seed must be >= 0")
        self.seed = seed
        self._gens: dict[str, np.random.Generator] = {}

    # ------------------------------------------------------------------ generators
    def generator(self, name: str) -> np.random.Generator:
        """Cached Generator for `name` (successive calls continue the same stream)."""
        g = self._gens.get(name)
        if g is None:
            g = np.random.default_rng(np.random.SeedSequence(_key_entropy(self.seed, name)))
            self._gens[name] = g
        return g

    def block_rng(self, name: str, block: int) -> np.random.Generator:
        """Fresh deterministic Generator for block `block` of stream `name` (chunk-invariant use)."""
        return np.random.default_rng(
            np.random.SeedSequence(_key_entropy(self.seed, f"{name}:blk:{int(block)}"))
        )

    # ------------------------------------------------------------------ simple draws
    def uniform(self, name: str, shape) -> np.ndarray:
        return self.generator(name).random(shape)

    def integers(self, name: str, high: int, shape) -> np.ndarray:
        return self.generator(name).integers(0, high, size=shape)

    def poisson(self, name: str, lam, shape) -> np.ndarray:
        return self.generator(name).poisson(lam, size=shape)

    def gamma(self, name: str, shape_k, scale, shape) -> np.ndarray:
        return self.generator(name).gamma(shape_k, scale, size=shape)

    def chisquare(self, name: str, df, shape) -> np.ndarray:
        return self.generator(name).chisquare(df, size=shape)

    def standard_t(self, name: str, df, shape) -> np.ndarray:
        return self.generator(name).standard_t(df, size=shape)

    # ------------------------------------------------------------------ normals
    def normals_block(self, name: str, start: int, stop: int, cols: int) -> np.ndarray:
        """Standard normals for paths [start, stop), float64 (stop-start, cols).

        Identical to rows start..stop of the full pseudo-random matrix, for any start/stop."""
        if stop <= start:
            return np.empty((0, cols))
        out = np.empty((stop - start, cols))
        for b in range(start // BLOCK, (stop - 1) // BLOCK + 1):
            lo, hi = b * BLOCK, (b + 1) * BLOCK
            blk = self.block_rng(name, b).standard_normal((BLOCK, cols))
            a, z = max(lo, start), min(hi, stop)
            out[a - start:z - start] = blk[a - lo:z - lo]
        return out

    def normal_chunks(
        self,
        name: str,
        n_paths: int,
        cols: int,
        antithetic: bool = False,
        qmc: bool = False,
        max_cells: int = MAX_CELLS,
    ) -> tuple[Iterator[tuple[slice, np.ndarray]], list[str], int]:
        """Chunked normals. Returns (iterator of (rows: slice, Z float64 (len(rows), cols)),
        warnings, n_used). Every output row in range(n_used) is covered exactly once. The
        values do not depend on max_cells."""
        if n_paths < 1 or cols < 1:
            raise ValueError("n_paths and horizon must be >= 1")
        if antithetic and qmc:
            raise ValueError("choose qmc or antithetic, not both")
        warns: list[str] = []

        if qmc and cols > SOBOL_MAX_DIM:
            warns.append(
                f"qmc: horizon {cols} exceeds Sobol max dimension {SOBOL_MAX_DIM}; "
                "fell back to pseudo-random"
            )
            qmc = False

        if qmc or antithetic:
            warns.append(SE_APPROX_WARNING)

        if qmc:
            m = max(0, math.ceil(math.log2(n_paths)))
            n_used = 2 ** m
            if n_used != n_paths:
                warns.append(f"qmc: n_paths rounded to {n_used}")
            rows = 1 << int(math.floor(math.log2(max(1, max_cells // cols))))
            rows = min(rows, n_used)
            sob_seed = np.random.default_rng(np.random.SeedSequence(_key_entropy(self.seed, name)))
            eps = np.finfo(np.float64).eps

            def _qmc_iter():
                sob = _qmc.Sobol(d=cols, scramble=True, seed=sob_seed)
                for a in range(0, n_used, rows):
                    k = min(rows, n_used - a)
                    with _warnings.catch_warnings():
                        _warnings.simplefilter("ignore", UserWarning)
                        u = sob.random(k)
                    yield slice(a, a + k), ndtri(np.clip(u, eps, 1.0 - eps))

            return _qmc_iter(), warns, n_used

        if antithetic:
            half = (n_paths + 1) // 2
            if n_paths % 2 == 1:
                warns.append("antithetic: odd n_paths, last path is unpaired")

            def _anti_iter():
                for a, b in path_chunks(half, cols, max_cells):
                    z = self.normals_block(name, a, b, cols)
                    lo, hi = half + a, min(half + b, n_paths)
                    neg = -z[:hi - lo] if hi > lo else None   # before yield: consumers may mutate z
                    yield slice(a, b), z
                    if neg is not None:
                        yield slice(lo, hi), neg

            return _anti_iter(), warns, n_paths

        def _pseudo_iter():
            for a, b in path_chunks(n_paths, cols, max_cells):
                yield slice(a, b), self.normals_block(name, a, b, cols)

        return _pseudo_iter(), warns, n_paths

    def normals(
        self, name: str, n_paths: int, cols: int, antithetic: bool = False, qmc: bool = False
    ) -> tuple[np.ndarray, list[str], int]:
        """Full (n_used, cols) float64 normal matrix. Memory-hungry: prefer normal_chunks
        for big runs. Returns (Z, warnings, n_used)."""
        it, warns, n_used = self.normal_chunks(name, n_paths, cols, antithetic, qmc)
        z = np.empty((n_used, cols))
        for rows, blk in it:
            z[rows] = blk
        return z, warns, n_used


def normals(
    n_paths: int, horizon: int, seed: int, antithetic: bool = False, qmc: bool = False
) -> tuple[np.ndarray, list[str], int]:
    """DEPRECATED thin wrapper (kept one release): Streams(seed).normals('normals', ...)."""
    return Streams(seed).normals("normals", n_paths, horizon, antithetic, qmc)
