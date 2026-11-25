"""Hardening: /simulate cancel + estimate + sync guard, unknown-symbol 404 (offline)."""
from __future__ import annotations

import time

import numpy as np
import pandas as pd
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from api import jobs, store
from api.routes import runs as runs_routes
from api.routes import simulate as sim_routes
from api.services import simulate as sim_svc
from backtest import Cancelled
from core.types import PriceData
from data import cache, loader, sources
from data.errors import DataError, RetryableSourceError, SourceUnavailable


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("OMEGA_RUNS_DB", str(tmp_path / "runs.duckdb"))
    monkeypatch.setattr(cache, "CACHE_ROOT", tmp_path / "prices")
    monkeypatch.setattr(loader, "_sleep", lambda s: None)
    app = FastAPI()
    app.include_router(sim_routes.router)
    app.include_router(runs_routes.router)
    return TestClient(app)


def body(engine="gbm", **kw):
    b = {"data": {"symbol": "SPY", "source": "sample"}, "engine": engine,
         "n_paths": 1000, "horizon_days": 30}
    b.update(kw)
    return b


def wait_final(run_id, timeout=60.0):
    t0 = time.perf_counter()
    while time.perf_counter() - t0 < timeout:
        snap = jobs.snapshot(run_id)
        if snap and snap["status"] in ("done", "error", "cancelled"):
            return snap
        time.sleep(0.02)
    raise AssertionError("job did not finish")


def raiser(exc):
    def f(s, a, b):
        raise exc
    return f


# ------------------------------------------------------------------ estimate
def test_estimate_shape_and_scaling(client):
    a = client.post("/simulate/estimate", json=body(n_paths=1000, horizon_days=30))
    assert a.status_code == 200, a.text
    j = a.json()
    assert set(j) >= {"est_seconds", "cells", "engine"}
    assert j["cells"] == 30_000 and j["engine"] == "gbm" and j["est_seconds"] > 0
    big = client.post("/simulate/estimate", json=body(n_paths=100_000, horizon_days=500)).json()
    assert big["cells"] == 50_000_000 and big["est_seconds"] > j["est_seconds"]


def test_estimate_unknown_engine_params_is_422(client):
    r = client.post("/simulate/estimate", json=body(engine_params={"bogus": 1}))
    assert r.status_code == 422 and "bogus" in r.text


def test_sync_guard_422_but_background_allowed(client, monkeypatch):
    monkeypatch.setattr(sim_routes, "estimate_simulation",
                        lambda req: {"est_seconds": 99.0, "cells": 1, "engine": "gbm"})
    r = client.post("/simulate", json=body())
    assert r.status_code == 422 and "background=true" in r.text
    r2 = client.post("/simulate", params={"background": "true"}, json=body())
    assert r2.status_code == 200 and r2.json()["status"] == "queued"
    wait_final(r2.json()["run_id"])


def test_fast_sync_run_still_works(client):
    r = client.post("/simulate", json=body())
    assert r.status_code == 200 and r.json()["engine"] == "gbm"


# ------------------------------------------------------------------ cancel
def test_cancel_background_run_heston_100k_x_500(client):
    r = client.post("/simulate", params={"background": "true"},
                    json=body("heston", n_paths=100_000, horizon_days=500))
    assert r.status_code == 200, r.text
    rid = r.json()["run_id"]
    for _ in range(500):  # wait until it is actually simulating
        snap = jobs.snapshot(rid)
        if snap and snap["stage"] == "simulating":
            break
        time.sleep(0.02)
    t0 = time.perf_counter()
    c = client.post(f"/runs/{rid}/cancel")
    assert c.json()["cancelled"] is True
    snap = wait_final(rid)
    dt = time.perf_counter() - t0
    print(f"\nheston 100k x 500 cancel -> {snap['status']} in {dt:.3f}s")
    assert snap["status"] == "cancelled"
    assert dt < 2.0
    assert store.get_row(rid)["status"] == "cancelled"


def test_cancel_aware_progress_raises_when_flagged():
    rid = "pre-cancelled"
    jobs._STATE[rid] = {"run_id": rid, "seq": 0, "status": "running", "pct": 0.0, "stage": "x",
                        "message": None, "finished_at": None, "cancel_requested": True}
    seen = []
    cb = sim_svc._cancel_aware(lambda p, s: seen.append(p), rid)
    with pytest.raises(Cancelled):
        cb(1.0, "x")
    assert seen == []
    jobs._STATE.pop(rid)
    assert sim_svc._cancel_aware(None, None) is None


# ------------------------------------------------------------------ unknown symbol
def test_unknown_symbol_auto_is_404(client, monkeypatch):
    monkeypatch.setattr(sources, "fetch_yfinance", lambda s, a, b: pd.DataFrame())
    monkeypatch.setattr(sources, "fetch_twelvedata",
                        raiser(DataError("twelvedata error 400: symbol not found")))
    r = client.post("/simulate", json=body(data={"symbol": "ZZZZQ", "source": "auto"}))
    assert r.status_code == 404
    d = r.json()["detail"]
    assert "unknown symbol ZZZZQ" in d and "yfinance" in d


