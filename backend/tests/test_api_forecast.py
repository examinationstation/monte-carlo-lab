"""API tests for POST /forecast, GET /models, GET /runs/{id}/origins (offline via source='sample';
one @network test). The router is mounted on a fresh app (main.py is not edited by this task)."""
from __future__ import annotations

import gzip
import json

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from api import store
from api.routes import forecast as forecast_routes
from api.routes import runs as runs_routes
from api.schemas import Forecast, JobAccepted


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("OMEGA_RUNS_DB", str(tmp_path / "runs.duckdb"))
    app = FastAPI()
    app.include_router(forecast_routes.router)
    app.include_router(runs_routes.router)
    return TestClient(app)


def body(models=("random_walk", "drift"), symbol="SPY", **kw):
    b = {"data": {"symbol": symbol, "source": "sample"}, "models": list(models),
         "holdout_days": 120, "step": 20, "horizon_days": 5, "n_samples": 200}
    b.update(kw)
    return b


def run(client, **kw):
    r = client.post("/forecast", json=body(**kw))
    assert r.status_code == 200, r.text
    return Forecast.model_validate(r.json())


def by_model(res):
    return {s.model: s for s in res.scores}


def test_response_validates_and_shape(client):
    res = run(client, models=["random_walk", "drift", "hist_mean"])
    assert {s.model for s in res.series} == {"random_walk", "drift", "hist_mean"}
    h = res.request.horizon_days
    for s in res.series:
        assert len(s.dates) == len(s.point) == len(s.lo90) == h
        assert all(l <= p <= u for l, p, u in zip(s.lo90, s.point, s.hi90))
        assert all(a <= b for a, b in zip(s.lo90, s.lo50))
        assert s.train_end == res.data.last and s.dates[0] > s.train_end
    assert res.actual_dates[-1] == res.data.last and len(res.actual) == len(res.actual_dates)
    assert len(res.actual) >= 500
    assert res.data.is_sample is True
    assert res.holdout_start < res.data.last
    assert res.runtime_ms > 0


def test_random_walk_always_present_with_warning(client):
    res = run(client, models=["drift"])
    assert "random_walk" in by_model(res)
    assert any("random_walk added" in w for w in res.warnings)
    res2 = run(client, models=["random_walk", "drift"])
    assert not any("random_walk added" in w for w in res2.warnings)


def test_scores_sorted_valid_and_dm(client):
    res = run(client, models=["random_walk", "drift", "hist_mean", "garch_vol"])
    crps = [s.crps for s in res.scores]
    assert all(c is not None for c in crps)
    assert crps == sorted(crps)
    for s in res.scores:
        assert s.n_origins > 0
        assert 0.0 <= s.coverage90 <= 1.0 and 0.0 <= s.coverage50 <= 1.0
        assert len(s.crps_by_horizon) == 5
    m = by_model(res)
    assert m["random_walk"].dm_pvalue is None and m["random_walk"].dm_stat is None
    assert m["random_walk"].beats_random_walk is None
    assert m["drift"].beats_random_walk is not None


def test_unknown_model_422_no_run_row(client):
    r = client.post("/forecast", json=body(models=["random_walk", "banana"]))
    assert r.status_code == 422  # pydantic Literal rejects it before the route
    assert client.get("/runs").json() == []


def test_unknown_model_in_registry_422_no_run_row(client, monkeypatch):
    from models import registry

    # NB: do not patch registry.get_model: lazily imported modules (ensemble) would bind the patch
    monkeypatch.setattr(registry, "names", lambda: ["random_walk"])
    r = client.post("/forecast", json=body())
    assert r.status_code == 422 and "unknown model" in r.json()["detail"]
    assert client.get("/runs").json() == []


