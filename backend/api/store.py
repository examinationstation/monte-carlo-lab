"""DuckDB-backed run store. One short-lived connection per call, guarded by a lock."""
from __future__ import annotations

import hashlib
import json
import os
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

import duckdb

_LOCK = threading.RLock()
_DEFAULT_DB = Path(__file__).resolve().parent.parent / ".cache" / "runs.duckdb"
_initialised: set[str] = set()

_SCHEMA = """
CREATE TABLE IF NOT EXISTS runs (
    run_id VARCHAR PRIMARY KEY,
    kind VARCHAR,
    status VARCHAR,
    symbol VARCHAR,
    method VARCHAR,
    seed BIGINT,
    created_at VARCHAR,
    runtime_ms DOUBLE,
    request_hash VARCHAR,
    label VARCHAR,
    request_json VARCHAR,
    result_json VARCHAR
)
"""
_TRIALS_SCHEMA = """
CREATE TABLE IF NOT EXISTS trials (
    symbol VARCHAR,
    strategy VARCHAR,
    params_hash VARCHAR,
    params_json VARCHAR,
    sharpe_bar DOUBLE,
    n_bars BIGINT,
    created VARCHAR,
    PRIMARY KEY (symbol, strategy, params_hash)
)
"""
_COLS = ("run_id", "kind", "status", "symbol", "method", "seed", "created_at",
         "runtime_ms", "request_hash", "label")


def db_path() -> Path:
    env = os.environ.get("OMEGA_RUNS_DB")
    return Path(env) if env else _DEFAULT_DB


def new_run_id() -> str:
    return uuid.uuid4().hex


def request_hash(request: dict[str, Any]) -> str:
    canon = json.dumps(request, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(canon.encode("utf-8")).hexdigest()


_CON: Optional[duckdb.DuckDBPyConnection] = None
_CON_PATH: Optional[str] = None


def results_dir() -> Path:
    """Result JSON files live next to the DB: <db dir>/runs/{run_id}.json."""
    return db_path().parent / "runs"


def _connect() -> duckdb.DuckDBPyConnection:
    """Long-lived connection (caller holds _LOCK); reopened if OMEGA_RUNS_DB changes."""
    global _CON, _CON_PATH
    path = db_path()
    key = str(path)
    if _CON is None or _CON_PATH != key:
        if _CON is not None:
            try:
                _CON.close()
            except Exception:  # noqa: BLE001
                pass
        path.parent.mkdir(parents=True, exist_ok=True)
        _CON = duckdb.connect(key)
        _CON.execute(_SCHEMA)
        has_old = _CON.execute(
            "SELECT count(*) FROM information_schema.columns "
            "WHERE table_name='trials' AND column_name='n'").fetchone()[0]
        if has_old:  # pre-rev-6 counter table (dev data only): replace by the distinct-config log
            _CON.execute("DROP TABLE trials")
        _CON.execute(_TRIALS_SCHEMA)
        _CON_PATH = key
    return _CON


def _exec(sql: str, params: list[Any] | None = None, fetch: bool = False):
    with _LOCK:
        cur = _connect().execute(sql, params or [])
        return cur.fetchall() if fetch else None


def _write_result(run_id: str, result_json: str) -> None:
    d = results_dir()
    d.mkdir(parents=True, exist_ok=True)
    tmp = d / f"{run_id}.json.tmp"
    tmp.write_text(result_json, encoding="utf-8")
    os.replace(tmp, d / f"{run_id}.json")


def create(run_id: str, kind: str, symbol: str, method: str, seed: int,
           request: dict[str, Any], status: str = "queued", label: str = "") -> None:
    _exec(
        "INSERT INTO runs VALUES (?,?,?,?,?,?,?,?,?,?,?,NULL)",
        [run_id, kind, status, symbol, method, int(seed),
         datetime.now(timezone.utc).isoformat(), None, request_hash(request), label,
         json.dumps(request, default=str)],
    )


def set_status(run_id: str, status: str) -> None:
    _exec("UPDATE runs SET status=? WHERE run_id=?", [status, run_id])


def complete(run_id: str, result_json: str, runtime_ms: Optional[float]) -> None:
    _write_result(run_id, result_json)
    _exec("UPDATE runs SET status='done', runtime_ms=? WHERE run_id=?", [runtime_ms, run_id])


def fail(run_id: str, message: str) -> None:
    _exec("UPDATE runs SET status='error', result_json=? WHERE run_id=?",
          [json.dumps({"error": message}), run_id])


def cancelled(run_id: str) -> None:
    _exec("UPDATE runs SET status='cancelled', result_json=? WHERE run_id=?",
          [json.dumps({"error": "cancelled"}), run_id])


def sweep_interrupted() -> int:
    """Mark runs left queued/running (e.g. by a server restart) as error. Returns the count."""
    rows = _exec("SELECT run_id FROM runs WHERE status IN ('queued','running')", fetch=True)
    if rows:
        _exec("UPDATE runs SET status='error', result_json=? WHERE status IN ('queued','running')",
              [json.dumps({"error": "interrupted (server restart)"})])
    return len(rows)


def upsert_trials(symbol: str, strategy: str,
                  rows: list[tuple[str, str, Optional[float], int]]) -> int:
    """Log DISTINCT configurations tried for symbol+strategy. rows: (params_hash, params_json,
    sharpe_bar, n_bars); re-logging a hash keeps the latest sharpe. Returns the distinct count
    (the deflated-Sharpe trial count: selection bias grows with every distinct config tried)."""
    now = datetime.now(timezone.utc).isoformat()
    with _LOCK:
        con = _connect()
        if rows:
            con.executemany(
                "INSERT INTO trials VALUES (?,?,?,?,?,?,?) ON CONFLICT (symbol, strategy, params_hash) "
                "DO UPDATE SET sharpe_bar=excluded.sharpe_bar, n_bars=excluded.n_bars, created=excluded.created",
                [[symbol, strategy, h, pj, sh, int(nb), now] for h, pj, sh, nb in rows])
        return trials_logged(symbol, strategy)


def trials_logged(symbol: str, strategy: str) -> int:
    rows = _exec("SELECT count(*) FROM trials WHERE symbol=? AND strategy=?", [symbol, strategy], fetch=True)
    return int(rows[0][0]) if rows else 0


def trial_sharpes(symbol: str, strategy: str) -> list[float]:
    """Logged per-bar Sharpes (non-null) of the distinct configs for symbol+strategy."""
    rows = _exec("SELECT sharpe_bar FROM trials WHERE symbol=? AND strategy=? AND sharpe_bar IS NOT NULL",
                 [symbol, strategy], fetch=True)
    return [float(r[0]) for r in rows]


def list_runs(kind: Optional[str] = None, limit: int = 50) -> list[dict[str, Any]]:
    sql = f"SELECT {', '.join(_COLS)} FROM runs"
    params: list[Any] = []
    if kind:
        sql += " WHERE kind=?"
        params.append(kind)
    sql += " ORDER BY created_at DESC LIMIT ?"
    params.append(int(limit))
    rows = _exec(sql, params, fetch=True)
    return [dict(zip(_COLS, r)) for r in rows]


def get_row(run_id: str) -> Optional[dict[str, Any]]:
    rows = _exec(f"SELECT {', '.join(_COLS)}, request_json, result_json FROM runs WHERE run_id=?",
                 [run_id], fetch=True)
    if not rows:
        return None
    out = dict(zip(_COLS + ("request_json", "result_json"), rows[0]))
    if out["status"] == "done":
        f = results_dir() / f"{run_id}.json"
        out["result_json"] = f.read_text(encoding="utf-8") if f.exists() else None
    return out
