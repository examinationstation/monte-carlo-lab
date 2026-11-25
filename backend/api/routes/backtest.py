"""POST /backtest, /optimise (+ /estimate), GET /backtest/modes|strategies|scenarios."""
from __future__ import annotations

import re
from typing import Callable, Union

from fastapi import APIRouter, HTTPException, Query

from api import jobs, store
from api.schemas import (
    BacktestRequest, BacktestResult, JobAccepted, OptimiseRequest, OptimiseResult,
)
from api.services import backtest as svc
from backtest import Cancelled

router = APIRouter()
_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def _persist(res, run_id: str):
    store.complete(run_id, res.model_dump_json(), res.runtime_ms)
    return res


def _dispatch(kind: str, symbol: str, method: str, req, background: bool, est: float,
              work: Callable):
    """Shared sync/background flow. `work(progress, run_id)` returns the result model."""
    if not background and est > svc.SYNC_MAX_SECONDS:
        raise HTTPException(422, f"estimated {est:.0f} s — use background=true")
    run_id = store.new_run_id()
    store.create(run_id, kind, symbol, method, req.seed, req.model_dump(mode="json"),
                 status="queued" if background else "running")
    if background:
        jobs.submit(run_id, lambda progress: _persist(work(progress, run_id), run_id).runtime_ms)
        return JobAccepted(run_id=run_id, status="queued")
    try:
        return _persist(work(None, run_id), run_id)
    except Cancelled:
        store.cancelled(run_id)
        raise HTTPException(409, "cancelled")
    except HTTPException as e:
        store.fail(run_id, str(e.detail))
        raise
    except Exception as e:  # noqa: BLE001
        store.fail(run_id, f"{type(e).__name__}: {e}")
        raise


@router.post("/backtest", response_model=Union[BacktestResult, JobAccepted])
def backtest(req: BacktestRequest, background: bool = False):
    svc.prepare_backtest(req)  # cheap 422/501 checks: no run row for these
    est = svc.estimate_backtest(req)["est_seconds"]
    return _dispatch("backtest", req.data.symbol, f"{req.strategy}/{req.mode}", req, background, est,
                     lambda progress, run_id: svc.run_backtest(req, progress, run_id))


@router.post("/backtest/estimate")
def backtest_estimate(req: BacktestRequest):
    return svc.estimate_backtest(req)


@router.post("/optimise", response_model=Union[OptimiseResult, JobAccepted])
def optimise(req: OptimiseRequest, background: bool = False):
    svc.prepare_optimise(req)
    est = svc.estimate_optimise(req)["est_seconds"]
    return _dispatch("optimise", req.data.symbol, f"{req.strategy}/{req.method}", req, background, est,
                     lambda progress, run_id: svc.run_optimise_request(req, progress, run_id))


@router.post("/optimise/estimate")
def optimise_estimate(req: OptimiseRequest):
    return svc.estimate_optimise(req)


@router.get("/runs/{run_id}/trials")
def run_trials(run_id: str, offset: int = Query(0, ge=0), limit: int = Query(100, ge=1, le=1000),
               full: bool = False):
    if not _ID_RE.match(run_id):
        raise HTTPException(422, "invalid run_id")
    return svc.trials_page(run_id, offset, limit, full)


@router.get("/backtest/modes")
def modes():
    return svc.describe_modes()


@router.get("/backtest/strategies")
def strategies_catalogue():
    return svc.describe_strategies()


@router.get("/backtest/scenarios")
def scenarios():
    return svc.describe_scenarios()