def test_unknown_symbol_with_missing_td_key_is_404(client, monkeypatch):
    monkeypatch.setattr(sources, "fetch_yfinance", lambda s, a, b: pd.DataFrame())
    monkeypatch.setattr(sources, "fetch_twelvedata",
                        raiser(SourceUnavailable("TWELVEDATA_API_KEY is not set")))
    r = client.post("/simulate", json=body(data={"symbol": "ZZZZQ", "source": "auto"}))
    assert r.status_code == 404


def test_not_found_plus_outage_is_sample_not_404(client, monkeypatch):
    monkeypatch.setattr(sources, "fetch_yfinance", lambda s, a, b: pd.DataFrame())
    monkeypatch.setattr(sources, "fetch_twelvedata", raiser(RetryableSourceError("down")))
    r = client.post("/simulate", json=body(data={"symbol": "SPY", "source": "auto"}))
    assert r.status_code == 200 and r.json()["data"]["is_sample"] is True


def test_outage_falls_back_to_labelled_sample(client, monkeypatch):
    for name in ("fetch_yfinance", "fetch_twelvedata", "fetch_ccxt"):
        monkeypatch.setattr(sources, name, raiser(RetryableSourceError("down")))
    r = client.post("/simulate", json=body(data={"symbol": "SPY", "source": "auto"}))
    assert r.status_code == 200, r.text
    assert r.json()["data"]["is_sample"] is True and r.json()["data"]["source"] == "sample"
    assert any("sample" in w.lower() for w in r.json()["warnings"])


def test_explicit_sample_unchanged(client):
    r = client.post("/simulate", json=body(data={"symbol": "ZZZZQ", "source": "sample"}))
    assert r.status_code == 200 and r.json()["data"]["is_sample"] is True


# ------------------------------------------------------------------ awkward data: never a 500
def _frame(n, **over):
    idx = pd.bdate_range("2023-01-02", periods=n, tz="UTC")
    c = 100 + np.cumsum(np.random.default_rng(1).normal(0, 1, n))
    f = pd.DataFrame({"open": c, "high": c + 1, "low": c - 1, "close": c, "adj_close": c,
                      "volume": np.full(n, 1000.0)}, index=idx)
    for k, v in over.items():
        f[k] = v
    return f


def yf_body(engine="gbm"):
    return body(engine, data={"symbol": "SPY", "source": "yfinance",
                              "start": "2023-01-02", "end": "2024-02-01"})


def test_empty_range_start_after_end_is_422(client):
    r = client.post("/simulate", json=body(data={"symbol": "SPY", "source": "sample",
                                                 "start": "2024-02-01", "end": "2024-01-01"}))
    assert r.status_code == 422, r.text


def test_single_day_range_is_clear_error(client):
    r = client.post("/simulate", json=body(data={"symbol": "SPY", "source": "sample",
                                                 "start": "2024-01-02", "end": "2024-01-02"}))
    assert r.status_code in (404, 422) and r.json()["detail"], r.text


@pytest.mark.parametrize("n", [1, 2, 3])
def test_tiny_histories_never_500(client, monkeypatch, n):
    monkeypatch.setattr(sources, "fetch_yfinance", lambda s, a, b: _frame(n))
    r = client.post("/simulate", json=yf_body())
    assert r.status_code in (200, 404, 422), r.text  # gbm accepts 2 returns (its own min_obs)
    if n == 1:
        assert r.status_code in (404, 422) and r.json()["detail"]


def test_nan_prices_dropped_with_warning(client, monkeypatch):
    f = _frame(300)
    f.iloc[10:20, f.columns.get_loc("adj_close")] = np.nan
    monkeypatch.setattr(sources, "fetch_yfinance", lambda s, a, b: f)
    r = client.post("/simulate", json=yf_body())
    assert r.status_code == 200, r.text
    assert any("NaN" in w for w in r.json()["warnings"])


def test_all_nan_prices_is_clear_error(client, monkeypatch):
    monkeypatch.setattr(sources, "fetch_yfinance", lambda s, a, b: _frame(50, adj_close=np.nan))
    r = client.post("/simulate", json=yf_body())
    assert r.status_code in (404, 422) and r.json()["detail"]


def test_zero_volume_is_fine(client, monkeypatch):
    monkeypatch.setattr(sources, "fetch_yfinance", lambda s, a, b: _frame(300, volume=0.0))
    r = client.post("/simulate", json=yf_body())
    assert r.status_code == 200, r.text


def test_constant_prices_never_500(client, monkeypatch):
    f = _frame(300, adj_close=100.0, close=100.0, open=100.0, high=100.0, low=100.0)
    monkeypatch.setattr(sources, "fetch_yfinance", lambda s, a, b: f)
    for eng in ("gbm", "garch"):
        r = client.post("/simulate", json=yf_body(eng))
        assert r.status_code in (200, 422), (eng, r.text)
