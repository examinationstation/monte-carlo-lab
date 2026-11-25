"""Run persistence helpers and run diffing."""
from __future__ import annotations

import json
from typing import Any

from fastapi import HTTPException

from api import store
from api.schemas import RunDiff


def flatten(obj: Any, prefix: str = "") -> dict[str, Any]:
    """Flatten nested dicts to dotted paths; lists and scalars are leaves."""
    out: dict[str, Any] = {}
    if isinstance(obj, dict):
        for k, v in obj.items():
            out.update(flatten(v, f"{prefix}.{k}" if prefix else str(k)))
    else:
        out[prefix] = obj
    return out


def _is_num(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _load(run_id: str) -> dict[str, Any]:
    row = store.get_row(run_id)
    if row is None:
        raise HTTPException(404, f"run {run_id} not found")
    return row


def diff_runs(a: str, b: str) -> RunDiff:
    ra, rb = _load(a), _load(b)
    qa, qb = flatten(json.loads(ra["request_json"])), flatten(json.loads(rb["request_json"]))
    request_changes = {
        k: [qa.get(k), qb.get(k)]
        for k in sorted(set(qa) | set(qb))
        if qa.get(k) != qb.get(k)
    }

    def metrics(row: dict[str, Any]) -> dict[str, Any]:
        if not row["result_json"]:
            return {}
        res = json.loads(row["result_json"])
        block = res.get("stats") if row["kind"] == "simulate" else res.get("metrics")
        return {k: v for k, v in flatten(block or {}).items() if v is None or _is_num(v)}

    ma, mb = metrics(ra), metrics(rb)
    metric_changes = {
        k: [ma.get(k), mb.get(k)]
        for k in sorted(set(ma) | set(mb))
        if ma.get(k) != mb.get(k)
    }
    return RunDiff(a=a, b=b, request_changes=request_changes, metric_changes=metric_changes)