def test_lstm_501_torch_message(client, monkeypatch):
    from models import registry

    real = registry.get_model

    def no_torch(name, **options):          # force the unavailable path, with or without torch
        if name == "lstm":
            raise NotImplementedError("model lstm not implemented yet")
        return real(name, **options)

    monkeypatch.setattr(registry, "get_model", no_torch)
    r = client.post("/forecast", json=body(models=["random_walk", "lstm"]))
    assert r.status_code == 501
    assert "model lstm unavailable (deep models need torch; see DECISIONS #12)" in r.json()["detail"]
    assert client.get("/runs").json() == []


def test_lstm_forecast_scores_when_torch_available(client):
    pytest.importorskip("torch")
    res = run(client, models=["random_walk", "lstm"])
    m = by_model(res)
    assert "lstm" in m and m["lstm"].n_origins > 0 and m["lstm"].crps is not None
    assert m["lstm"].dm_pvalue is not None
    assert {s.model for s in res.series} == {"random_walk", "lstm"}
    ms = {x["name"]: x for x in client.get("/models").json()}
    assert ms["lstm"]["available"] is True and ms["gru"]["available"] is True and ms["tft_lite"]["available"] is True


def test_too_short_data_422(client):
    b = body()
    b["data"].update(start="2024-09-02", end="2024-12-31")
    r = client.post("/forecast", json=b)
    assert r.status_code == 422, r.text
    assert "need >=" in r.json()["detail"]
    rows = client.get("/runs").json()
    assert len(rows) == 1 and rows[0]["status"] == "error"


def test_conformal_marks_applied_and_changes_scores(client):
    # step 2 over a 120-row holdout gives ~58 origins, so the min_calib = 20 gate opens mid-way
    kw = dict(models=["random_walk", "drift"], step=2, max_origins=60)
    on = run(client, conformal=True, **kw)
    off = run(client, conformal=False, **kw)
    assert all(s.conformal_applied for s in on.scores)
    for s in on.scores:
        assert 0 < s.conformal_n_applied <= s.conformal_n_records
        assert s.conformal_applied == (s.conformal_n_applied > 0)
        assert any(w.startswith(f"conformal applied to {s.conformal_n_applied} of {s.conformal_n_records} origins")
                   for w in s.warnings)
        assert not any("not applied" in w for w in s.warnings)
    assert all(s.conformal_n_records == 0 and s.conformal_n_applied == 0 for s in off.scores)
    assert not any(s.conformal_applied for s in off.scores)
    mon, moff = by_model(on), by_model(off)
    assert mon["drift"].n_origins == moff["drift"].n_origins > 30
    assert mon["drift"].crps != moff["drift"].crps
    assert mon["drift"].coverage90 != moff["drift"].coverage90 or mon["drift"].winkler90 != moff["drift"].winkler90


def test_conformal_not_reached_with_few_origins(client):
    res = run(client, conformal=True)  # ~6 origins < min_calib
    assert not any(s.conformal_applied for s in res.scores)
    for s in res.scores:
        assert s.conformal_n_applied == 0 and s.conformal_n_records == s.n_origins
        assert any(w.startswith(f"conformal applied to 0 of {s.n_origins} origins") for w in s.warnings)
        assert not any("not applied" in w for w in s.warnings)


def test_background_ws_progress_reaches_done(client):
    r = client.post("/forecast", params={"background": "true"}, json=body())
    assert r.status_code == 200, r.text
    acc = JobAccepted.model_validate(r.json())
    pcts, last = [], None
    with client.websocket_connect(f"/progress/{acc.run_id}") as ws:
        for _ in range(500):
            last = ws.receive_json()
            pcts.append(last["pct"])
            if last["status"] in ("done", "error"):
                break
    assert last["status"] == "done", last
    assert pcts == sorted(pcts) and last["pct"] == 100.0
    got = client.get(f"/runs/{acc.run_id}")
    assert got.status_code == 200
    assert Forecast.model_validate(got.json()).run_id == acc.run_id
    assert client.get("/runs", params={"kind": "forecast"}).json()[0]["status"] == "done"


