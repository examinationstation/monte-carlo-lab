"""Omega Monte Carlo Lab API. Run from backend/: uvicorn api.main:app --port 8000"""
from __future__ import annotations

from contextlib import asynccontextmanager

import math

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware

from api.routes import backtest, console, engines, forecast, health, runs, simulate

@asynccontextmanager
async def lifespan(_: FastAPI):
    from api import store
    try:
        store.sweep_interrupted()
    except Exception:  # noqa: BLE001 - a store problem must not stop the app booting
        pass
    import threading

    from api.services.simulate import prewarm_calendar

    def _warm() -> None:
        try:
            prewarm_calendar()
        except Exception:  # noqa: BLE001
            pass

    threading.Thread(target=_warm, daemon=True, name="calendar-prewarm").start()
    yield


app = FastAPI(title="Omega Monte Carlo Lab", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def _json_safe(o):
    """Validation details can echo inf/nan inputs, which JSON cannot carry: render as strings."""
    if isinstance(o, float) and not math.isfinite(o):
        return str(o)
    if isinstance(o, dict):
        return {str(k): _json_safe(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [_json_safe(v) for v in o]
    return o


@app.exception_handler(RequestValidationError)
async def _validation_handler(_: Request, exc: RequestValidationError) -> JSONResponse:
    details = _json_safe(jsonable_encoder(exc.errors(), custom_encoder={Exception: str}))
    return JSONResponse(status_code=422, content={"detail": details})


app.add_middleware(GZipMiddleware, minimum_size=1000)  # /runs/{id}/origins can be large

# DNS-rebinding guard: only loopback names (the Vite proxy forwards Host localhost:5173; the port
# is ignored by the middleware). "testserver" is the Starlette TestClient host.
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"])

app.include_router(health.router)
app.include_router(engines.router)
app.include_router(simulate.router)
app.include_router(forecast.router)
app.include_router(backtest.router)
app.include_router(runs.router)
app.include_router(console.router)
