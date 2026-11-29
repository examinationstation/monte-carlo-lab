"""Glue: data -> rolling-origin models -> scores -> Forecast (contract rev 4).

Per model: rolling_origin records (optionally conformalised) are scored with
metrics.forecast.score_records against random_walk's records (same variant); a final forward
forecast from the last bar gives the chart series in PRICE levels. Per-origin records are
persisted next to the run's result file for DM / conformal / PIT reuse.
"""
from __future__ import annotations

import gzip
import json
import math
import os
import functools
import time
from typing import Any, Optional

import numpy as np
import pandas as pd
from fastapi import HTTPException

from api import jobs
from backtest import Cancelled
from api.schemas import Forecast, ForecastRequest, ForecastSeries, ModelScore
from api.services.simulate import (
    HISTORY_BARS, data_info, err_text, future_dates, load_or_http,
)
from core.types import (
    FORECAST_QUANTILES, ForecastOut, OriginRecord, ProgressFn, periods_per_year,
)
from metrics.forecast import per_origin_losses, score_records
from models import registry
from models.conformal import conformalize
from models.engine_model import PREFIX as ENGINE_PREFIX, EngineModel
from models.evaluate import (
    final_forecast, origin_seed, rolling_origin, select_origins,
)
from models._common import target_paths

BASELINE = "random_walk"
DEEP_MODELS = frozenset({"lstm", "gru", "tft_lite"})
ORIGINS_SAMPLES_KEEP = 50
MIN_CALIB = 20                      # models.conformal.conformalize default
SYNC_MAX_SECONDS = 30.0
# rough seconds per origin (fit + predict), measured on the dev machine
COST_PER_ORIGIN = {
    "random_walk": 0.01, "drift": 0.01, "hist_mean": 0.01, "ets": 0.1, "garch_vol": 0.1,
    "bayes_drift": 0.01, "hybrid_mc": 0.05, "arima": 1.0, "quantile_reg": 1.0,
    "lightgbm": 0.9, "random_forest": 0.9, "ensemble": 10.0,
    # deep models (torch CPU, 1 thread, 2,500 rows, h = 20; measured by test_models_deep.py)
    "lstm": 0.5, "gru": 0.7, "tft_lite": 2.2,
}
DEFAULT_COST = 1.0
ORIGINS_SUFFIX = ".forecast_origins.json.gz"
_Q_LO, _Q_LO50, _Q_HI50, _Q_HI = 0.05, 0.25, 0.75, 0.95
assert all(q in FORECAST_QUANTILES for q in (_Q_LO, _Q_LO50, _Q_HI50, _Q_HI))


# ------------------------------------------------------------------ pre-validation
def prepare_forecast(req: ForecastRequest) -> tuple[list[str], list[str], dict[str, int]]:
    """Cheap checks before any data load or run row. Returns (model names with random_walk first,
    warnings, {model: min_obs}). Raises HTTPException 422 (unknown) / 501 (unavailable)."""
    names = list(req.models)
    warns: list[str] = []
    known = registry.names()
    unknown = [n for n in names if n not in known]
    if unknown:
        raise HTTPException(422, f"unknown model {unknown[0]!r}; known: {known}")
    if BASELINE not in names:
        names.insert(0, BASELINE)
        warns.append("random_walk added as the baseline (always evaluated)")
    else:
        names.remove(BASELINE)
        names.insert(0, BASELINE)
    min_obs: dict[str, int] = {}
    for n in names:
        try:
            m = registry.get_model(n)
        except KeyError as e:
            raise HTTPException(422, f"unknown model {n!r}; available: {registry.available()}") from e
        except NotImplementedError as e:
            if n in DEEP_MODELS:
                raise HTTPException(
                    501, f"model {n} unavailable (deep models need torch; see DECISIONS #12)") from e
            raise HTTPException(501, f"model {n} unavailable: {err_text(e)}") from e
        min_obs[n] = int(getattr(m, "min_obs", 0) or 0)
    for e in req.engines:
        try:
            em = EngineModel(e)
        except KeyError as ex:
            raise HTTPException(422, f"unknown engine {e!r}: {err_text(ex)}") from ex
        except NotImplementedError as ex:
            raise HTTPException(501, f"engine {e} unavailable: {err_text(ex)}") from ex
        except ValueError as ex:
            raise HTTPException(422, err_text(ex)) from ex
        names.append(em.name)
        min_obs[em.name] = em.min_obs
    return names, warns, min_obs


