"""GET /console: read-only Omega dev panel data (docs/ status, verifier reports, lessons)."""
from __future__ import annotations

from fastapi import APIRouter

from api.schemas import ConsoleInfo
from api.services.console import build_console

router = APIRouter()


@router.get("/console", response_model=ConsoleInfo)
def console() -> ConsoleInfo:
    return build_console()
