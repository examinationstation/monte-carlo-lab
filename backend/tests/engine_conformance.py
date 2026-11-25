"""Reusable conformance harness for Monte Carlo engines (contract rev 3).

    from engine_conformance import run_conformance
    run_conformance("gbm")

Every engine in `engines.registry.available()` must pass every check (see
tests/test_engine_conformance.py, which parametrises over the registry).
"""
from __future__ import annotations

import json
from typing import Any

import numpy as np
import pandas as pd

from core.types import EngineResult, FitResult
from engines._util import validate_overrides
from engines.registry import get_engine

N_OBS = 2500
S0_SINGLE = 100.0
S0_MULTI = np.array([100.0, 50.0, 20.0])
H, N = 60, 2000


def make_returns(n: int = N_OBS, seed: int = 0, n_assets: int = 1) -> pd.Series | pd.DataFrame:
    """Synthetic DAILY LOG returns: Student-t(6) shocks with GARCH(1,1) volatility clustering
    (long-run daily vol ~1.2%), small positive drift, regime-ish enough for GARCH/HMM to fit.
    n_assets > 1 -> correlated DataFrame (single common factor, rho ~ 0.5)."""
    rng = np.random.default_rng(seed)
    idx = pd.bdate_range("2012-01-02", periods=n, tz="UTC")
    df_t = 6.0
    scale = np.sqrt((df_t - 2.0) / df_t)
    omega, alpha, beta = 0.012**2 * 0.05, 0.08, 0.87

    def one(common: np.ndarray | None) -> np.ndarray:
        eps = rng.standard_t(df_t, n) * scale
        if common is not None:
            eps = np.sqrt(0.5) * common + np.sqrt(0.5) * eps
        r = np.empty(n)
        var = omega / (1 - alpha - beta)
        for t in range(n):
            r[t] = 0.0004 + np.sqrt(var) * eps[t]
            var = omega + alpha * (r[t] - 0.0004) ** 2 + beta * var
        return r

    if n_assets == 1:
        return pd.Series(one(None), index=idx, name="ret")
    common = rng.standard_t(df_t, n) * scale
    cols = {f"A{i}": one(common) for i in range(n_assets)}
    return pd.DataFrame(cols, index=idx)


def _fixture(engine, returns_fixture):
    if returns_fixture is not None:
        return returns_fixture
    return make_returns(n_assets=3) if engine.multi_asset else make_returns()


def _check_paths(res: EngineResult, S0, n: int, h: int, multi: bool, tag: str) -> np.ndarray:
    p = res.paths
    assert isinstance(res, EngineResult), f"{tag}: simulate must return EngineResult"
    assert p.dtype == np.float32, f"{tag}: paths dtype {p.dtype}, need float32"
    if multi:
        assert p.ndim == 3 and p.shape[0] == len(S0) and p.shape[2] == h + 1, f"{tag}: bad 3-D shape {p.shape}"
        assert res.asset_names and len(res.asset_names) == p.shape[0], f"{tag}: asset_names missing"
        assert np.array_equal(p[:, :, 0], np.broadcast_to(np.asarray(S0, dtype=np.float32)[:, None], p.shape[:2])), \
            f"{tag}: column 0 != S0"
        prim = p[0]
    else:
        assert p.ndim == 2 and p.shape[1] == h + 1, f"{tag}: bad shape {p.shape}"
        assert np.all(p[:, 0] == np.float32(S0)), f"{tag}: column 0 != S0"
        prim = p
    assert np.isfinite(p).all(), f"{tag}: non-finite prices"
    assert (p > 0).all(), f"{tag}: non-positive prices"
    assert isinstance(res.warnings, list), f"{tag}: warnings must be a list"
    n_out = prim.shape[0]
    assert n_out >= n if tag != "base" else n_out == n, f"{tag}: got {n_out} paths for n={n}"
    ex = res.extra
    if "variance_paths" in ex:
        v = np.asarray(ex["variance_paths"])
        assert v.shape == prim.shape and np.isfinite(v).all() and (v >= 0).all(), f"{tag}: bad variance_paths"
    if "regime_paths" in ex:
        assert np.asarray(ex["regime_paths"]).shape == prim.shape, f"{tag}: bad regime_paths"
    if "jump_counts" in ex:
        assert np.asarray(ex["jump_counts"]).shape == (n_out,), f"{tag}: bad jump_counts"
    if "portfolio_paths" in ex:
        assert np.asarray(ex["portfolio_paths"]).shape == prim.shape, f"{tag}: bad portfolio_paths"
    return prim


