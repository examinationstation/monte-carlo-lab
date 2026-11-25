"""API tests for /backtest, /optimise, catalogues, trial log and cancel (offline).

run_mode / run_optimise are built by another task: the service's lazy lookups are monkeypatched
with fakes. The fake run_mode delegates to the REAL backtest.event.run_event / engine, so the
end-to-end buy_hold test exercises real engines, metrics and mapping.
"""
from __future__ import annotations

import json
import threading
import time
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from api import jobs, store
from api.routes import backtest as backtest_routes
from api.routes import runs as runs_routes
from api.schemas import (
    BacktestResult, JobAccepted, Metrics, OptimiseResult,
)
from api.services import backtest as svc
from backtest import Cancelled
from backtest.event import run_event
from core.types import Fold, ModeResult, PriceData, TrialMatrix

N = 600


def make_frame(seed: int, n: int = N) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    idx = pd.bdate_range("2020-01-02", periods=n, tz="UTC")
    close = 100.0 * np.exp(np.cumsum(rng.normal(0.0004, 0.01, n)))
    open_ = np.concatenate([[100.0], close[:-1]]) * np.exp(rng.normal(0, 0.002, n))
    high = np.maximum(open_, close) * 1.003
    low = np.minimum(open_, close) * 0.997
    return pd.DataFrame({"open": open_, "high": high, "low": low, "adj_close": close,
                         "volume": np.full(n, 1e6)}, index=idx)


FRAMES = {"SPY": make_frame(1), "AAPL": make_frame(2), "BTC/USD": make_frame(3)}


def fake_loader(symbol, start, end, source):
    if symbol == "FAIL":
        raise HTTPException(404, "no such symbol")
    f = FRAMES.get(symbol, FRAMES["AAPL"])
    return PriceData(symbol=symbol, asset_class="crypto" if "/" in symbol else "equity",
                     source="sample", frame=f, is_sample=True, warnings=["sample data"])


def fake_run_mode(mode, frame, strategy, params, mode_params, *, costs, sizing, sizing_params,
                  allow_short, ppy, asset_class, seed, benchmark=None, progress=None, cancel=None):
    out = run_event(frame, strategy, params, costs, ppy, asset_class, allow_short, sizing, sizing_params)
    rng = np.random.default_rng(seed)
    trials = None
    folds, fsh = [], []
    if mode in ("walk_forward", "cpcv"):
        M = pd.DataFrame(rng.normal(0, 0.01, (len(frame), 4)), index=frame.index)
        trials = TrialMatrix(returns=M, params=[{"fast": 5 * (i + 1)} for i in range(4)])
        tr = np.concatenate([np.arange(0, 100), np.arange(200, 300)])
        folds = [Fold(0, tr, np.arange(100, 200)), Fold(1, np.arange(0, 100), np.arange(300, 400))]
        fsh = [0.5, None]
    res = ModeResult(main=out, folds=folds, fold_sharpes=fsh, trials=trials, warnings=["fake mode warning"])
    if mode == "mc_paths":
        res.equity_bands = {"p05": np.array([1.0, np.nan, 0.9]), "p50": np.array([1.0, 1.0, 1.1])}
        res.sharpe_distribution = [0.1, float("nan"), 0.3]
        res.drawdown_quantiles = {"p50": 0.1, "p95": float("inf")}
        res.ruin_probability = 0.02
    if mode == "permutation":
        res.p_value = 0.04
    if mode == "stress":
        res.stress = [{"name": "covid_2020", "start": "2020-02-19", "end": "2020-03-23",
                       "strategy_return": -0.1, "benchmark_return": float("nan"),
                       "max_drawdown": 0.2, "n_bars": 24}]
    return res


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("OMEGA_RUNS_DB", str(tmp_path / "runs.duckdb"))
    monkeypatch.setattr(svc, "load_or_http", fake_loader)
    monkeypatch.setattr(svc, "_run_mode_fn", lambda: fake_run_mode)
    app = FastAPI()
    app.include_router(backtest_routes.router)
    app.include_router(runs_routes.router)
    return TestClient(app)


