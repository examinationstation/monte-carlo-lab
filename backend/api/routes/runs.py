"""GET /runs, /runs/{id}, /runs/{a}/diff/{b}, WS /progress/{run_id}."""
from __future__ import annotations

import asyncio
import json
from typing import Optional

from fastapi import APIRouter, HTTPException, Query, Response, WebSocket, WebSocketDisconnect

from api import jobs, store
from api.schemas import Progress, RunDiff, RunKind, RunSummary
from api.services.runs import diff_runs

router = APIRouter()


@router.get("/runs", response_model=list[RunSummary])
def runs(kind: Optional[RunKind] = None, limit: int = Query(50, ge=1, le=500)):
    return store.list_runs(kind, limit)


# NB: declared before /runs/{run_id} is irrelevant (different segment count), kept explicit.
@router.get("/runs/{a}/diff/{b}", response_model=RunDiff)
def diff(a: str, b: str):
    return diff_runs(a, b)


@router.get("/runs/{run_id}")
def run_detail(run_id: str):
    row = store.get_row(run_id)
    if row is None:
        raise HTTPException(404, f"run {run_id} not found")
    if row["status"] == "done" and row["result_json"]:
        return Response(content=row["result_json"], media_type="application/json")
    if row["status"] == "done":  # done but no result stored (file removed by hand)
        raise HTTPException(410, f"run {run_id} is done but its result file is missing")
    body = {"run_id": run_id, "status": row["status"], "kind": row["kind"]}
    if row["status"] in ("error", "cancelled") and row["result_json"]:
        body["message"] = json.loads(row["result_json"]).get("error")
    return body


@router.post("/runs/{run_id}/cancel")
def cancel_run(run_id: str):
    """Ask a queued/running background run to stop. The run ends with status 'error' and
    message 'cancelled' once its loop notices (within about a second)."""
    row = store.get_row(run_id)
    if row is None:
        raise HTTPException(404, f"run {run_id} not found")
    if row["status"] not in ("queued", "running"):
        return {"run_id": run_id, "status": row["status"], "cancelled": False}
    flagged = jobs.cancel(run_id)
    if not flagged:
        raise HTTPException(
            409, f"run {run_id} cannot be cancelled: it is a synchronous run (no background job) "
                 "or has just finished. Use background=true for runs you may want to stop.")
    return {"run_id": run_id, "status": row["status"], "cancelled": flagged}


def _msg(run_id: str, seq: int, status: str, pct: float, stage: str, message=None) -> str:
    return Progress(run_id=run_id, seq=seq, status=status, pct=pct, stage=stage,
                    message=message).model_dump_json()


@router.websocket("/progress/{run_id}")
async def progress(ws: WebSocket, run_id: str):
    await ws.accept()
    try:
        snap = jobs.snapshot(run_id)
        if snap is None:
            row = await asyncio.to_thread(store.get_row, run_id)
            if row is None:
                await ws.send_text(_msg(run_id, 0, "error", 0, "unknown", "unknown run_id"))
            elif row["status"] == "done":
                await ws.send_text(_msg(run_id, 1, "done", 100, "done"))
            elif row["status"] == "cancelled":
                await ws.send_text(_msg(run_id, 1, "cancelled", 0, "cancelled", "cancelled"))
            elif row["status"] == "error":
                err = json.loads(row["result_json"] or "{}").get("error")
                await ws.send_text(_msg(run_id, 1, "error", 0, "error", err or "run failed"))
            else:
                await ws.send_text(_msg(run_id, 1, "error", 0, "lost",
                                        f"run is {row['status']} but no worker is attached"))
            await ws.close()
            return
        last = -1
        while True:
            snap = jobs.snapshot(run_id)
            if snap and snap["seq"] != last:
                last = snap["seq"]
                await ws.send_text(_msg(run_id, snap["seq"], snap["status"], snap["pct"],
                                        snap["stage"], snap["message"]))
                if snap["status"] in ("done", "error", "cancelled"):
                    break
            await asyncio.sleep(0.1)
        await ws.close()
    except WebSocketDisconnect:
        return
