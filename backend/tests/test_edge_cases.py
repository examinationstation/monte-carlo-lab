"""Section 9.3 edge-case suite: /simulate, /forecast, /backtest, /optimise.

Contract under test: every awkward input gives 2xx with sensible output or a 4xx with a clear
`detail`. Never a 5xx and never an unhandled exception. Offline by default (the yfinance /
twelvedata / ccxt fetchers are monkeypatched); live cases are marked @pytest.mark.network.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from api.routes import backtest as bt_routes
from api.routes import forecast as fc_routes
from api.routes import health as health_routes
from api.routes import runs as runs_routes
from api.routes import simulate as sim_routes
from data import cache, loader, sources
from data.errors import DataError, SourceUnavailable

START, END = "2022-01-03", "2024-03-01"


# ------------------------------------------------------------------ helpers
@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("OMEGA_RUNS_DB", str(tmp_path / "runs.duckdb"))
    monkeypatch.setattr(cache, "CACHE_ROOT", tmp_path / "prices")
    monkeypatch.setattr(loader, "_sleep", lambda s: None)
    app = FastAPI()
    for r in (sim_routes, fc_routes, bt_routes, runs_routes, health_routes):
        app.include_router(r.router)
    # TestClient(raise_server_exceptions=False): an unhandled exception becomes a visible 500
    return TestClient(app, raise_server_exceptions=False)


def make_frame(n, *, freq="B", start="2022-01-03", seed=1, vol=0.01, **over):
    idx = pd.date_range(start, periods=n, freq=freq, tz="UTC")
    rng = np.random.default_rng(seed)
    c = 100.0 * np.exp(np.cumsum(rng.normal(0.0003, vol, n)))
    f = pd.DataFrame({"open": c, "high": c * 1.005, "low": c * 0.995, "close": c, "adj_close": c,
                      "volume": np.full(n, 1e6)}, index=idx)
    for k, v in over.items():
        f[k] = v
    return f


def serve(monkeypatch, frame):
    """Every real source returns `frame` (raw yfinance-like) regardless of symbol/range."""
    fn = (lambda s, a, b: frame.copy()) if not callable(frame) else frame
    for name in ("fetch_yfinance", "fetch_twelvedata", "fetch_ccxt"):
        monkeypatch.setattr(sources, name, fn)


def serve_nothing(monkeypatch):
    for name in ("fetch_yfinance", "fetch_twelvedata", "fetch_ccxt"):
        monkeypatch.setattr(sources, name, lambda s, a, b: pd.DataFrame())


def serve_unknown(monkeypatch):
    """yfinance: empty; twelvedata: explicit 'not found'; ccxt: unsupported."""
    monkeypatch.setattr(sources, "fetch_yfinance", lambda s, a, b: pd.DataFrame())

    def td(s, a, b):
        raise DataError("twelvedata error 400: symbol not found")

    def cc(s, a, b):
        raise SourceUnavailable("ccxt: unsupported")

    monkeypatch.setattr(sources, "fetch_twelvedata", td)
    monkeypatch.setattr(sources, "fetch_ccxt", cc)


def data_spec(symbol="SPY", source="yfinance", start=START, end=END):
    d = {"symbol": symbol, "source": source}
    if start is not None:
        d["start"] = start
    if end is not None:
        d["end"] = end
    return d


# One minimal, fast request per endpoint. `over` patches fields of the body.
def req_simulate(data, **o):
    b = {"data": data, "engine": "gbm", "n_paths": 1000, "horizon_days": 20}
    b.update(o)
    return "/simulate", b


def req_forecast(data, **o):
    b = {"data": data, "models": ["random_walk", "drift"], "horizon_days": 5, "holdout_days": 60,
         "step": 20, "n_samples": 100}
    b.update(o)
    return "/forecast", b


def req_backtest(data, **o):
    b = {"data": data, "strategy": "buy_hold", "mode": "event", "benchmark": None}
    b.update(o)
    return "/backtest", b


def req_optimise(data, **o):
    b = {"data": data, "strategy": "sma_cross", "space": {"fast": [5, 10], "slow": [20, 30]},
         "method": "grid", "oos_fraction": 0.3}
    b.update(o)
    return "/optimise", b


BUILDERS = {"simulate": req_simulate, "forecast": req_forecast,
            "backtest": req_backtest, "optimise": req_optimise}
ENDPOINTS = list(BUILDERS)


def post(client, ep, data, **o):
    path, body = BUILDERS[ep](data, **o)
    return client.post(path, json=body)


def assert_clean(r, *, ok=(200,), allowed_4xx=(404, 422)):
    """2xx, or a 4xx with a non-empty readable string/list detail. Never 5xx, never a non-JSON body."""
    assert r.status_code < 500, f"{r.status_code}: {r.text[:300]}"
    j = r.json()
    if r.status_code < 300:
        assert r.status_code in ok, r.text[:300]
        return j
    assert r.status_code in allowed_4xx, f"{r.status_code}: {r.text[:300]}"
    d = j["detail"]
    assert d and (isinstance(d, (str, list))), r.text[:300]
    return j


def detail_text(r) -> str:
    d = r.json()["detail"]
    return d if isinstance(d, str) else " ".join(str(e.get("msg", e)) for e in d)


# ------------------------------------------------------------------ date ranges
@pytest.mark.parametrize("ep", ENDPOINTS)
def test_end_before_start_is_422(client, ep):
    r = post(client, ep, data_spec(start="2024-02-01", end="2024-01-01"))
    assert r.status_code == 422, r.text
    assert "start must be before end" in detail_text(r)


@pytest.mark.parametrize("ep", ENDPOINTS)
def test_single_day_range_is_clear_4xx(client, ep):
    r = post(client, ep, data_spec(start="2024-01-02", end="2024-01-02"))
    assert r.status_code in (404, 422), r.text
    assert detail_text(r)


@pytest.mark.parametrize("ep", ENDPOINTS)
def test_future_end_is_422(client, ep):
    r = post(client, ep, data_spec(start="2024-01-02", end="2999-01-01"))
    assert r.status_code == 422 and "future" in detail_text(r)


@pytest.mark.parametrize("ep", ENDPOINTS)
def test_start_before_supported_is_422(client, ep):
    r = post(client, ep, data_spec(start="1800-01-01", end="2024-01-01"))
    assert r.status_code == 422 and "not supported" in detail_text(r)


@pytest.mark.parametrize("ep", ENDPOINTS)
def test_empty_range_source_returns_no_rows_is_404(client, monkeypatch, ep):
    serve_nothing(monkeypatch)
    r = post(client, ep, data_spec(source="yfinance"))
    assert r.status_code == 404, r.text
    assert "no data" in detail_text(r).lower()


@pytest.mark.parametrize("ep", ENDPOINTS)
def test_range_with_no_rows_inside_it_is_404(client, monkeypatch, ep):
    """Source returns rows, but all outside the requested window -> clipped to nothing."""
    serve(monkeypatch, make_frame(50, start="2015-01-05"))
    r = post(client, ep, data_spec(start="2023-01-02", end="2023-06-01"))
    assert r.status_code == 404, r.text


@pytest.mark.parametrize("ep", ENDPOINTS)
def test_one_row_of_history_is_clear_4xx(client, monkeypatch, ep):
    serve(monkeypatch, make_frame(1))
    r = post(client, ep, data_spec())
    assert r.status_code in (404, 422), r.text
    assert detail_text(r)


# ------------------------------------------------------------------ unknown / delisted symbols
@pytest.mark.parametrize("ep", ENDPOINTS)
def test_unknown_symbol_auto_is_404(client, monkeypatch, ep):
    serve_unknown(monkeypatch)
    r = post(client, ep, data_spec("ZZZZQ", source="auto"))
    assert r.status_code == 404, r.text
    assert "unknown symbol ZZZZQ" in detail_text(r)


@pytest.mark.parametrize("ep", ENDPOINTS)
def test_delisted_ticker_is_404_not_sample(client, monkeypatch, ep):
    """A delisted name has history up to its delisting only: the requested window is after it."""
    serve(monkeypatch, make_frame(120, start="2015-01-05"))
    r = post(client, ep, data_spec("ENRN", source="auto", start="2023-01-02", end="2024-01-02"))
    assert r.status_code == 404, r.text
    assert "unknown symbol ENRN" in detail_text(r)


def test_data_endpoint_unknown_symbol_404(client, monkeypatch):
    serve_unknown(monkeypatch)
    r = client.get("/data", params={"symbol": "ZZZZQ", "source": "auto"})
    assert r.status_code == 404 and "unknown symbol" in r.json()["detail"]


@pytest.mark.parametrize("sym", ["", " ", "SP Y", "spy;drop", "A" * 40, "BTC/", "/USD"])
@pytest.mark.parametrize("ep", ENDPOINTS)
def test_malformed_symbols_are_422(client, ep, sym):
    r = post(client, ep, {"symbol": sym, "source": "sample"})
    assert r.status_code == 422, (sym, r.text[:200])
    assert r.json()["detail"]


def test_explicit_sample_source_never_404_for_unknown(client):
    r = post(client, "simulate", data_spec("ZZZZQ", source="sample", start=None, end=None))
    assert r.status_code == 200 and r.json()["data"]["is_sample"] is True


# ------------------------------------------------------------------ splits
def split_frame(n=400, at=200, ratio=4):
    """A `ratio`:1 split. `close` is raw (drops), adj_close is split-adjusted (smooth)."""
    f = make_frame(n)
    adj = f["adj_close"].to_numpy().copy()
    raw = adj.copy()
    raw[:at] = raw[:at] / ratio * 1.0  # pre-split raw price was `ratio` x higher
    raw[:at] = adj[:at] * ratio
    f["close"] = raw
    f["open"] = raw * 0.999
    f["high"] = raw * 1.004
    f["low"] = raw * 0.996
    return f


def test_split_adjusted_data_has_no_big_jump():
    from data import clean
    f, warns = clean.finalize(split_frame(), "AAPL", pd.Timestamp(START).date(), pd.Timestamp(END).date())
    assert (f["adj_close"].pct_change().abs().dropna() <= 0.5).all()
    assert not any("beyond" in w for w in warns)
    # OHL are rescaled with the adjustment factor, so no bar spans the split
    assert (f["high"] >= f["low"]).all() and (f["high"] / f["adj_close"]).between(0.9, 1.1).all()


@pytest.mark.parametrize("ep", ENDPOINTS)
def test_split_adjusted_series_runs_and_has_no_split_warning(client, monkeypatch, ep):
    serve(monkeypatch, split_frame())
    r = post(client, ep, data_spec("AAPL"))
    j = assert_clean(r)
    assert not any("unadjusted splits" in w for w in j.get("warnings", [])), j.get("warnings")


@pytest.mark.parametrize("ep", ["simulate", "forecast", "backtest", "optimise"])
def test_unadjusted_split_is_flagged_and_never_500(client, monkeypatch, ep):
    f = make_frame(400)
    c = f["adj_close"].to_numpy().copy()
    c[200:] = c[200:] / 4.0  # a 4:1 split that the source did NOT adjust (-75% in one day)
    f["adj_close"] = c
    f["close"] = c
    f["open"] = c
    f["high"] = c * 1.003
    f["low"] = c * 0.997
    serve(monkeypatch, f)
    r = post(client, ep, data_spec("AAPL"))
    j = assert_clean(r, allowed_4xx=(404, 422))
    if r.status_code == 200:
        ws = j.get("warnings", [])
        assert any("unadjusted splits" in w for w in ws), ws


# ------------------------------------------------------------------ crypto weekends
def test_crypto_keeps_weekend_rows_equity_has_none(client, monkeypatch):
    serve(monkeypatch, lambda s, a, b: make_frame(400, freq="D") if "/" in s else make_frame(400, freq="B"))
    c = client.get("/data", params={"symbol": "BTC/USD", "source": "yfinance",
                                    "start": START, "end": END}).json()
    e = client.get("/data", params={"symbol": "SPY", "source": "yfinance",
                                    "start": START, "end": END}).json()
    cd = pd.to_datetime(c["dates"])
    ed = pd.to_datetime(e["dates"])
    assert (cd.day_of_week >= 5).sum() > 50, "BTC/USD must keep Saturday and Sunday rows"
    assert (ed.day_of_week >= 5).sum() == 0, "SPY must not have weekend rows"
    assert c["info"]["asset_class"] == "crypto" and e["info"]["asset_class"] == "equity"


def test_sample_crypto_has_weekends_sample_equity_does_not(client):
    out = {}
    for sym in ("BTC/USD", "SPY"):
        r = client.get("/data", params={"symbol": sym, "source": "sample",
                                        "start": "2023-01-02", "end": "2023-06-30"})
        assert r.status_code == 200, r.text
        out[sym] = pd.to_datetime(r.json()["dates"]).day_of_week
    assert (out["BTC/USD"] >= 5).any()
    assert (out["SPY"] >= 5).sum() == 0


@pytest.mark.parametrize("ep", ENDPOINTS)
def test_crypto_with_weekend_rows_runs(client, monkeypatch, ep):
    serve(monkeypatch, make_frame(500, freq="D", vol=0.03))
    r = post(client, ep, data_spec("BTC/USD", start="2022-01-03", end="2023-05-15"))
    assert_clean(r)


def test_future_dates_follow_the_asset_calendar(client, monkeypatch):
    """Crypto forecasts step over weekends (365/yr); equity forecasts skip them."""
    serve(monkeypatch, lambda s, a, b: make_frame(400, freq="D") if "/" in s else make_frame(400, freq="B"))
    fd = {}
    for sym in ("BTC/USD", "SPY"):
        r = post(client, "simulate", data_spec(sym), horizon_days=30)
        assert r.status_code == 200, r.text
        fd[sym] = pd.to_datetime(r.json()["future_dates"]).day_of_week
    assert (fd["BTC/USD"] >= 5).any()
    assert (fd["SPY"] >= 5).sum() == 0


# ------------------------------------------------------------------ awkward values
def nan_frame(n=400, col="adj_close", rows=slice(10, 20)):
    f = make_frame(n)
    f.iloc[rows, f.columns.get_loc(col)] = np.nan
    return f


@pytest.mark.parametrize("ep", ENDPOINTS)
def test_nan_prices_dropped_with_warning(client, monkeypatch, ep):
    serve(monkeypatch, nan_frame())
    j = assert_clean(post(client, ep, data_spec()))
    assert any("NaN" in w for w in j["warnings"]), j["warnings"]


@pytest.mark.parametrize("ep", ENDPOINTS)
def test_nan_in_ohl_columns_dropped_with_warning(client, monkeypatch, ep):
    serve(monkeypatch, nan_frame(col="high", rows=slice(30, 35)))
    j = assert_clean(post(client, ep, data_spec()))
    assert any("NaN" in w for w in j["warnings"]), j["warnings"]


@pytest.mark.parametrize("ep", ENDPOINTS)
def test_inf_prices_never_500(client, monkeypatch, ep):
    f = make_frame(400)
    f.iloc[50, f.columns.get_loc("adj_close")] = np.inf
    serve(monkeypatch, f)
    assert_clean(post(client, ep, data_spec()))


@pytest.mark.parametrize("ep", ENDPOINTS)
def test_all_nan_prices_is_clear_4xx(client, monkeypatch, ep):
    serve(monkeypatch, make_frame(100, adj_close=np.nan))
    r = post(client, ep, data_spec())
    assert r.status_code in (404, 422) and detail_text(r)


@pytest.mark.parametrize("ep", ENDPOINTS)
def test_non_positive_price_is_clear_4xx(client, monkeypatch, ep):
    f = make_frame(400)
    f.iloc[100, f.columns.get_loc("adj_close")] = -5.0
    f.iloc[100, f.columns.get_loc("close")] = -5.0
    serve(monkeypatch, f)
    r = post(client, ep, data_spec())
    assert r.status_code in (404, 422) and detail_text(r)


@pytest.mark.parametrize("ep", ENDPOINTS)
def test_zero_volume_is_fine(client, monkeypatch, ep):
    serve(monkeypatch, make_frame(400, volume=0.0))
    assert_clean(post(client, ep, data_spec()))


@pytest.mark.parametrize("ep", ENDPOINTS)
def test_missing_volume_column_is_fine(client, monkeypatch, ep):
    serve(monkeypatch, make_frame(400).drop(columns=["volume"]))
    assert_clean(post(client, ep, data_spec()))


@pytest.mark.parametrize("ep", ENDPOINTS)
def test_duplicate_timestamps_warn(client, monkeypatch, ep):
    f = make_frame(400)
    serve(monkeypatch, pd.concat([f, f.iloc[10:15]]))
    j = assert_clean(post(client, ep, data_spec()))
    assert any("duplicate" in w for w in j["warnings"]), j["warnings"]


@pytest.mark.parametrize("ep", ENDPOINTS)
def test_unsorted_index_is_fine(client, monkeypatch, ep):
    serve(monkeypatch, make_frame(400).iloc[::-1])
    assert_clean(post(client, ep, data_spec()))


@pytest.mark.parametrize("ep", ENDPOINTS)
def test_constant_prices_never_500(client, monkeypatch, ep):
    f = make_frame(400, adj_close=100.0, close=100.0, open=100.0, high=100.0, low=100.0)
    serve(monkeypatch, f)
    assert_clean(post(client, ep, data_spec()))


@pytest.mark.parametrize("ep", ENDPOINTS)
def test_short_history_never_500(client, monkeypatch, ep):
    for n in (2, 3, 5, 25):
        serve(monkeypatch, make_frame(n))
        r = post(client, ep, data_spec(start="2022-01-03", end="2022-03-31"))
        assert_clean(r), (ep, n)


# ------------------------------------------------------------------ extreme sizes: minimal values
def test_simulate_one_path_one_day(client, monkeypatch):
    serve(monkeypatch, make_frame(400))
    r = post(client, "simulate", data_spec(), n_paths=1, horizon_days=1)
    j = assert_clean(r)
    assert j["n_paths"] == 1 and j["horizon_days"] == 1
    assert all(len(v) == 2 for v in j["quantiles"].values()), "S0 column + 1 step"


@pytest.mark.parametrize("engine", ["gbm", "merton", "garch", "bootstrap", "fhs"])
def test_simulate_one_path_each_engine_never_500(client, monkeypatch, engine):
    serve(monkeypatch, make_frame(400))
    r = post(client, "simulate", data_spec(), engine=engine, n_paths=1, horizon_days=1)
    assert_clean(r, allowed_4xx=(404, 422, 501))


def test_simulate_one_path_with_antithetic_and_qmc(client, monkeypatch):
    serve(monkeypatch, make_frame(400))
    r = post(client, "simulate", data_spec(), n_paths=1, horizon_days=5, antithetic=True)
    assert_clean(r)
    r = post(client, "simulate", data_spec(), n_paths=1, horizon_days=5, qmc=True)
    assert_clean(r)


def test_simulate_display_paths_exceeds_n_paths(client, monkeypatch):
    serve(monkeypatch, make_frame(400))
    r = post(client, "simulate", data_spec(), n_paths=5, horizon_days=5, display_paths=300)
    j = assert_clean(r)
    assert len(j["display_paths"]) <= 5


def test_forecast_horizon_one(client, monkeypatch):
    serve(monkeypatch, make_frame(400))
    j = assert_clean(post(client, "forecast", data_spec(), horizon_days=1, holdout_days=20,
                          step=1, max_origins=5))
    assert j["request"]["horizon_days"] == 1


def test_forecast_holdout_larger_than_history_is_clear_4xx(client, monkeypatch):
    serve(monkeypatch, make_frame(60))
    r = post(client, "forecast", data_spec(start="2022-01-03", end="2022-04-01"), holdout_days=2000,
             step=100)
    assert r.status_code in (404, 422) and detail_text(r)


def test_backtest_window_longer_than_history_is_clear_4xx(client, monkeypatch):
    serve(monkeypatch, make_frame(60))
    r = post(client, "backtest", data_spec(start="2022-01-03", end="2022-04-01"),
             strategy="sma_cross", strategy_params={"fast": 50, "slow": 200}, mode="walk_forward")
    assert_clean(r)


def test_optimise_single_cell_grid(client, monkeypatch):
    serve(monkeypatch, make_frame(400))
    r = post(client, "optimise", data_spec(), space={"fast": [5], "slow": [20]})
    assert_clean(r)


def test_optimise_degenerate_oos_fraction_zero(client, monkeypatch):
    serve(monkeypatch, make_frame(400))
    r = post(client, "optimise", data_spec(), oos_fraction=0)
    assert_clean(r)


# ------------------------------------------------------------------ huge requests -> 422 with a readable message
HUGE = [
    ("simulate", dict(n_paths=1_000_000), "n_paths"),
    ("simulate", dict(horizon_days=100_000), "horizon_days"),
    ("simulate", dict(n_paths=0), "n_paths"),
    ("simulate", dict(horizon_days=0), "horizon_days"),
    ("simulate", dict(n_paths=-5), "n_paths"),
    ("simulate", dict(n_paths=10_000_000_000_000), "n_paths"),
    ("simulate", dict(n_paths=1.5), "n_paths"),
    ("simulate", dict(display_paths=100_000), "display_paths"),
    ("forecast", dict(horizon_days=100_000), "horizon_days"),
    ("forecast", dict(holdout_days=10_000_000), "holdout_days"),
    ("forecast", dict(n_samples=10_000_000), "n_samples"),
    ("forecast", dict(max_origins=100_000), "max_origins"),
    ("forecast", dict(engines=["gbm"] * 30), "engines"),
    ("backtest", dict(n_trials=10_000_000), "n_trials"),
    ("optimise", dict(n_iter=1_000_000, method="random", space={"fast": [2, 50]}), "n_iter"),
    ("optimise", dict(space={"fast": list(range(1, 101)), "slow": list(range(1, 101))}), "5000"),
    ("optimise", dict(space={"a": [1], "b": [1], "c": [1], "d": [1], "e": [1], "f": [1], "g": [1]}), "space"),
]


@pytest.mark.parametrize("ep,over,needle", HUGE, ids=[f"{e}-{list(o)[0]}-{n}" for e, o, n in HUGE])
def test_huge_or_invalid_size_is_422_with_readable_detail(client, ep, over, needle):
    r = post(client, ep, data_spec(), **over)
    assert r.status_code == 422, r.text[:300]
    t = detail_text(r)
    assert needle in t or needle in r.text, t
    assert len(t) < 2000, "detail should be readable, not a dump"


def test_simulation_estimated_over_sync_limit_says_background(client, monkeypatch):
    monkeypatch.setattr(sim_routes, "estimate_simulation",
                        lambda req: {"est_seconds": 99.0, "cells": 1, "engine": "gbm"})
    serve(monkeypatch, make_frame(400))
    r = post(client, "simulate", data_spec())
    assert r.status_code == 422, r.text[:300]
    assert "background=true" in detail_text(r)


def test_over_cell_cap_is_422_with_readable_message(client):
    r = post(client, "simulate", data_spec(), n_paths=100_000, horizon_days=2520)
    assert r.status_code == 422 and "exceeds 50,000,000" in detail_text(r)


def test_huge_forecast_over_sync_limit_says_background(client, monkeypatch):
    serve(monkeypatch, make_frame(400))
    r = post(client, "forecast", data_spec(), models=["random_walk", "drift", "arima", "lightgbm"],
             engines=["heston", "garch", "merton"], horizon_days=252, holdout_days=2000, step=1,
             max_origins=500, n_samples=5000)
    assert r.status_code == 422, r.text[:300]
    assert "background=true" in detail_text(r)


def test_huge_optimise_estimate_over_sync_limit_says_background(client, monkeypatch):
    serve(monkeypatch, make_frame(400))
    r = post(client, "optimise", data_spec(), method="grid", strategy="sma_cross",
             space={"fast": list(range(2, 72)), "slow": list(range(80, 150))})
    assert r.status_code in (200, 422), r.text[:300]
    if r.status_code == 422:
        assert "background=true" in detail_text(r) or "5000" in detail_text(r)


def test_body_not_json_and_wrong_types_are_422(client):
    assert client.post("/simulate", content=b"{not json",
                       headers={"content-type": "application/json"}).status_code == 422
    assert client.post("/simulate", json={}).status_code == 422
    assert client.post("/simulate", json={"data": "SPY"}).status_code == 422
    assert client.post("/simulate", json={"data": {"symbol": "SPY"}, "engine": "nope"}).status_code == 422
    r = client.post("/simulate", json={"data": {"symbol": "SPY"}, "bogus_field": 1})
    assert r.status_code == 422, "extra fields should be rejected with a clear message"


def test_unknown_extra_params_are_422_not_500(client, monkeypatch):
    serve(monkeypatch, make_frame(400))
    r = post(client, "simulate", data_spec(), engine_params={"nope": 1})
    assert r.status_code == 422 and "nope" in r.text
    r = post(client, "backtest", data_spec(), strategy_params={"nope": 1})
    assert r.status_code == 422 and "nope" in r.text
    r = post(client, "optimise", data_spec(), space={"nope": [1, 2]})
    assert r.status_code == 422


def test_estimate_endpoints_accept_edge_inputs(client):
    for path, body in (req_simulate(data_spec(), n_paths=1, horizon_days=1),
                       req_forecast(data_spec()), req_backtest(data_spec()),
                       req_optimise(data_spec())):
        r = client.post(path + "/estimate", json=body)
        assert r.status_code == 200, (path, r.text[:200])
        assert r.json()["est_seconds"] >= 0


# ------------------------------------------------------------------ run store: nothing leaks on 4xx
@pytest.mark.parametrize("ep", ENDPOINTS)
def test_failed_runs_do_not_leave_running_rows(client, monkeypatch, ep):
    serve_unknown(monkeypatch)
    post(client, ep, data_spec("ZZZZQ", source="auto"))
    rows = client.get("/runs").json()
    assert all(r["status"] != "running" for r in rows), rows


def test_get_unknown_run_is_404_and_bad_id_422(client):
    assert client.get("/runs/doesnotexist").status_code in (404, 422)
    assert client.get("/runs/../../etc/passwd").status_code in (404, 422)
    assert client.get("/runs/a%20b/origins").status_code == 422
    assert client.get("/runs/a%20b/trials").status_code == 422


# ------------------------------------------------------------------ outage fallback is labelled
@pytest.mark.parametrize("ep", ENDPOINTS)
def test_outage_in_auto_mode_is_labelled_sample(client, monkeypatch, ep):
    from data.errors import RetryableSourceError

    def down(s, a, b):
        raise RetryableSourceError("down")

    for name in ("fetch_yfinance", "fetch_twelvedata", "fetch_ccxt"):
        monkeypatch.setattr(sources, name, down)
    path, body = BUILDERS[ep](data_spec("SPY", source="auto", start=None, end=None))
    r = client.post(path, json=body)
    j = assert_clean(r)
    assert j["data"]["is_sample"] is True and j["data"]["source"] == "sample"
    assert any("sample" in w.lower() for w in j["warnings"])


@pytest.mark.parametrize("ep", ENDPOINTS)
def test_outage_with_explicit_real_source_is_503(client, monkeypatch, ep):
    from data.errors import RetryableSourceError

    def down(s, a, b):
        raise RetryableSourceError("down")

    monkeypatch.setattr(sources, "fetch_yfinance", down)
    r = post(client, ep, data_spec(source="yfinance"))
    assert r.status_code in (502, 503), r.text[:300]
    assert detail_text(r)


# ------------------------------------------------------------------ live (needs internet)
@pytest.mark.network
def test_live_delisted_or_bogus_symbol_404(tmp_path, monkeypatch):
    monkeypatch.setenv("OMEGA_RUNS_DB", str(tmp_path / "runs.duckdb"))
    monkeypatch.setattr(cache, "CACHE_ROOT", tmp_path / "prices")
    app = FastAPI()
    app.include_router(sim_routes.router)
    c = TestClient(app, raise_server_exceptions=False)
    r = c.post("/simulate", json={"data": {"symbol": "ZZZZQXQ", "source": "auto"}, "n_paths": 1000,
                                  "horizon_days": 10})
    assert r.status_code in (404, 200), r.text[:300]
    if r.status_code == 200:  # every live source was down: must be labelled
        assert r.json()["data"]["is_sample"] is True


@pytest.mark.network
def test_live_crypto_has_weekend_equity_does_not(tmp_path, monkeypatch):
    monkeypatch.setattr(cache, "CACHE_ROOT", tmp_path / "prices")
    from datetime import date
    try:
        btc = loader.load_prices("BTC/USD", date(2024, 1, 1), date(2024, 3, 1), "yfinance")
        spy = loader.load_prices("SPY", date(2024, 1, 1), date(2024, 3, 1), "yfinance")
    except Exception as e:  # noqa: BLE001 - provider outage is not a failure of this suite
        pytest.skip(f"live data unavailable: {e}")
    assert (btc.frame.index.day_of_week >= 5).any()
    assert (spy.frame.index.day_of_week >= 5).sum() == 0