def body(symbol="AAPL", **kw):
    b = {"data": {"symbol": symbol, "source": "sample"}, "strategy": "buy_hold", "mode": "event"}
    b.update(kw)
    return b


def strict_json(text: str):
    def boom(c):
        raise AssertionError(f"non-finite constant {c} in JSON")
    return json.loads(text, parse_constant=boom)


# ------------------------------------------------------------------ validation
def test_bad_mode_params_422(client):
    r = client.post("/backtest", json=body(mode="walk_forward", mode_params={"nope": 1}))
    assert r.status_code == 422
    r = client.post("/backtest", json=body(mode="cpcv", mode_params={"n_groups": 4, "n_test_groups": 4}))
    assert r.status_code == 422
    assert client.get("/runs").json() == []


def test_unknown_strategy_and_params_422_no_run_row(client):
    assert client.post("/backtest", json=body(strategy="banana")).status_code == 422
    r = client.post("/backtest", json=body(strategy="sma_cross", strategy_params={"bogus": 1}))
    assert r.status_code == 422 and "bogus" in r.json()["detail"]
    r = client.post("/backtest", json=body(mode="walk_forward", mode_params={"param_grid": {"zzz": [1, 2]}}))
    assert r.status_code == 422 and "zzz" in r.json()["detail"]
    r = client.post("/backtest", json=body(mode="stress", mode_params={"scenarios": ["mars_2099"]}))
    assert r.status_code == 422 and "mars_2099" in r.json()["detail"]
    r = client.post("/optimise", json={"data": {"symbol": "AAPL"}, "strategy": "sma_cross",
                                       "space": {"nope": [1, 2]}})
    assert r.status_code == 422
    assert client.get("/runs").json() == []


def test_501_when_modes_missing(client, monkeypatch):
    def missing():
        raise HTTPException(501, "backtest modes not implemented yet: x")
    monkeypatch.setattr(svc, "_run_mode_fn", missing)
    r = client.post("/backtest", json=body())
    assert r.status_code == 501 and "not implemented" in r.json()["detail"]
    assert client.get("/runs").json() == []


# ------------------------------------------------------------------ mapping
def test_e2e_buy_hold_event_known_answer(client):
    """Zero costs, buy&hold: equity[-1] == open[last] / open[1] (first executed open is row 1)."""
    r = client.post("/backtest", json=body(costs={"commission_bps": 0, "slippage_bps": 0, "spread_bps": 0}))
    assert r.status_code == 200, r.text
    res = BacktestResult.model_validate(strict_json(r.text))
    f = FRAMES["AAPL"]
    want = f["open"].iloc[-1] / f["open"].iloc[1]
    assert abs(res.equity.values[-1] - want) < 1e-9
    assert res.equity.dates[0] == f.index[0].date() and len(res.equity.dates) == N
    assert res.metrics.n_trades == 1 and res.metrics.exposure is not None
    assert abs(res.metrics.net_return - (want - 1.0)) < 1e-9
    assert res.metrics.total_costs == 0.0
    # warnings: data + fake mode
    assert "sample data" in res.warnings and "fake mode warning" in res.warnings
    assert res.data.is_sample and res.candles is not None and len(res.candles.dates) == N
    assert len(res.trades) == 1 and res.trades[0].side == "buy"
    assert res.benchmark_equity is not None  # SPY loaded
    assert res.metrics.beta is not None
    assert store.results_dir().joinpath(f"{res.run_id}.json").exists()
    assert client.get(f"/runs/{res.run_id}").json()["run_id"] == res.run_id


