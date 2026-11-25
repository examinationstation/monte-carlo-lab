"""Background job runner with in-memory progress state (polled by the WebSocket route)."""
from __future__ import annotations

import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable, Optional

from fastapi import HTTPException

from backtest import Cancelled

from . import store

_POOL = ThreadPoolExecutor(max_workers=2, thread_name_prefix="omega-job")
_LOCK = threading.Lock()
_STATE: dict[str, dict[str, Any]] = {}


EVICT_AFTER_S = 600.0
_FINAL = ("done", "error", "cancelled")


def _evict_locked(now: float) -> None:
    for rid in [r for r, s in _STATE.items()
                if s.get("finished_at") is not None and now - s["finished_at"] > EVICT_AFTER_S]:
        del _STATE[rid]


def _update(run_id: str, **kw: Any) -> None:
    with _LOCK:
        st = _STATE.get(run_id)
        if st is None:
            return
        if st["status"] in _FINAL:
            return
        st.update(kw)
        st["seq"] += 1
        if st["status"] in _FINAL:
            st["finished_at"] = time.monotonic()
        _evict_locked(time.monotonic())


def cancel(run_id: str) -> bool:
    """Request cancellation of a queued/running background job. True if a live job was flagged.
    Work cooperates through is_cancelled(run_id) (modes call cancel() and raise Cancelled)."""
    with _LOCK:
        st = _STATE.get(run_id)
        if st is None or st["status"] in _FINAL:
            return False
        st["cancel_requested"] = True
        return True


def is_cancelled(run_id: str) -> bool:
    with _LOCK:
        st = _STATE.get(run_id)
        return bool(st and st.get("cancel_requested"))


def snapshot(run_id: str) -> Optional[dict[str, Any]]:
    with _LOCK:
        st = _STATE.get(run_id)
        return dict(st) if st else None


def progress_fn(run_id: str) -> Callable[[float, str], None]:
    def cb(pct: float, stage: str) -> None:
        _update(run_id, status="running", pct=max(0.0, min(99.0, float(pct))), stage=str(stage))
    return cb


def submit(run_id: str, work: Callable[[Callable[[float, str], None]], Optional[float]]) -> None:
    """Run `work(progress)` in the pool. `work` persists its own result and returns runtime_ms."""
    with _LOCK:
        _evict_locked(time.monotonic())
        _STATE[run_id] = {"run_id": run_id, "seq": 0, "status": "queued", "pct": 0.0,
                          "stage": "queued", "message": None, "finished_at": None}

    def runner() -> None:
        _update(run_id, status="running", stage="starting")
        try:
            if is_cancelled(run_id):
                raise Cancelled()
            store.set_status(run_id, "running")
            work(progress_fn(run_id))
        except Cancelled:
            store.cancelled(run_id)
            _update(run_id, status="cancelled", stage="cancelled", message="cancelled")
        except HTTPException as e:
            msg = str(e.detail)
            store.fail(run_id, msg)
            _update(run_id, status="error", stage="error", message=msg)
        except Exception as e:  # noqa: BLE001 - surface any failure to the client
            msg = f"{type(e).__name__}: {e}"
            store.fail(run_id, msg)
            _update(run_id, status="error", stage="error", message=msg)
        else:
            _update(run_id, status="done", pct=100.0, stage="done")

    _POOL.submit(runner)
