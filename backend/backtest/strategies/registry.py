"""Strategy registry: built-ins plus user plugins from backend/strategies_user/*.py.

A plugin module exposes `STRATEGY = MyStrategy()` (see strategies_user/example_plugin.py.txt).
Plugins that fail to import, or expose no valid STRATEGY, are skipped with a logged warning.
Plugins cannot shadow a built-in name.
"""
from __future__ import annotations

import importlib.util
import logging
import sys
from pathlib import Path
from typing import Any

from backtest.strategies.builtin import BUILTINS
from backtest.strategies.mc_signal import MCSignal

log = logging.getLogger(__name__)

USER_DIR = Path(__file__).resolve().parents[2] / "strategies_user"
_REQUIRED = ("name", "defaults", "space", "uses_short", "warmup", "positions")

_BUILTIN: dict[str, Any] = {s.name: s for s in [*BUILTINS, MCSignal()]}
_user_cache: dict[str, Any] | None = None


def _load_user() -> dict[str, Any]:
    out: dict[str, Any] = {}
    if not USER_DIR.is_dir():
        return out
    for path in sorted(USER_DIR.glob("*.py")):
        if path.name.startswith("_"):
            continue
        modname = f"strategies_user.{path.stem}"
        try:
            spec = importlib.util.spec_from_file_location(modname, path)
            mod = importlib.util.module_from_spec(spec)
            sys.modules[modname] = mod          # before exec: @dataclass etc. look themselves up here
            spec.loader.exec_module(mod)
            strat = getattr(mod, "STRATEGY")
            missing = [a for a in _REQUIRED if not hasattr(strat, a)]
            if missing:
                raise AttributeError(f"STRATEGY lacks {missing}")
            if strat.name in _BUILTIN or strat.name in out:
                raise ValueError(f"name {strat.name!r} already registered")
            out[strat.name] = strat
        except BaseException as exc:  # never crash the app on a bad plugin (incl. SystemExit)
            sys.modules.pop(modname, None)
            log.warning("skipping user strategy %s: %s: %s", path.name, type(exc).__name__, exc)
    return out


_causal_cache: dict[tuple, str | None] = {}
_CUTS = (0.5, 0.75, 0.9)
_MIN_CAUSAL_ROWS = 40


def causality_error(strategy, frame, params: dict[str, Any], ppy: int) -> str | None:
    """Poison check for USER plugins (built-ins are covered by the conformance tests): the
    positions computed on a truncated prefix must equal the full-data positions up to the cut.
    Returns a message when the plugin leaks the future, else None. Cached per plugin and params."""
    if strategy.name in _BUILTIN or len(frame) < _MIN_CAUSAL_ROWS:
        return None
    key = (strategy.name, repr(sorted((params or {}).items())))
    if key in _causal_cache:
        return _causal_cache[key]
    import numpy as np
    msg: str | None = None
    try:
        full = np.asarray(strategy.positions(frame, params, ppy), dtype=float)
        for frac in _CUTS:
            cut = int(len(frame) * frac)
            pre = np.asarray(strategy.positions(frame.iloc[:cut], params, ppy), dtype=float)
            a, b = pre[:cut], full[:cut]
            if a.shape != b.shape or not np.allclose(a, b, equal_nan=True, rtol=1e-9, atol=1e-12):
                bad = int(np.argmax(~np.isclose(a, b, equal_nan=True, rtol=1e-9, atol=1e-12))) if a.shape == b.shape else 0
                msg = (f"strategy {strategy.name!r} is not causal: its positions up to row {cut - 1} change "
                       f"when later data is added (first difference at row {bad}). It reads the future, "
                       "so its backtest would be meaningless.")
                break
    except Exception:  # a plugin that errors on a prefix is reported by the normal run path
        msg = None
    _causal_cache[key] = msg
    return msg


def reload_user() -> None:
    """Forget cached plugins; the next call re-scans strategies_user/."""
    global _user_cache
    _user_cache = None
    _causal_cache.clear()


def _all() -> dict[str, Any]:
    global _user_cache
    if _user_cache is None:
        _user_cache = _load_user()
    return {**_BUILTIN, **_user_cache}


def names() -> list[str]:
    return list(_all())


def get(name: str):
    reg = _all()
    if name not in reg:
        raise KeyError(f"unknown strategy {name!r}; known: {list(reg)}")
    return reg[name]


def validate_params(strategy, params: dict[str, Any] | None) -> dict[str, Any]:
    """Fill defaults and reject unknown keys (ValueError). `strategy` is an object or a name."""
    s = get(strategy) if isinstance(strategy, str) else strategy
    if hasattr(s, "resolve"):
        return s.resolve(params)
    params = dict(params or {})
    unknown = sorted(set(params) - set(s.defaults))
    if unknown:
        raise ValueError(f"unknown {s.name} params {unknown}; allowed: {sorted(s.defaults)}")
    return {**s.defaults, **params}
