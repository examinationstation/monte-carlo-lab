"""Regression tests for the API/data audit fixes (A1-1..A1-10, A3-02, A3-12, E6)."""
from __future__ import annotations

from datetime import date

import pytest
from fastapi.testclient import TestClient

from api.main import app
from api.schemas import BacktestRequest, DataSpec, SimRequest


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("OMEGA_RUNS_DB", str(tmp_path / "runs.duckdb"))
    return TestClient(app)


def sim_body(**kw):
    b = {"data": {"symbol": "SPY", "source": "sample"}, "n_paths": 500, "horizon_days": 30}
    b.update(kw)
    return b


def test_a1_1_leap_day_default_start():
    s, e = DataSpec(symbol="SPY", end=date(2024, 2, 29)).resolved()
    assert (s, e) == (date(2014, 2, 28), date(2024, 2, 29))


def test_a1_1_data_route_leap_day(client):
    r = client.get("/data", params={"symbol": "SPY", "end": "2024-02-29", "source": "sample"})
    assert r.status_code == 200


def test_a1_2_nonfinite_body_is_422(client):
    raw = '{"data": {"symbol": "SPY", "source": "sample"}, "target": NaN}'
    r = client.post("/simulate", content=raw, headers={"content-type": "application/json"})
    assert r.status_code == 422
    r = client.post("/simulate/estimate", content=raw.replace("NaN", "-Infinity").replace("target", "stop"),
                    headers={"content-type": "application/json"})
    assert r.status_code == 422
    r = client.post("/simulate", content=raw.replace("NaN", "1e999"),
                    headers={"content-type": "application/json"})
    assert r.status_code == 422


def test_a1_3_backtest_grid_capped_after_dedupe():
    base = {"data": {"symbol": "SPY"}, "mode": "walk_forward"}
    big = {"fast": list(range(2, 202)), "slow": list(range(2, 202))}
    with pytest.raises(ValueError, match="max 2000"):
        BacktestRequest(**base, mode_params={"param_grid": big})
    # duplicates are removed first: 3 distinct x 2 distinct, however many repeats
    ok = BacktestRequest(**base, mode_params={"param_grid": {"fast": [5, 5, 10, 20] * 500, "slow": [50, 60] * 900}})
    assert ok.mode_params["param_grid"] == {"fast": [5, 10, 20], "slow": [50, 60]}


def test_a1_3_estimate_route_422(client):
    body = {"data": {"symbol": "SPY", "source": "sample"}, "mode": "walk_forward",
            "mode_params": {"param_grid": {"fast": list(range(2, 202)), "slow": list(range(2, 202))}}}
    assert client.post("/backtest/estimate", json=body).status_code == 422


def test_a1_4_sample_companion_marks_sample(monkeypatch):
    import data
    from api.services import simulate as svc
    real = data.load_prices

    def fake_load_many(symbols, start, end, source="auto", **kw):
        out = []
        for i, s in enumerate(symbols):
            p = real(s, start, end, "sample")
            p.is_sample = i > 0          # primary real, companion sample
            p.source = "yfinance" if i == 0 else "sample"
            out.append(p)
        return out

    monkeypatch.setattr(data, "load_many", fake_load_many)
    req = SimRequest(data={"symbol": "SPY", "source": "auto"}, engine="copula", copula_symbols=["QQQ"])
    pdata = svc._load_multi(req, date(2022, 1, 3), date(2023, 12, 29))[0]
    assert pdata.is_sample is True
    assert "QQQ:sample" in pdata.source and "SPY:yfinance" in pdata.source
    assert svc.data_info(pdata).is_sample is True


def test_a1_5_class_share_dot_maps_to_dash():
    from data import sources
    assert sources.yf_symbol("BRK.B") == "BRK-B"
    assert sources.yf_symbol("BTC/USD") == "BTC-USD"
    # exchange suffixes keep their dot (Yahoo lists London, Tokyo and Toronto that way)
    assert sources.yf_symbol("VOD.L") == "VOD.L"
    assert sources.yf_symbol("7203.T") == "7203.T"
    assert sources.yf_symbol("SHOP.TO") == "SHOP.TO"
    assert sources.yf_symbol("BF.B") == "BF-B"