def test_metrics_keys_complete_and_finite(client):
    res = client.post("/backtest", json=body(mode="walk_forward")).json()
    assert set(res["metrics"]) == set(Metrics.model_fields)
    for k, v in res["metrics"].items():
        assert v is None or isinstance(v, (int, float)) and np.isfinite(v), k
    for k in ("cagr", "sharpe", "max_drawdown", "probabilistic_sharpe", "deflated_sharpe",
              "skew", "kurtosis"):   # MinTRL is legitimately None when SR <= 0
        assert res["metrics"][k] is not None, k
    assert res["drawdown"]["dates"] == res["equity"]["dates"]
    assert all(v >= 0 for v in res["drawdown"]["values"])
    # NaN warm-up rows of rolling_sharpe are dropped
    assert 0 < len(res["rolling_sharpe"]["values"]) < N
    assert all(v is not None for v in res["rolling_sharpe"]["values"])
    ms = res["monthly_returns"]
    assert "2020" in ms and set(ms["2020"]) <= {f"{m:02d}" for m in range(1, 13)}


def test_trial_matrix_pbo_and_persistence(client):
    res = BacktestResult.model_validate(client.post("/backtest", json=body(mode="cpcv")).json())
    assert res.metrics.pbo is not None and 0.0 <= res.metrics.pbo <= 1.0
    assert len(res.pbo_logits) == 12870  # C(16, 8)
    p = svc.trials_path(res.run_id)
    assert p.exists()
    payload = svc.read_trials(res.run_id)
    assert len(payload["params"]) == 4 and len(payload["returns"]) == 4
    assert len(payload["returns"][0]) == N and len(payload["index"]) == N
    # DSR sees the trial Sharpes: count >= 4 trials + 1
    assert res.metrics.n_trials >= 5
    # folds mapped to dates
    assert len(res.folds) == 2
    f0 = res.folds[0]
    assert f0.test_start == FRAMES["AAPL"].index[100].date() and f0.test_end == FRAMES["AAPL"].index[199].date()
    assert [(a.isoformat(), b.isoformat()) for a, b in f0.train_ranges] == [
        (FRAMES["AAPL"].index[0].date().isoformat(), FRAMES["AAPL"].index[99].date().isoformat()),
        (FRAMES["AAPL"].index[200].date().isoformat(), FRAMES["AAPL"].index[299].date().isoformat())]
    assert f0.sharpe == 0.5 and f0.net_return is not None
    assert res.folds[1].sharpe is None


def test_non_finite_become_null(client):
    r = client.post("/backtest", json=body(mode="mc_paths"))
    assert r.status_code == 200
    j = strict_json(r.text)
    assert j["sharpe_distribution"] == [0.1, 0.3]
    assert j["drawdown_quantiles"] == {"p50": 0.1}
    assert j["equity_bands"]["p05"] == [1.0, 1.0, 0.9] and j["equity_band_x"] == [0, 1, 2]
    assert j["ruin_probability"] == 0.02
    j2 = strict_json(client.post("/backtest", json=body(mode="stress")).text)
    assert j2["stress"][0]["benchmark_return"] is None and j2["stress"][0]["name"] == "covid_2020"
    assert strict_json(client.post("/backtest", json=body(mode="permutation")).text)["p_value"] == 0.04


def test_benchmark_failure_warns_and_continues(client, monkeypatch):
    def loader(symbol, *a):
        if symbol == "SPY":
            raise HTTPException(503, "down")
        return fake_loader(symbol, *a)
    monkeypatch.setattr(svc, "load_or_http", loader)
    res = BacktestResult.model_validate(client.post("/backtest", json=body()).json())
    assert res.benchmark_equity is None and res.metrics.beta is None
    assert any("benchmark SPY unavailable" in w for w in res.warnings)


def test_benchmark_auto_is_btc_for_crypto_and_none_disables(client, monkeypatch):
    seen = []

    def loader(symbol, *a):
        seen.append(symbol)
        return fake_loader(symbol, *a)
    monkeypatch.setattr(svc, "load_or_http", loader)
    client.post("/backtest", json=body(symbol="ETH/USD"))
    assert seen == ["ETH/USD", "BTC/USD"]
    seen.clear()
    res = client.post("/backtest", json=body(benchmark=None)).json()
    assert seen == ["AAPL"] and res["benchmark_equity"] is None