# ------------------------------------------------------------------ engine models ("mc:<engine>")
def _is_engine(name: str) -> bool:
    return name.startswith(ENGINE_PREFIX)


def _engine_rolling_origin(frame, ppy: int, name: str, horizon: int, holdout_days: int, step: int,
                           n_samples: int, seed: int, max_origins: int,
                           progress: Optional[ProgressFn] = None, keep_samples: int = 500
                           ) -> list[OriginRecord]:
    """models.evaluate.rolling_origin for an EngineModel (which is not in the model registry):
    same origins, same per-origin seeds, fresh model on frame.iloc[:i + 1] only (no lookahead)."""
    engine = name[len(ENGINE_PREFIX):]
    h = int(horizon)
    origins = select_origins(len(frame), holdout_days, step, max_origins, EngineModel(engine).min_obs, h)
    if len(origins) == 0:
        raise ValueError(f"no valid origins: {len(frame)} rows, holdout_days={holdout_days}")
    targets = target_paths(frame["adj_close"].to_numpy(), h)
    records: list[OriginRecord] = []
    every = max(1, len(origins) // 50)
    for j, i in enumerate(origins):
        model = EngineModel(engine)
        t0 = time.perf_counter()
        model.fit(frame.iloc[: i + 1], ppy)
        fit_s = time.perf_counter() - t0
        out = model.predict(h, int(n_samples), origin_seed(seed, int(i)))
        s = np.asarray(out.samples, dtype=np.float64)
        if len(s) > keep_samples:
            s = s[np.linspace(0, len(s) - 1, int(keep_samples)).round().astype(int)]
        records.append(OriginRecord(
            model=name, origin=frame.index[i], actual=targets[i].copy(),
            point=np.asarray(out.point, dtype=np.float64).copy(),
            quantiles={q: np.asarray(v, dtype=np.float64).copy() for q, v in out.quantiles.items()},
            samples=s.copy(), fit_seconds=fit_s, warnings=list(out.warnings)))
        if progress is not None and (j % every == 0 or j == len(origins) - 1):
            progress(100.0 * (j + 1) / len(origins), f"{name}: origin {j + 1}/{len(origins)}")
    return records


def _rolling(frame, ppy: int, name: str, req: ForecastRequest, progress, cancel=None) -> list[OriginRecord]:
    if _is_engine(name):
        return _engine_rolling_origin(frame, ppy, name, req.horizon_days, req.holdout_days, req.step,
                                      req.n_samples, req.seed, req.max_origins, progress=progress)
    # `cancel` is polled before every origin and once per epoch inside deep-model training (audit A3-11).
    return rolling_origin(frame, ppy, name, req.horizon_days, req.holdout_days, req.step,
                          req.n_samples, req.seed, req.max_origins, progress=progress, cancel=cancel)


def _final(frame, ppy: int, name: str, req: ForecastRequest) -> ForecastOut:
    if _is_engine(name):
        m = EngineModel(name[len(ENGINE_PREFIX):]).fit(frame, ppy)
        return m.predict(req.horizon_days, req.n_samples, req.seed)
    return final_forecast(frame, ppy, name, req.horizon_days, req.n_samples, req.seed)


@functools.lru_cache(maxsize=64)
def _engine_cost(engine: str, horizon: int, n_samples: int) -> float:
    """Measured seconds for one fit + one predict of `engine` on a synthetic 1500-row GARCH-like
    series (cached per engine/horizon/n_samples; the first estimate pays for the measurement)."""
    rng = np.random.default_rng(0)
    n = 1500
    eps = rng.standard_t(6.0, n) * np.sqrt(4.0 / 6.0)
    r = np.empty(n)
    var = 0.012 ** 2
    for t in range(n):
        r[t] = 0.0003 + math.sqrt(var) * eps[t]
        var = 0.012 ** 2 * 0.05 + 0.08 * r[t] ** 2 + 0.87 * var
    idx = pd.bdate_range("2016-01-04", periods=n, tz="UTC")
    fr = pd.DataFrame({"adj_close": 100.0 * np.exp(np.cumsum(r))}, index=idx)
    m = EngineModel(engine)
    t0 = time.perf_counter()
    m.fit(fr, 252)
    m.predict(horizon, n_samples, 0)
    return float(time.perf_counter() - t0)


# ------------------------------------------------------------------ persistence
def _safe(v: Any) -> Any:
    if isinstance(v, np.ndarray):
        return _safe(v.tolist())
    if isinstance(v, (list, tuple)):
        return [_safe(x) for x in v]
    if isinstance(v, (float, np.floating)):
        f = float(v)
        return f if math.isfinite(f) else None
    if isinstance(v, np.integer):
        return int(v)
    return v


def _rec_json(r: OriginRecord, keep_samples: int = ORIGINS_SAMPLES_KEEP) -> dict[str, Any]:
    s = np.asarray(r.samples, dtype=float)
    if keep_samples <= 0:
        s = s[:0]
    elif len(s) > keep_samples:
        s = s[np.linspace(0, len(s) - 1, keep_samples).round().astype(int)]
    return {
        "origin": r.origin.isoformat(),
        "actual": _safe(r.actual),
        "point": _safe(r.point),
        "quantiles": {str(q): _safe(v) for q, v in r.quantiles.items()},
        "samples": _safe(s),
        "warnings": list(r.warnings),
    }


def _losses(recs: list[OriginRecord]) -> dict[str, Any]:
    d = per_origin_losses(recs)
    return {"origin": [str(o.isoformat()) if hasattr(o, "isoformat") else str(o) for o in d["origin"]],
            "crps": list(d["crps"]), "pit": list(d["pit"])}


def origins_path(run_id: str):
    from api import store
    return store.results_dir() / f"{run_id}{ORIGINS_SUFFIX}"


def _write_origins(run_id: str, payload: dict[str, Any]) -> None:
    p = origins_path(run_id)
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(p.name + ".tmp")
    with gzip.open(tmp, "wt", encoding="utf-8") as f:
        json.dump(payload, f, allow_nan=False)
    os.replace(tmp, p)


def read_origins(run_id: str, model: Optional[str] = None, offset: int = 0,
                 limit: int = 100) -> dict[str, Any]:
    """Persisted per-origin records, paginated by origin. `model` is required when the run has
    more than 3 models (422). per_origin_losses are returned whole (they are small)."""
    p = origins_path(run_id)
    if not p.exists():
        raise HTTPException(404, f"no per-origin records for run {run_id}")
    with gzip.open(p, "rt", encoding="utf-8") as f:
        payload = json.load(f)
    models = payload["models"]
    if model is None and len(models) > 3:
        raise HTTPException(422, f"run has {len(models)} models; pass ?model= (one of {list(models)})")
    if model is not None:
        if model not in models:
            raise HTTPException(404, f"model {model!r} not in run {run_id}; have {list(models)}")
        models = {model: models[model]}
    out: dict[str, Any] = {}
    for n, m in models.items():
        m = dict(m)
        m["n_origins_total"] = len(m["records"])
        m["records"] = m["records"][offset: offset + limit]
        if m.get("raw_records") is not None:
            m["raw_records"] = m["raw_records"][offset: offset + limit]
        out[n] = m
    return {**payload, "models": out, "offset": offset, "limit": limit}


def estimate_cost(req: ForecastRequest) -> dict[str, Any]:
    """Rough cost with no data load: origins per model, total fits, estimated seconds."""
    names, _, _ = prepare_forecast(req)
    n_org = min(req.max_origins, max(1, (req.holdout_days - req.horizon_days) // req.step + 1))
    def per_origin(n: str) -> float:
        if _is_engine(n):
            try:
                return _engine_cost(n[len(ENGINE_PREFIX):], int(req.horizon_days), int(req.n_samples))
            except Exception:  # noqa: BLE001 - an estimate must not fail the request
                return DEFAULT_COST
        return COST_PER_ORIGIN.get(n, DEFAULT_COST)

    est = sum((n_org + 1) * per_origin(n) for n in names)
    return {"origins": int(n_org), "fits": int((n_org + 1) * len(names)),
            "est_seconds": float(round(est, 3))}


# ------------------------------------------------------------------ main
def _weights(notes: dict[str, Any]) -> dict[str, float]:
    for key in ("weights", "ensemble_weights", "member_weights"):
        w = notes.get(key)
        if isinstance(w, dict) and w:
            out = {}
            for k, v in w.items():
                try:
                    f = float(v)
                except (TypeError, ValueError):
                    continue
                if math.isfinite(f):
                    out[str(k)] = f
            if out:
                return out
    return {}


def run_forecast(req: ForecastRequest, progress: Optional[ProgressFn] = None,
                 run_id: Optional[str] = None) -> Forecast:
    from api import store

    t0 = time.perf_counter()
    run_id = run_id or store.new_run_id()
    names, warns, min_obs = prepare_forecast(req)  # before loading data

    start, end = req.data.resolved()
    if progress:
        progress(1.0, "loading data")
    pdata = load_or_http(req.data.symbol, start, end, req.data.source)
    frame = pdata.frame
    ppy = periods_per_year(pdata.asset_class)
    n_rows = len(frame)
    need = req.holdout_days + max(min_obs.values())
    if n_rows < need:
        raise HTTPException(
            422, f"only {n_rows} bars available; need >= {need} (holdout_days {req.holdout_days} "
                 f"+ largest model min_obs {max(min_obs.values())}). Widen the date range or shrink the holdout.")

    # work plan: sum of origins over models
    plan = {n: len(select_origins(n_rows, req.holdout_days, req.step, req.max_origins, min_obs[n],
                           horizon=req.horizon_days))
            for n in names}
    if plan[BASELINE] == 0:
        raise HTTPException(422, "no valid forecast origins for the requested holdout/step")
    total = float(max(sum(plan.values()), 1))
    done = 0.0
    LOOP_END = 95.0

    def check_cancel() -> None:
        if run_id and jobs.is_cancelled(run_id):
            raise Cancelled()

    def make_cb(name: str):
        base = done

        def cb(pct: float, stage: str) -> None:
            check_cancel()      # called per origin (every ~2% of origins when > 50)
            if progress:
                progress(2.0 + (LOOP_END - 2.0) * (base + plan[name] * pct / 100.0) / total, stage)
        return cb

    raw: dict[str, list[OriginRecord]] = {}
    final: dict[str, list[OriginRecord]] = {}
    conf_info: dict[str, dict[str, Any]] = {}
    for name in names:
        try:
            recs = _rolling(frame, ppy, name, req, make_cb(name),
                            cancel=lambda: bool(run_id and jobs.is_cancelled(run_id)))
            if not recs:
                raise ValueError("no records")
            fin = recs
            if req.conformal:
                fin, info = conformalize(recs, alpha=0.10, index=frame.index)
                conf_info[name] = info
        except Cancelled:
            raise
        except Exception as e:  # noqa: BLE001 - one model must not sink the run
            if name == BASELINE:
                raise HTTPException(422, f"random_walk baseline failed: {err_text(e)}") from e
            warns.append(f"model {name} failed and was skipped: {type(e).__name__}: {err_text(e)}")
            done += plan[name]
            continue
        raw[name], final[name] = recs, fin
        done += plan[name]

    base_recs = final[BASELINE]
    scores: list[ModelScore] = []
    for name, recs in final.items():
        sc = score_records(recs, None if name == BASELINE else base_recs, step=req.step)
        n_app = int(conf_info.get(name, {}).get("n_applied", 0)) if req.conformal else 0
        # per-record conformal "not applied" notes are replaced by ONE summary line below
        rec_w = [w for r in recs for w in r.warnings if not w.startswith("conformal:")]
        warns_m = list(dict.fromkeys(list(sc["warnings"]) + rec_w))
        if req.conformal:
            warns_m.append(f"conformal applied to {n_app} of {len(recs)} origins "
                           f"(needs ≥ {MIN_CALIB} prior origins)")
        sc["warnings"] = warns_m
        scores.append(ModelScore(**sc, conformal_applied=n_app > 0, conformal_n_applied=n_app,
                                 conformal_n_records=len(recs) if req.conformal else 0))
    scores.sort(key=lambda s: (s.crps is None, s.crps if s.crps is not None else 0.0))

    # final forward forecasts, PRICE levels
    if progress:
        progress(LOOP_END, "final forecasts")
    S0 = float(frame["adj_close"].iloc[-1])
    last = frame.index[-1].date()
    dates = future_dates(last, req.horizon_days, pdata.asset_class)[1:]
    series: list[ForecastSeries] = []
    ens_weights: dict[str, float] = {}
    for name in final:
        check_cancel()
        try:
            out = _final(frame, ppy, name, req)
        except Cancelled:
            raise
        except Exception as e:  # noqa: BLE001
            warns.append(f"model {name} final forecast failed: {type(e).__name__}: {err_text(e)}")
            continue

        def px(a) -> list[float]:
            return [float(v) for v in S0 * np.exp(np.asarray(a, dtype=float))]

        series.append(ForecastSeries(
            model=name, train_end=last, dates=dates, point=px(out.point),
            lo90=px(out.quantiles[_Q_LO]), hi90=px(out.quantiles[_Q_HI]),
            lo50=px(out.quantiles[_Q_LO50]), hi50=px(out.quantiles[_Q_HI50])))
        warns.extend(out.warnings)
        if name == "ensemble":
            ens_weights = _weights(out.notes or {})
    if req.conformal:
        warns.append("conformal recalibration applies to the scored holdout forecasts; "
                     "the final forward bands are the models' raw bands")

    # persist per-origin records
    payload = {
        "run_id": run_id, "horizon_days": req.horizon_days, "samples_kept": ORIGINS_SAMPLES_KEEP,
        "models": {
            n: {"conformal_applied": bool(req.conformal and conf_info.get(n, {}).get("n_applied", 0) > 0),
                "conformal_info": _safe(conf_info.get(n)) if n in conf_info else None,
                "records": [_rec_json(r) for r in final[n]],
                "raw_records": [_rec_json(r, 0) for r in raw[n]] if req.conformal else None,
                # the exact per-origin CRPS / PIT used in scoring (DM can be reproduced from these)
                "per_origin_losses": _safe(_losses(final[n]))}
            for n in final},
    }
    _write_origins(run_id, payload)

    hist_n = max(HISTORY_BARS, req.holdout_days + req.horizon_days)
    hist = frame["adj_close"].iloc[-hist_n:]
    holdout_start = frame.index[max(n_rows - req.holdout_days, 0)].date()
    info = data_info(pdata)
    all_warns = list(dict.fromkeys(list(pdata.warnings) + warns))
    return Forecast(
        run_id=run_id, request=req, data=info,
        actual_dates=[d.date() for d in hist.index], actual=[float(v) for v in hist.to_numpy()],
        holdout_start=holdout_start, series=series, scores=scores, ensemble_weights=ens_weights,
        warnings=all_warns, runtime_ms=(time.perf_counter() - t0) * 1000.0)