def test_origins_file_and_endpoint(client):
    res = run(client, models=["random_walk", "drift"])
    path = store.results_dir() / f"{res.run_id}.forecast_origins.json.gz"
    assert path.exists()
    with gzip.open(path, "rt", encoding="utf-8") as f:
        payload = json.load(f)
    assert set(payload["models"]) == {"random_walk", "drift"}
    r = client.get(f"/runs/{res.run_id}/origins", params={"model": "drift"})
    assert r.status_code == 200
    recs = r.json()["models"]["drift"]["records"]
    assert len(recs) >= by_model(res)["drift"].n_origins
    rec = recs[0]
    assert len(rec["actual"]) == len(rec["point"]) == 5
    assert set(rec["quantiles"]) == {"0.05", "0.25", "0.5", "0.75", "0.95"}
    assert len(rec["samples"]) <= 50 and len(rec["samples"][0]) == 5
    raw = r.json()["models"]["drift"]["raw_records"]
    assert raw is not None and all(x["samples"] == [] and x["quantiles"] for x in raw)
    assert client.get(f"/runs/{res.run_id}/origins").status_code == 200
    assert client.get(f"/runs/{res.run_id}/origins", params={"model": "ets"}).status_code == 404
    assert client.get("/runs/nope/origins").status_code == 404


def test_failing_model_warns_and_others_score(client, monkeypatch):
    from models import volmodels

    def boom(self, frame, ppy):
        raise ValueError("synthetic fit failure")

    monkeypatch.setattr(volmodels.GarchVol, "fit", boom)
    res = run(client, models=["random_walk", "garch_vol", "hist_mean"])
    names = {s.model for s in res.scores}
    assert names == {"random_walk", "hist_mean"}
    assert {s.model for s in res.series} == names
    assert any("garch_vol" in w and "synthetic fit failure" in w for w in res.warnings)


def test_failing_baseline_422(client, monkeypatch):
    from models import baselines

    def boom(self, frame, ppy):
        raise ValueError("synthetic baseline failure")

    monkeypatch.setattr(baselines.RandomWalk, "fit", boom)
    r = client.post("/forecast", json=body())
    assert r.status_code == 422 and "baseline" in r.json()["detail"]


def test_deterministic(client):
    a = run(client, models=["random_walk", "drift", "garch_vol"])
    b = run(client, models=["random_walk", "drift", "garch_vol"])
    sa = [(s.model, s.crps, s.coverage90, s.rmse, s.dm_pvalue) for s in a.scores]
    sb = [(s.model, s.crps, s.coverage90, s.rmse, s.dm_pvalue) for s in b.scores]
    assert sa == sb
    assert [s.point for s in a.series] == [s.point for s in b.series]
    assert a.run_id != b.run_id


def test_dm_step_passed_and_reproduced_exactly(client, monkeypatch):
    import math

    from api.services import forecast as svc
    from metrics.forecast import diebold_mariano

    seen = []
    real = svc.score_records

    def spy(*a, **kw):
        seen.append(kw.get("step"))
        return real(*a, **kw)

    monkeypatch.setattr(svc, "score_records", spy)
    res = run(client, models=["random_walk", "drift"], step=5, horizon_days=5, conformal=False,
              max_origins=60, holdout_days=200)
    assert seen and all(s == 5 for s in seen)
    dm = by_model(res)["drift"]
    assert dm.dm_pvalue is not None
    loss = client.get(f"/runs/{res.run_id}/origins", params={"model": "drift"}).json()["models"]["drift"]["per_origin_losses"]
    base = client.get(f"/runs/{res.run_id}/origins", params={"model": "random_walk"}).json()["models"]["random_walk"]["per_origin_losses"]
    assert loss["origin"] == base["origin"] and len(loss["crps"]) == dm.n_origins
    assert len(loss["pit"]) == dm.n_origins and loss["pit"] == dm.pit_values
    h = max(math.ceil(5 / 5), 1)  # horizon 5, step 5: non-overlapping -> lag 0
    stat, p = diebold_mariano(loss["crps"], base["crps"], h=h)
    assert p == dm.dm_pvalue and stat == dm.dm_stat


