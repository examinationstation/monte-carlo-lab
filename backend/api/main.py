"""Omega Monte Carlo Lab API. Run from backend/: uvicorn api.main:app --port 8000"""
from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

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

app.add_middleware(GZipMiddleware, minimum_size=1000)  # /runs/{id}/origins can be large

app.include_router(health.router)
app.include_router(engines.router)
app.include_router(simulate.router)
app.include_router(forecast.router)
app.include_router(backtest.router)
app.include_router(runs.router)
app.include_router(console.router)