def test_ppy_from_asset_class(client, monkeypatch):
    seen = {}

    def spy(*a, **kw):
        seen["ppy"] = kw["ppy"]
        return fake_run_mode(*a, **kw)
    monkeypatch.setattr(svc, "_run_mode_fn", lambda: spy)
    client.post("/backtest", json=body(symbol="BTC/USD"))
    assert seen["ppy"] == 365
    client.post("/backtest", json=body())
    assert seen["ppy"] == 252


def test_value_error_from_mode_is_422(client, monkeypatch):
    def bad(*a, **kw):
        raise ValueError("too few rows")
    monkeypatch.setattr(svc, "_run_mode_fn", lambda: bad)
    r = client.post("/backtest", json=body())
    assert r.status_code == 422 and "too few rows" in r.json()["detail"]
    assert client.get("/runs").json()[0]["status"] == "error"


def test_candles_downsample_and_trade_cap():
    f = make_frame(7, 12_000)
    c = svc._candles(f, f.index)
    assert 0 < len(c.dates) <= 5000
    assert max(c.high) >= max(c.open) - 1e-9 and min(c.low) <= min(c.close) + 1e-9
    k = 3  # ceil(12000 / 5000)
    assert c.open[1] == float(f["open"].iloc[k]) and c.close[0] == float(f["adj_close"].iloc[k - 1])
    assert c.high[0] == float(f["high"].iloc[:k].max())
    t = pd.DataFrame({"time": f.index[:5000], "side": "buy", "qty": 1.0, "price": 1.0, "cost": 0.0})
    w: list[str] = []
    assert len(svc._trade_marks(t, w)) <= 2000 and w


# ------------------------------------------------------------------ trial log
def test_trial_log_counts_distinct_configs(client):
    a = client.post("/backtest", json=body(mode="walk_forward")).json()
    assert a["n_trials_logged"] == 1 + 4                       # headline + 4 matrix columns
    b = client.post("/backtest", json=body(mode="walk_forward")).json()
    assert b["n_trials_logged"] == 5                           # same configs re-run: no growth
    e = client.post("/backtest", json=body(mode="event")).json()   # same headline config
    assert e["n_trials_logged"] == 5 and e["metrics"]["n_trials"] == 5
    other = client.post("/backtest", json=body(symbol="SPY", mode="event")).json()
    assert other["n_trials_logged"] == 1
    big = client.post("/backtest", json=body(mode="event", n_trials=500)).json()
    assert big["metrics"]["n_trials"] == 500 and big["n_trials_logged"] == 5
    # more trials can only lower the deflated Sharpe
    assert big["metrics"]["deflated_sharpe"] <= e["metrics"]["deflated_sharpe"] + 1e-12
    assert store.trials_logged("AAPL", "buy_hold") == 5
    # sizing is part of the config identity
    s = client.post("/backtest", json=body(mode="event", sizing="vol_target")).json()
    assert s["n_trials_logged"] == 6


def test_same_config_twice_counts_once_two_configs_deflate(client):
    def run(**sp):
        return client.post("/backtest", json=body(strategy="sma_cross", strategy_params=sp)).json()
    a = run(fast=10, slow=30)
    assert a["n_trials_logged"] == 1 and a["metrics"]["n_trials"] == 1
    assert run(fast=10, slow=30)["n_trials_logged"] == 1
    b = run(fast=20, slow=60)
    assert b["n_trials_logged"] == 2 and b["metrics"]["n_trials"] == 2
    # fewer than 5 logged Sharpes and no trial matrix: the variance is unknown -> DSR None + warning
    assert b["metrics"]["deflated_sharpe"] is None
    assert any("Deflated Sharpe not computed" in w for w in b["warnings"])
    for f, s in [(5, 40), (8, 50), (12, 90)]:
        res = run(fast=f, slow=s)
    sh = store.trial_sharpes("AAPL", "sma_cross")
    assert len(sh) == 5 and len(set(sh)) == 5
    m = res["metrics"]
    assert m["n_trials"] == 5 and m["deflated_sharpe"] is not None
    assert m["deflated_sharpe"] < m["probabilistic_sharpe"]
    assert any("mixes samples" in w for w in res["warnings"])   # caveat when logged Sharpes are used