def test_a1_6_empty_range_message_not_just_unknown_symbol(monkeypatch):
    import data
    from data import loader, sources
    monkeypatch.setattr(sources, "fetch_yfinance", lambda *a: __import__("pandas").DataFrame())
    monkeypatch.setattr(sources, "fetch_twelvedata", lambda *a: __import__("pandas").DataFrame())
    monkeypatch.setattr(loader, "_sleep", lambda s: None)
    with pytest.raises(data.NoData, match="no trading data in .* or the provider returned nothing"):
        loader.load_prices("SPY", date(2026, 11, 21), date(2026, 11, 22))


def test_a1_7_plain_data_error_is_422(client):
    r = client.get("/data", params={"symbol": "SPY", "start": "2026-11-20", "end": "2026-11-21",
                                    "source": "sample"})
    assert r.status_code in (404, 422)
    from api.services.simulate import _http_from_data_error
    import data
    assert _http_from_data_error(data.DataError("fewer than 2 rows")).status_code == 422
    assert _http_from_data_error(data.NoData("no data")).status_code == 404


def test_a1_8_done_run_without_result_is_410(client):
    from api import store
    rid = client.post("/simulate", json=sim_body()).json()["run_id"]
    row = store.get_row(rid)
    assert row["status"] == "done"
    (store.results_dir() / f"{rid}.json").unlink()
    assert client.get(f"/runs/{rid}").status_code == 410


def test_a1_9_bad_host_rejected_health_keeps_python(client):
    assert client.get("/health", headers={"Host": "evil.com:8000"}).status_code == 400
    ok = client.get("/health", headers={"Host": "localhost:5173"})
    assert ok.status_code == 200 and ok.json()["python"]
    assert client.get("/health", headers={"Host": "127.0.0.1:8000"}).status_code == 200


def test_a1_10_cancel_sync_run_is_honest(client):
    rid = client.post("/simulate", json=sim_body()).json()["run_id"]
    from api import store
    # force a "running" row with no live job, as a synchronous run looks mid-flight
    store.get_row(rid)
    import api.routes.runs as runs
    orig = store.get_row
    try:
        runs.store.get_row = lambda r: {**orig(r), "status": "running"}
        r = client.post(f"/runs/{rid}/cancel")
    finally:
        runs.store.get_row = orig
    assert r.status_code == 409 and "synchronous" in r.json()["detail"]


def test_a3_02_plugin_strategy_accepted_unknown_rejected(monkeypatch):
    from backtest.strategies import registry
    monkeypatch.setattr(registry, "names", lambda: ["sma_cross", "my_plugin"])
    req = BacktestRequest(data={"symbol": "SPY"}, strategy="my_plugin", mode="split")
    assert req.strategy == "my_plugin"
    with pytest.raises(ValueError, match="unknown strategy"):
        BacktestRequest(data={"symbol": "SPY"}, strategy="nope", mode="split")


def test_a3_02_openapi_keeps_builtin_enum(client):
    sch = client.get("/openapi.json").json()["components"]["schemas"]["BacktestRequest"]["properties"]["strategy"]
    flat = str(sch)
    assert "buy_hold" in flat and "enum" in flat


def test_a3_12_forecast_plan_counts_origins_with_horizon():
    import inspect
    from api.services import forecast
    assert "horizon=req.horizon_days" in inspect.getsource(forecast)


def test_e6_qmc_cap_uses_power_of_two():
    # 65_537 x 762 = 49.9M passes unrounded but runs 131_072 x 762 = 99.9M cells
    with pytest.raises(ValueError, match="qmc rounds"):
        SimRequest(data={"symbol": "SPY"}, n_paths=65_537, horizon_days=762, qmc=True)
    SimRequest(data={"symbol": "SPY"}, n_paths=65_537, horizon_days=762, qmc=False)
    SimRequest(data={"symbol": "SPY"}, n_paths=65_536, horizon_days=762, qmc=True)
