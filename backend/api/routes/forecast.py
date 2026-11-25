"""POST /forecast, GET /models, GET /runs/{run_id}/origins."""
from __future__ import annotations

import re
from typing import Optional, Union

from fastapi import APIRouter, HTTPException, Query

from api import jobs, store
from api.schemas import Forecast, ForecastRequest, JobAccepted
from api.services.forecast import (
    SYNC_MAX_SECONDS, estimate_cost, prepare_forecast, read_origins, run_forecast,
)
from models import registry

router = APIRouter()
_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def _persist(req: ForecastRequest, run_id: str, progress=None) -> Forecast:
    res = run_forecast(req, progress, run_id=run_id)
    store.complete(run_id, res.model_dump_json(), res.runtime_ms)
    return res


@router.post("/forecast", response_model=Union[Forecast, JobAccepted])
def forecast(req: ForecastRequest, background: bool = False):
    prepare_forecast(req)  # cheap 422/501 checks: no run row for these
    if not background:
        est = estimate_cost(req)["est_seconds"]
        if est > SYNC_MAX_SECONDS:
            raise HTTPException(422, f"estimated {est:.0f} s — use background=true")
    run_id = store.new_run_id()
    store.create(run_id, "forecast", req.data.symbol, ",".join(list(req.models) + [f"mc:{e}" for e in req.engines]), req.seed,
                 req.model_dump(mode="json"),
                 status="queued" if background else "running")
    if background:
        jobs.submit(run_id, lambda progress: _persist(req, run_id, progress))
        return JobAccepted(run_id=run_id, status="queued")
    try:
        return _persist(req, run_id)
    except HTTPException as e:
        store.fail(run_id, str(e.detail))
        raise
    except Exception as e:  # noqa: BLE001
        store.fail(run_id, f"{type(e).__name__}: {e}")
        raise


@router.post("/forecast/estimate")
def estimate(req: ForecastRequest):
    return estimate_cost(req)


@router.get("/models")
def models():
    return [registry.describe(n) for n in registry.names()]


@router.get("/runs/{run_id}/origins")
def origins(run_id: str, model: Optional[str] = None, offset: int = Query(0, ge=0),
            limit: int = Query(100, ge=1, le=1000)):
    if not _ID_RE.match(run_id):
        raise HTTPException(422, "invalid run_id")
    return read_origins(run_id, model, offset, limit)