def test_pagination_and_model_required(client):
    res = run(client, models=["random_walk", "drift", "hist_mean", "ets"], step=2, max_origins=60)
    r = client.get(f"/runs/{res.run_id}/origins")
    assert r.status_code == 422 and "model" in r.json()["detail"]
    full = client.get(f"/runs/{res.run_id}/origins", params={"model": "drift"}).json()["models"]["drift"]
    total = full["n_origins_total"]
    assert total > 30 and len(full["records"]) == total
    page = client.get(f"/runs/{res.run_id}/origins",
                      params={"model": "drift", "offset": 10, "limit": 7}).json()
    pm = page["models"]["drift"]
    assert page["offset"] == 10 and page["limit"] == 7 and pm["n_origins_total"] == total
    assert [x["origin"] for x in pm["records"]] == [x["origin"] for x in full["records"][10:17]]
    assert len(pm["per_origin_losses"]["crps"]) == total
    assert client.get(f"/runs/{res.run_id}/origins", params={"model": "drift", "limit": 0}).status_code == 422


def test_estimate_endpoint_does_no_work(client, monkeypatch):
    r = client.post("/forecast/estimate", json=body(models=["random_walk", "arima"]))
    assert r.status_code == 200
    e = r.json()
    assert e["origins"] == (120 - 5) // 20 + 1 == 6
    assert e["fits"] == (6 + 1) * 2
    assert abs(e["est_seconds"] - (6 * 0.01 + 0.01 + 6 * 1.0 + 1.0)) < 1e-6
    assert client.get("/runs").json() == []
    from models import registry

    real = registry.get_model

    def no_torch(name, **options):          # force the unavailable path, with or without torch
        if name == "lstm":
            raise NotImplementedError("model lstm not implemented yet")
        return real(name, **options)

    monkeypatch.setattr(registry, "get_model", no_torch)
    assert client.post("/forecast/estimate", json=body(models=["random_walk", "lstm"])).status_code == 501


def test_sync_guard_over_30s_background_allowed(client):
    b = body(models=["random_walk", "ensemble"], holdout_days=250, step=5, max_origins=60)
    er = client.post("/forecast/estimate", json=b)
    if er.status_code == 501:
        pytest.skip("ensemble model not importable right now")
    assert er.status_code == 200, er.text
    e = er.json()
    assert e["est_seconds"] > 30
    r = client.post("/forecast", json=b)
    # ensemble may not be implemented yet (501); when it is, the guard must fire
    assert r.status_code in (422, 501), r.text
    if r.status_code == 422:
        assert "use background=true" in r.json()["detail"] and "estimated" in r.json()["detail"]
        assert client.get("/runs").json() == []


def test_sync_guard_fires_with_monkeypatched_costs(client, monkeypatch):
    from api.services import forecast as svc

    monkeypatch.setitem(svc.COST_PER_ORIGIN, "drift", 5.0)
    r = client.post("/forecast", json=body(models=["random_walk", "drift"]))
    assert r.status_code == 422 and "use background=true" in r.json()["detail"]
    assert client.get("/runs").json() == []
    ok = client.post("/forecast", params={"background": "true"}, json=body(models=["random_walk", "drift"]))
    assert ok.status_code == 200 and "run_id" in ok.json()


def test_models_endpoint_lists_all_15(client):
    r = client.get("/models")
    assert r.status_code == 200
    ms = r.json()
    assert len(ms) == 15
    assert {m["name"] for m in ms} >= {"random_walk", "lstm", "ensemble", "hybrid_mc"}
    assert all({"name", "available", "uses_features", "min_obs", "description"} <= set(m) for m in ms)