def run_conformance(engine_name: str, returns_fixture=None, engine=None) -> dict[str, Any]:
    """Run all checks; raises AssertionError/ValueError on the first failure.
    Returns {"engine", "checks": [names]} for reporting."""
    eng = engine if engine is not None else get_engine(engine_name)
    done: list[str] = []
    multi = bool(eng.multi_asset)
    rets = _fixture(eng, returns_fixture)
    S0: Any = S0_MULTI.copy() if multi else S0_SINGLE

    # protocol attributes
    for attr in ("name", "param_keys", "supports_antithetic", "supports_qmc", "multi_asset", "min_obs"):
        assert hasattr(eng, attr), f"engine missing protocol attribute {attr!r}"
    assert isinstance(eng.param_keys, (set, frozenset)) and all(isinstance(k, str) for k in eng.param_keys)
    done.append("protocol")

    # 1. fit -> FitResult, JSON-serialisable params/history; too few obs -> ValueError
    fit = eng.fit(rets)
    assert isinstance(fit, FitResult), "fit must return FitResult"
    json.dumps({"params": fit.params, "history": fit.history, "warnings": fit.warnings})
    assert isinstance(fit.warnings, list)
    missing = set(eng.param_keys) - set(fit.params)
    assert not missing, f"param_keys {sorted(missing)} absent from fit.params (overrides could not apply)"
    try:
        eng.fit(rets.iloc[: max(0, eng.min_obs - 1)])
    except ValueError as exc:
        assert str(eng.min_obs) in str(exc) or "need" in str(exc), f"unhelpful min_obs message: {exc}"
    else:
        raise AssertionError(f"fit with {eng.min_obs - 1} obs must raise ValueError (min_obs={eng.min_obs})")
    done.append("fit")

    # 2. simulate basics
    res = eng.simulate(fit, S0, H, N, 123)
    prim = _check_paths(res, S0, N, H, multi, "base")
    json.dumps(res.params)
    done.append("simulate")

    # 3. determinism
    again = eng.simulate(fit, S0, H, N, 123)
    assert np.array_equal(res.paths, again.paths), "same seed must give identical paths"
    other = eng.simulate(fit, S0, H, N, 124)
    assert not np.array_equal(res.paths, other.paths), "different seed must give different paths"
    done.append("reproducible")

    # 4. minimal inputs
    tiny = eng.simulate(fit, S0, 1, 1, 5)
    _check_paths(tiny, S0, 1, 1, multi, "tiny")
    done.append("n=1,h=1")

    # 5. override-key validation (the service checks keys against param_keys BEFORE fit)
    try:
        validate_overrides({"__bogus__": 1.0}, eng.param_keys)
    except ValueError:
        pass
    else:
        raise AssertionError("validate_overrides must raise ValueError for unknown keys")
    done.append("override keys")

    # 6. antithetic / qmc
    for flag in ("antithetic", "qmc"):
        kw = {flag: True}
        if getattr(eng, f"supports_{flag}"):
            r = eng.simulate(fit, S0, H, N, 9, **kw)
            pr = _check_paths(r, S0, N, H, multi, flag)
            if flag == "qmc":
                assert pr.shape[0] >= N and (pr.shape[0] & (pr.shape[0] - 1)) == 0, "qmc n_used must be 2^m"
                assert any("qmc" in w for w in r.warnings), "qmc rounding must be reported in warnings"
        else:
            try:
                eng.simulate(fit, S0, H, N, 9, **kw)
            except ValueError:
                pass
            else:
                raise AssertionError(f"engine does not support {flag}: simulate must raise ValueError")
        done.append(flag)

    # 7. loose drift sanity: median daily log growth near the sample mean log return
    r_prim = rets.iloc[:, 0] if multi else rets
    m_emp, s_emp = float(r_prim.mean()), float(r_prim.std())
    base_prim = prim
    med = float(np.median(np.log(base_prim[:, -1].astype(np.float64) / (S0[0] if multi else S0)))) / H
    assert abs(med - m_emp) < max(0.0015, 0.25 * s_emp), \
        f"median daily log growth {med:.5f} far from sample mean {m_emp:.5f}"
    done.append("drift sanity")

    # 8. params-only (state=None). History-based engines (needs_state=True, contract rev 3.1)
    # cannot simulate without their fitted history and must say so with a clear ValueError.
    bare = FitResult(params=fit.params, state=None, history=fit.history, warnings=[])
    if getattr(eng, "needs_state", False):
        try:
            eng.simulate(bare, S0, H, 500, 77)
        except ValueError as e:
            assert "requires" in str(e).lower(), f"state=None: unclear error {e!r}"
        else:
            raise AssertionError("needs_state engine simulated without state")
        done.append("state=None rejected (needs_state)")
    else:
        rb = eng.simulate(bare, S0, H, 500, 77)
        _check_paths(rb, S0, 500, H, multi, "state=None")
        done.append("state=None")

    return {"engine": eng.name, "checks": done}
