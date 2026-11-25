"""Declarative engine registry. Imports are lazy so a missing/broken engine only affects itself.

Only this file lists engines; adding one is a single line in `_SPECS` ("module:Class").
"""
from __future__ import annotations

import importlib
from functools import lru_cache
from typing import Any

from core.types import Engine

_SPECS: dict[str, str] = {
    "gbm": "engines.gbm:GBM",
    "merton": "engines.merton:Merton",
    "heston": "engines.heston:Heston",
    "garch": "engines.garch:GARCH",
    "gjr_garch": "engines.garch:GJRGARCH",
    "egarch": "engines.garch:EGARCH",
    "bootstrap_iid": "engines.bootstrap:IIDBootstrap",
    "bootstrap_block": "engines.bootstrap:BlockBootstrap",
    "fhs": "engines.fhs:FHS",
    "hmm": "engines.hmm:HMM",
    "copula": "engines.copula:Copula",
    "vg": "engines.levy:VarianceGamma",
    "nig": "engines.levy:NIG",
}


def _load_class(name: str):
    """Import and return the engine class, or raise NotImplementedError."""
    module, _, cls = _SPECS[name].partition(":")
    try:
        mod = importlib.import_module(module)
    except ModuleNotFoundError as exc:
        if exc.name == module:
            raise NotImplementedError(f"engine {name} not implemented yet") from exc
        raise NotImplementedError(
            f"engine {name} not implemented yet (import failed: {exc})"
        ) from exc
    except ImportError as exc:
        raise NotImplementedError(f"engine {name} not implemented yet (import failed: {exc})") from exc
    try:
        return getattr(mod, cls)
    except AttributeError as exc:
        raise NotImplementedError(f"engine {name} not implemented yet") from exc


def get_engine(name: str, **options: Any) -> Engine:
    """Instantiate engine `name` with constructor `options`.

    KeyError: unknown name. NotImplementedError: known name whose module/class is not there yet."""
    if name not in _SPECS:
        raise KeyError(f"unknown engine {name!r}; known engines: {list(_SPECS)}")
    return _load_class(name)(**options)


@lru_cache(maxsize=1)
def _available() -> tuple[str, ...]:
    ok = []
    for name in _SPECS:
        try:
            _load_class(name)
        except NotImplementedError:
            continue
        ok.append(name)
    return tuple(ok)


def available() -> list[str]:
    """Names (in _SPECS order) whose module imports and whose class exists. Cached."""
    return list(_available())


available.cache_clear = _available.cache_clear  # type: ignore[attr-defined]