def test_crypto_calendar_days(client):
    from datetime import timedelta

    res = run(client, symbol="BTC/USD", models=["random_walk"])
    d = res.series[0].dates
    assert res.data.periods_per_year == 365
    assert all(d[i + 1] - d[i] == timedelta(days=1) for i in range(len(d) - 1))


@pytest.mark.network
def test_spy_real_data_scores_table(client):
    b = {"data": {"symbol": "SPY", "source": "auto"},
         "models": ["random_walk", "drift", "arima", "garch_vol"],
         "holdout_days": 250, "step": 20, "horizon_days": 20, "n_samples": 500}
    r = client.post("/forecast", json=b)
    assert r.status_code == 200, r.text
    res = Forecast.model_validate(r.json())
    print(f"\nSPY source={res.data.source} sample={res.data.is_sample} bars={res.data.n_bars} "
          f"last={res.data.last} runtime={res.runtime_ms / 1000:.1f}s")
    print(f"{'model':<12}{'n':>3}{'crps':>10}{'rmse':>9}{'cov90':>7}{'cov50':>7}{'dm_p':>8}{'beatRW':>8}{'conf':>6}")
    for s in res.scores:
        f = lambda v, w, d=4: f"{v:>{w}.{d}f}" if v is not None else f"{'-':>{w}}"
        print(f"{s.model:<12}{s.n_origins:>3}{f(s.crps, 10, 5)}{f(s.rmse, 9)}{f(s.coverage90, 7, 2)}"
              f"{f(s.coverage50, 7, 2)}{f(s.dm_pvalue, 8, 3)}{str(s.beats_random_walk):>8}{str(s.conformal_applied):>6}")
    assert {s.model for s in res.scores} == {"random_walk", "drift", "arima", "garch_vol"}
    crps = [s.crps for s in res.scores]
    assert crps == sorted(crps)
    assert all(s.n_origins > 5 and 0.0 <= s.coverage90 <= 1.0 for s in res.scores)


# ------------------------------------------------------------------ MC engines scored as 'mc:<engine>'
def test_engines_scored_as_mc_names(client):
    res = run(client, models=["random_walk", "drift"], engines=["gbm", "bootstrap_block"],
              step=2, max_origins=60, holdout_days=250)
    m = by_model(res)
    assert {"random_walk", "drift", "mc:gbm", "mc:bootstrap_block"} <= set(m)
    assert {s.model for s in res.series} == set(m)
    for n in ("mc:gbm", "mc:bootstrap_block"):
        s = m[n]
        assert s.n_origins > 20 and s.crps is not None and 0.0 <= s.coverage90 <= 1.0
        assert s.dm_pvalue is not None and s.beats_random_walk is not None   # DM vs random_walk
        assert s.conformal_applied and s.conformal_n_applied > 0              # conformal (>= 20 origins)
    ser = next(x for x in res.series if x.model == "mc:gbm")
    assert len(ser.point) == 5 and all(l <= p <= u for l, p, u in zip(ser.lo90, ser.point, ser.hi90))
    r = client.get(f"/runs/{res.run_id}/origins", params={"model": "mc:gbm"})
    assert r.status_code == 200 and len(r.json()["models"]["mc:gbm"]["records"]) == m["mc:gbm"].n_origins


def test_engine_record_equals_manual_fit(client):
    """The mc:gbm record at an origin equals a manual EngineModel fit on frame[:origin+1]."""
    import numpy as np
    import pandas as pd

    from api.services.simulate import load_or_http
    from core.types import periods_per_year
    from models.engine_model import EngineModel
    from models.evaluate import origin_seed

    res = run(client, models=["random_walk"], engines=["gbm"], conformal=False, holdout_days=100, step=20)
    recs = client.get(f"/runs/{res.run_id}/origins", params={"model": "mc:gbm"}).json()["models"]["mc:gbm"]["records"]
    start, end = res.request.data.resolved()
    pd_ = load_or_http("SPY", start, end, "sample")
    frame, ppy = pd_.frame, periods_per_year(pd_.asset_class)
    rec = recs[-1]
    i = frame.index.get_loc(pd.Timestamp(rec["origin"]))
    man = EngineModel("gbm").fit(frame.iloc[: i + 1], ppy).predict(5, 200, origin_seed(42, i))
    assert np.allclose(rec["quantiles"]["0.5"], man.quantiles[0.5])
    assert np.allclose(rec["point"], man.point)