def test_no_variance_source_gives_none_dsr_and_warning(client):
    r = client.post("/backtest", json=body(n_trials=20)).json()      # 1 distinct config, 20 declared
    assert r["metrics"]["n_trials"] == 20 and r["metrics"]["deflated_sharpe"] is None
    assert any("Deflated Sharpe not computed" in w for w in r["warnings"])
    one = client.post("/backtest", json=body(symbol="SPY")).json()    # n_trials = 1: nothing to deflate
    assert not any("Deflated Sharpe not computed" in w for w in one["warnings"])


def test_old_trials_table_is_migrated(tmp_path, monkeypatch):
    import duckdb
    db = tmp_path / "old.duckdb"
    con = duckdb.connect(str(db))
    con.execute("CREATE TABLE trials (symbol VARCHAR, strategy VARCHAR, n BIGINT, created VARCHAR)")
    con.execute("INSERT INTO trials VALUES ('SPY','x',5,'t')")
    con.close()
    monkeypatch.setenv("OMEGA_RUNS_DB", str(db))
    assert store.trials_logged("SPY", "x") == 0
    assert store.upsert_trials("SPY", "x", [("h", "{}", 0.1, 10), ("h", "{}", 0.2, 10)]) == 1
    assert store.trial_sharpes("SPY", "x") == [0.2]


def test_failed_run_does_not_log_trials(client, monkeypatch):
    monkeypatch.setattr(svc, "_run_mode_fn", lambda: (lambda *a, **k: (_ for _ in ()).throw(ValueError("x"))))
    client.post("/backtest", json=body())
    assert store.trials_logged("AAPL", "buy_hold") == 0


# ------------------------------------------------------------------ background / cancel / guard
def wait_done(client, run_id, timeout=20.0):
    t0 = time.time()
    while time.time() - t0 < timeout:
        snap = jobs.snapshot(run_id)
        if snap and snap["status"] in ("done", "error", "cancelled"):
            return snap
        time.sleep(0.05)
    raise AssertionError("job did not finish")


def test_background_runs_to_done(client):
    r = client.post("/backtest", params={"background": "true"}, json=body(mode="walk_forward"))
    acc = JobAccepted.model_validate(r.json())
    snap = wait_done(client, acc.run_id)
    assert snap["status"] == "done", snap
    got = client.get(f"/runs/{acc.run_id}")
    assert BacktestResult.model_validate(got.json()).run_id == acc.run_id
    assert client.get("/runs", params={"kind": "backtest"}).json()[0]["status"] == "done"


def test_cancel_stops_long_job(client, monkeypatch):
    started = threading.Event()
    iterations = []

    def slow_mode(*a, cancel=None, progress=None, **kw):
        started.set()
        for i in range(2000):
            iterations.append(i)
            if cancel():
                raise Cancelled()
            time.sleep(0.01)
        return fake_run_mode(*a, cancel=cancel, progress=progress, **kw)
    monkeypatch.setattr(svc, "_run_mode_fn", lambda: slow_mode)
    r = client.post("/backtest", params={"background": "true"}, json=body())
    run_id = r.json()["run_id"]
    assert started.wait(10)
    c = client.post(f"/runs/{run_id}/cancel")
    assert c.status_code == 200 and c.json()["cancelled"] is True
    assert jobs.is_cancelled(run_id)
    snap = wait_done(client, run_id)
    assert snap["status"] == "cancelled" and snap["message"] == "cancelled"
    assert len(iterations) < 1000  # stopped long before finishing 2000 x 10 ms
    row = client.get(f"/runs/{run_id}").json()
    assert row["status"] == "cancelled" and row["message"] == "cancelled"
    assert client.get("/runs", params={"kind": "backtest"}).json()[0]["status"] == "cancelled"
    with client.websocket_connect(f"/progress/{run_id}") as ws:
        assert ws.receive_json()["status"] == "cancelled"
    assert store.trials_logged("AAPL", "buy_hold") == 0
    again = client.post(f"/runs/{run_id}/cancel").json()
    assert again["cancelled"] is False


