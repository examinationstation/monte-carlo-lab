"""GET /engines: capability listing for the UI."""
from __future__ import annotations

from typing import get_args

from fastapi import APIRouter
from pydantic import BaseModel

from api.schemas import EngineName
from engines import registry

router = APIRouter()


class EngineInfo(BaseModel):
    name: str
    available: bool
    param_keys: list[str]
    supports_antithetic: bool
    supports_qmc: bool
    multi_asset: bool
    description: str


def _describe(name: str, available: bool) -> EngineInfo:
    eng = None
    if available:
        try:
            eng = registry.get_engine(name)
        except Exception:  # noqa: BLE001 - a broken engine is listed as unavailable
            available = False
    if eng is None:
        return EngineInfo(name=name, available=False, param_keys=[], supports_antithetic=False,
                          supports_qmc=False, multi_asset=False, description="")
    import sys

    mod = sys.modules.get(type(eng).__module__)
    desc = ""
    for text in (type(eng).__doc__, getattr(mod, "__doc__", None)):
        lines = [ln.strip() for ln in (text or "").splitlines() if ln.strip()]
        if lines:
            desc = lines[0]
            break
    return EngineInfo(
        name=name,
        available=True,
        param_keys=sorted(getattr(eng, "param_keys", [])),
        supports_antithetic=bool(getattr(eng, "supports_antithetic", False)),
        supports_qmc=bool(getattr(eng, "supports_qmc", False)),
        multi_asset=bool(getattr(eng, "multi_asset", False)),
        description=desc,
    )


@router.get("/engines", response_model=list[EngineInfo])
def engines() -> list[EngineInfo]:
    have = set(registry.available())
    return [_describe(n, n in have) for n in get_args(EngineName)]