def test_engines_deterministic(client):
    a = run(client, models=["random_walk"], engines=["gbm"])
    b = run(client, models=["random_walk"], engines=["gbm"])
    assert [(s.model, s.crps, s.coverage90) for s in a.scores] == [(s.model, s.crps, s.coverage90) for s in b.scores]


def test_engine_copula_rejected_422_no_run_row(client):
    r = client.post("/forecast", json=body(engines=["copula"]))
    assert r.status_code == 422
    assert client.get("/runs").json() == []


def test_engine_unknown_422(client):
    assert client.post("/forecast", json=body(engines=["banana"])).status_code == 422


def test_engine_unavailable_501(client, monkeypatch):
    def boom(name, **o):
        raise NotImplementedError(f"engine {name} not implemented yet")

    monkeypatch.setattr("models.engine_model.get_engine", boom)
    r = client.post("/forecast", json=body(engines=["gbm"]))
    assert r.status_code == 501 and "engine gbm unavailable" in r.json()["detail"]
    assert client.get("/runs").json() == []


def test_failing_engine_warns_and_others_score(client, monkeypatch):
    from models import engine_model

    def boom(self, frame, ppy):
        raise ValueError("synthetic engine failure")

    monkeypatch.setattr(engine_model.EngineModel, "fit", boom)
    res = run(client, models=["random_walk", "drift"], engines=["gbm"])
    assert {s.model for s in res.scores} == {"random_walk", "drift"}
    assert any("mc:gbm" in w and "synthetic engine failure" in w for w in res.warnings)


def test_estimate_includes_engines(client, monkeypatch):
    from api.services import forecast as svc

    base = client.post("/forecast/estimate", json=body(models=["random_walk"])).json()
    monkeypatch.setattr(svc, "_engine_cost", lambda e, h, n: 2.0)
    e = client.post("/forecast/estimate", json=body(models=["random_walk"], engines=["gbm", "garch"])).json()
    assert e["fits"] == (e["origins"] + 1) * 3 and base["fits"] == (base["origins"] + 1)
    assert abs(e["est_seconds"] - (base["est_seconds"] + 2 * 2.0 * (e["origins"] + 1))) < 1e-6
    assert client.get("/runs").json() == []


def test_engine_cost_is_measured_and_cached():
    from api.services import forecast as svc

    svc._engine_cost.cache_clear()
    c = svc._engine_cost("gbm", 5, 200)
    assert 0.0 < c < 5.0
    assert svc._engine_cost("gbm", 5, 200) == c


def test_cancel_background_forecast(client, monkeypatch):
    import time

    from models import baselines

    real = baselines.Drift.fit

    def slow(self, frame, ppy):
        time.sleep(0.2)
        return real(self, frame, ppy)

    monkeypatch.setattr(baselines.Drift, "fit", slow)
    r = client.post("/forecast", params={"background": "true"},
                    json=body(models=["random_walk", "drift"], step=1, max_origins=60, holdout_days=120))
    rid = r.json()["run_id"]
    time.sleep(0.5)
    assert client.post(f"/runs/{rid}/cancel").json()["cancelled"] is True
    t0 = time.time()
    status = None
    while time.time() - t0 < 3:
        status = client.get("/runs").json()[0]["status"]
        if status != "running":
            break
        time.sleep(0.05)
    assert status == "cancelled" and time.time() - t0 < 1.5