def test_cancel_unknown_404_and_flag_helpers(client):
    assert client.post("/runs/nope/cancel").status_code == 404
    assert jobs.cancel("nope") is False and jobs.is_cancelled("nope") is False


def test_cancel_before_start_never_runs_work(client):
    store.create("r1", "backtest", "AAPL", "x", 1, {}, status="queued")
    ran = []
    gate = threading.Event()

    def work(progress):
        gate.wait(5)
        ran.append(1)

    # occupy both pool workers so r1 stays queued while we flag it
    blockers = []
    for i in range(2):
        store.create(f"b{i}", "backtest", "AAPL", "x", 1, {}, status="queued")
        jobs.submit(f"b{i}", lambda p: gate.wait(5))
        blockers.append(f"b{i}")
    jobs.submit("r1", work)
    assert jobs.cancel("r1") is True
    gate.set()
    snap = wait_done(client, "r1")
    assert snap["status"] == "cancelled" and snap["message"] == "cancelled" and not ran


def test_sync_guard_and_estimate(client):
    b = body(strategy="mc_signal", mode="mc_paths", mode_params={"n_paths": 2000, "horizon": 2520})
    e = client.post("/backtest/estimate", json=b).json()
    assert e["est_seconds"] > 30 and e["n_trials_added"] == 1
    r = client.post("/backtest", json=b)
    assert r.status_code == 422 and "use background=true" in r.json()["detail"]
    assert client.get("/runs").json() == []
    ok = client.post("/backtest", params={"background": "true"}, json=b)
    assert ok.status_code == 200 and "run_id" in ok.json()
    cfg = client.post("/backtest/estimate", json=body(mode="cpcv")).json()
    assert cfg["n_configs"] >= 1 and cfg["n_trials_added"] == 1 + cfg["n_configs"]
    assert client.post("/backtest/estimate", json=body(strategy="sma_cross", strategy_params={"x": 1})).status_code == 422


# ------------------------------------------------------------------ optimise
SEEN_BASE: list = []


def fake_run_optimise(frame, strategy, space, method, n_iter, objective, oos_fraction, *, costs, ppy,
                      asset_class, seed, x_param=None, y_param=None, progress=None, cancel=None,
                      base_params=None, **kw):
    SEEN_BASE.append(base_params)
    xs, ys = space["fast"], space["slow"]
    trials = [{"params": {"fast": x, "slow": y}, "value": float(x) / y} for y in ys for x in xs]
    z = [[float(x) / y for x in xs] for y in ys]
    z[0][0] = float("nan")
    M = pd.DataFrame(np.random.default_rng(seed).normal(0, 0.01, (len(frame), len(trials))), index=frame.index)
    return SimpleNamespace(
        trials=trials, best_params={"fast": xs[-1], "slow": ys[0]}, best_value=float(xs[-1]) / ys[0],
        oos_value=float("nan"), surface={"x_param": "fast", "y_param": "slow", "xs": xs, "ys": ys, "z": z},
        plateau_score=0.4, overfit_warning=True, deflated_sharpe=0.2,
        trial_matrix=TrialMatrix(returns=M, params=[t["params"] for t in trials]))


