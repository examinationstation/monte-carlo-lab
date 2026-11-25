"""GET /health, GET /symbols, GET /data."""
from __future__ import annotations

import sys
from datetime import date
from importlib import metadata
from typing import Any, Literal, Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, ValidationError

import data
from api.schemas import DataInfo, DataSpec, SymbolHit
from api.services.simulate import data_info, load_or_http
from engines import registry

router = APIRouter()

MAX_POINTS = 5000
_PKGS = ["numpy", "pandas", "scipy", "fastapi", "pydantic", "duckdb", "uvicorn",
         "pandas_market_calendars", "yfinance"]


class Health(BaseModel):
    status: str
    python: str
    version: str
    engines: list[str]
    packages: dict[str, Optional[str]]


class DataSeries(BaseModel):
    info: DataInfo
    dates: list[date]
    close: list[float]


def _ver(name: str) -> Optional[str]:
    for n in (name, name.replace("_", "-")):
        try:
            return metadata.version(n)
        except metadata.PackageNotFoundError:
            continue
    return None


@router.get("/health", response_model=Health)
def health() -> Health:
    return Health(
        status="ok",
        python=sys.executable,
        version=sys.version.split()[0],
        engines=registry.available(),
        packages={p: _ver(p) for p in _PKGS},
    )


@router.get("/symbols", response_model=list[SymbolHit])
def symbols(q: str = "", limit: int = Query(10, ge=1, le=100)) -> list[dict[str, Any]]:
    return data.search_symbols(q, limit)


@router.get("/data", response_model=DataSeries)
def get_data(
    symbol: str,
    start: Optional[date] = None,
    end: Optional[date] = None,
    source: Literal["auto", "yfinance", "twelvedata", "ccxt", "sample"] = "auto",
) -> DataSeries:
    try:
        spec = DataSpec(symbol=symbol, start=start, end=end, source=source)
    except ValidationError as e:
        raise HTTPException(422, "; ".join(err["msg"] for err in e.errors())) from e
    s, e_ = spec.resolved()
    pdata = load_or_http(spec.symbol, s, e_, spec.source)
    close = pdata.frame["adj_close"].iloc[-MAX_POINTS:]
    return DataSeries(
        info=data_info(pdata),
        dates=[d.date() for d in close.index],
        close=[float(v) for v in close.to_numpy()],
    )
