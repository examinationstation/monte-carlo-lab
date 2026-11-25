"""POST /simulate (backtest and optimise live in routes/backtest.py)."""
from __future__ import annotations

from typing import Union

from fastapi import APIRouter, HTTPException

from api import jobs, store
from api.schemas import JobAccepted, SimRequest, SimResult
from api.services.simulate import SYNC_MAX_SECONDS, estimate_simulation, prepare_engine, run_simulation

router = APIRouter()


def _persist(req: SimRequest, run_id: str, progress=None, engine=None) -> SimResult:
    res = run_simulation(req, progress, run_id=run_id, engine=engine)
    store.complete(run_id, res.model_dump_json(), res.runtime_ms)
    return res


@router.post("/simulate", response_model=Union[SimResult, JobAccepted])
def simulate(req: SimRequest, background: bool = False):
    engine = prepare_engine(req)  # cheap 422/501 checks: no run row for these
    if not background:
        est = estimate_simulation(req)["est_seconds"]
        if est > SYNC_MAX_SECONDS:
            raise HTTPException(422, f"estimated {est:.0f} s — use background=true")
    run_id = store.new_run_id()
    store.create(run_id, "simulate", req.data.symbol, req.engine, req.seed,
                 req.model_dump(mode="json"),
                 status="queued" if background else "running")
    if background:
        jobs.submit(run_id, lambda progress: _persist(req, run_id, progress, engine))
        return JobAccepted(run_id=run_id, status="queued")
    try:
        return _persist(req, run_id, engine=engine)
    except HTTPException as e:
        store.fail(run_id, str(e.detail))
        raise
    except Exception as e:  # noqa: BLE001
        store.fail(run_id, f"{type(e).__name__}: {e}")
        raise




@router.post("/simulate/estimate")
def simulate_estimate(req: SimRequest):
    return estimate_simulation(req)