def test_optimise_maps_result_and_logs_trials(client, monkeypatch):
    monkeypatch.setattr(svc, "_run_optimise_fn", lambda: fake_run_optimise)
    b = {"data": {"symbol": "AAPL", "source": "sample"}, "strategy": "sma_cross",
         "space": {"fast": [5, 10, 20], "slow": [50, 100]}}
    r = client.post("/optimise", json=b)
    assert r.status_code == 200, r.text
    res = OptimiseResult.model_validate(strict_json(r.text))
    assert len(res.trials) == 6 and res.best_params == {"fast": 20, "slow": 50}
    assert res.oos_value is None and res.surface.z[0][0] is None and res.surface.z[1][2] == 0.2
    assert res.overfit_warning and any("Overfit warning" in w for w in res.warnings)
    assert res.n_trials == 6 and svc.trials_path(res.run_id).exists()
    assert store.trials_logged("AAPL", "sma_cross") == 6
    res2 = OptimiseResult.model_validate(client.post("/optimise", json=b).json())
    assert res2.n_trials == 6          # distinct configs: a re-run adds nothing
    # best config's own statistics, deflated by the distinct trials; PBO from the matrix
    assert res.n_trials_logged == 6
    assert res.probabilistic_sharpe is not None and res.deflated_sharpe is not None
    assert res.deflated_sharpe < res.probabilistic_sharpe
    assert res.pbo is not None and len(res.pbo_logits) == 12870
    big = OptimiseResult.model_validate(client.post("/optimise", json={**b, "n_trials": 300}).json())
    assert big.n_trials == 300 and big.n_trials_logged == 6
    assert big.deflated_sharpe < res.deflated_sharpe
    # trial matrix endpoint
    t = client.get(f"/runs/{res.run_id}/trials", params={"limit": 4, "offset": 2}).json()
    assert t["n_trials"] == 6 and len(t["params"]) == 4 and len(t["sharpe_bar"]) == 4 and "returns" not in t
    tf = client.get(f"/runs/{res.run_id}/trials", params={"limit": 2, "full": "true"}).json()
    assert len(tf["returns"]) == 2 and len(tf["returns"][0]) == tf["n_bars"] == len(tf["index"])
    assert client.get("/runs/nope/trials").status_code == 404
    assert client.get("/runs", params={"kind": "optimise"}).json()[0]["status"] == "done"
    est = client.post("/optimise/estimate", json=b).json()
    assert est["n_configs"] == 6


def test_optimise_strategy_params(client, monkeypatch):
    monkeypatch.setattr(svc, "_run_optimise_fn", lambda: fake_run_optimise)
    b = {"data": {"symbol": "AAPL", "source": "sample"}, "strategy": "sma_cross",
         "space": {"fast": [5, 10]}, "strategy_params": {"slow": 80}}
    both = client.post("/optimise", json={**b, "strategy_params": {"fast": 7}})
    assert both.status_code == 422 and "both space and strategy_params" in both.json()["detail"]
    bad = client.post("/optimise", json={**b, "strategy_params": {"bogus": 1}})
    assert bad.status_code == 422
    assert client.get("/runs").json() == []
    # base params reach run_optimise (ema_cross: searched fast/slow, no extra base key needed)
    SEEN_BASE.clear()
    ok = {"data": {"symbol": "AAPL", "source": "sample"}, "strategy": "ema_cross",
          "space": {"fast": [5, 10], "slow": [30, 60]}, "strategy_params": {}}
    assert client.post("/optimise", json=ok).status_code == 200 and SEEN_BASE == [{}]


def test_sharpe_distribution_kind_and_notional(client, monkeypatch):
    seen = {}

    def spy(*a, **kw):
        seen["notional"] = kw["costs"].notional
        res = fake_run_mode(*a, **kw)
        res.sharpe_distribution_kind = "mc_paths"
        return res
    monkeypatch.setattr(svc, "_run_mode_fn", lambda: spy)
    r = client.post("/backtest", json=body(mode="mc_paths", costs={"notional": 5e6})).json()
    assert r["sharpe_distribution_kind"] == "mc_paths" and seen["notional"] == 5e6


def test_event_estimate_sends_big_runs_to_background(client):
    cheap = client.post("/backtest/estimate", json=body()).json()      # 10 y of equity bars
    assert 6 < cheap["est_seconds"] < 30                               # ~7 s per 2,500 rows
    big = body(strategy="mc_signal")
    assert client.post("/backtest/estimate", json=big).json()["est_seconds"] > 30
    assert client.post("/backtest", json=big).status_code == 422
    assert client.post("/backtest", params={"background": "true"}, json=big).status_code == 200


def test_optimise_background(client, monkeypatch):
    monkeypatch.setattr(svc, "_run_optimise_fn", lambda: fake_run_optimise)
    b = {"data": {"symbol": "AAPL", "source": "sample"}, "strategy": "sma_cross",
         "space": {"fast": [5, 10], "slow": [50, 100]}}
    acc = JobAccepted.model_validate(client.post("/optimise", params={"background": "true"}, json=b).json())
    assert wait_done(client, acc.run_id)["status"] == "done"


