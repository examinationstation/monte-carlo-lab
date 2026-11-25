"""Strategy registry: built-ins plus user plugins from backend/strategies_user/*.py.

A plugin module exposes `STRATEGY = MyStrategy()` (see strategies_user/example_plugin.py.txt).
Plugins that fail to import, or expose no valid STRATEGY, are skipped with a logged warning.
Plugins cannot shadow a built-in name.
"""
from __future__ import annotations

import importlib.util
import logging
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
        try:
            spec = importlib.util.spec_from_file_location(f"strategies_user.{path.stem}", path)
            mod = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(mod)
            strat = getattr(mod, "STRATEGY")
            missing = [a for a in _REQUIRED if not hasattr(strat, a)]
            if missing:
                raise AttributeError(f"STRATEGY lacks {missing}")
            if strat.name in _BUILTIN or strat.name in out:
                raise ValueError(f"name {strat.name!r} already registered")
            out[strat.name] = strat
        except Exception as exc:  # never crash the app on a bad plugin
            log.warning("skipping user strategy %s: %s", path.name, exc)
    return out


def reload_user() -> None:
    """Forget cached plugins; the next call re-scans strategies_user/."""
    global _user_cache
    _user_cache = None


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