# ------------------------------------------------------------------ catalogues
def test_catalogue_endpoints(client):
    modes = client.get("/backtest/modes").json()
    assert {m["name"] for m in modes} == {"split", "walk_forward", "purged_kfold", "cpcv", "mc_paths",
                                          "trade_bootstrap", "permutation", "stress", "event"}
    wf = next(m for m in modes if m["name"] == "walk_forward")
    assert wf["params"]["train_bars"] == 504 and wf["params"]["scheme"] == "rolling" and wf["description"]
    strats = {s["name"]: s for s in client.get("/backtest/strategies").json()}
    assert {"buy_hold", "sma_cross", "mc_signal"} <= set(strats)
    assert strats["sma_cross"]["defaults"] == {"fast": 50, "slow": 200}
    assert strats["sma_cross"]["space"] and strats["sma_cross"]["uses_short"] is False
    sc = {s["name"]: s for s in client.get("/backtest/scenarios").json()}
    assert sc["covid_2020"]["start"] == "2020-02-19" and sc["crypto_2022"]["asset_class"] == "crypto"
    assert len(sc) == 7


# ------------------------------------------------------------------ optimise cancel
def test_cancel_stops_slow_background_optimise(client, monkeypatch):
    started = threading.Event()
    polls = []

    def slow_opt(*a, cancel=None, progress=None, **kw):
        started.set()
        for i in range(2000):
            polls.append(i)
            if cancel():
                raise Cancelled("optimise cancelled")
            time.sleep(0.01)
        return fake_run_optimise(*a, cancel=cancel, progress=progress, **kw)
    monkeypatch.setattr(svc, "_run_optimise_fn", lambda: slow_opt)
    b = {"data": {"symbol": "AAPL", "source": "sample"}, "strategy": "sma_cross",
         "space": {"fast": [5, 10], "slow": [50, 100]}}
    run_id = client.post("/optimise", params={"background": "true"}, json=b).json()["run_id"]
    assert started.wait(10)
    assert client.post(f"/runs/{run_id}/cancel").json()["cancelled"] is True
    snap = wait_done(client, run_id)
    assert snap["status"] == "cancelled" and len(polls) < 1000
    assert client.get(f"/runs/{run_id}").json()["status"] == "cancelled"
    assert client.get("/runs", params={"kind": "optimise"}).json()[0]["status"] == "cancelled"
    assert store.trials_logged("AAPL", "sma_cross") == 0


@pytest.mark.parametrize("method,space", [
    ("grid", {"fast": list(range(2, 52)), "slow": list(range(60, 120))}),   # 3000 cells
    ("random", {"fast": [2, 50], "slow": [60, 200]}),
    ("optuna", {"fast": [2, 50], "slow": [60, 200]}),
])
def test_real_optimiser_honours_cancel(client, method, space):
    """The REAL run_optimise polls cancel() for every method (no monkeypatched optimiser)."""
    pytest.importorskip("backtest.optimise")
    if method == "optuna":
        pytest.importorskip("optuna")
    b = {"data": {"symbol": "AAPL", "source": "sample"}, "strategy": "sma_cross", "space": space,
         "method": method, "n_iter": 2000}
    r = client.post("/optimise", params={"background": "true"}, json=b)
    assert r.status_code == 200, r.text
    run_id = r.json()["run_id"]
    t0 = time.time()
    while time.time() - t0 < 20:                      # wait until it is really evaluating configs
        s = jobs.snapshot(run_id)
        if s and s["pct"] > 0 and s["stage"] not in ("queued", "starting", "loading data"):
            break
        time.sleep(0.02)
    assert jobs.cancel(run_id) is True
    snap = wait_done(client, run_id, timeout=30)
    assert snap["status"] == "cancelled", snap
    assert client.get(f"/runs/{run_id}").json()["status"] == "cancelled"
