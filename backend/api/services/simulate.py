"""Glue: data -> engine -> summary -> SimResult (engine-agnostic, contract rev 3)."""
from __future__ import annotations

import bisect
import time
from dataclasses import replace
from datetime import date, timedelta
from functools import lru_cache
from typing import Any, Optional

import numpy as np
import pandas as pd
from fastapi import HTTPException

import data
from api import jobs
from api.schemas import DataInfo, SimRequest, SimResult
from api.services import mapping
from core.types import FitResult, PriceData, ProgressFn, log_returns, periods_per_year
from backtest import Cancelled
from engines import registry
from engines.summary import summarise

HISTORY_BARS = 500
SYNC_MAX_SECONDS = 30.0
SAFETY = 1.5                # estimates err high, never low
CALIBRATION_SIZES = ((60, 200), (300, 5000))  # (horizon, n_paths)
DEFAULT_PER_CELL_S = 1e-6   # fallback when calibration fails
DEFAULT_FIT_S = 0.5


def _cls(name: str):
    """Data-layer error classes; names may vary while data/ evolves, so resolve defensively."""
    import data.errors as _errs
    return getattr(data, name, None) or getattr(_errs, name, None)


_INVALID = tuple(c for c in (_cls("InvalidRequest"),) if c)
_UNAVAILABLE = tuple(c for c in (data.SourceUnavailable, _cls("UpstreamError")) if c)
# Engine failures that are caller/model problems (never 500). `Warning` covers convergence
# warnings that were escalated to errors (arch / hmmlearn).
ENGINE_ERRORS = (ValueError, FloatingPointError, np.linalg.LinAlgError, ArithmeticError, Warning)


def err_text(e: BaseException) -> str:
    return str(e).strip() or type(e).__name__


def _http_from_data_error(e: Exception) -> HTTPException:
    if _INVALID and isinstance(e, _INVALID):
        return HTTPException(422, str(e))
    if isinstance(e, _UNAVAILABLE):
        return HTTPException(503, str(e))
    if isinstance(e, data.NoData):
        return HTTPException(404, str(e))
    return HTTPException(422, str(e))  # bad frame / too few rows / bad prices: caller or data problem


def load_or_http(symbol: str, start: date, end: date, source: str) -> PriceData:
    """data.load_prices with data-layer errors mapped to HTTP errors."""
    try:
        return data.load_prices(symbol, start, end, source)
    except data.DataError as e:
        raise _http_from_data_error(e) from e


def data_info(pd_: PriceData) -> DataInfo:
    idx = pd_.frame.index
    return DataInfo(
        symbol=pd_.symbol,
        asset_class=pd_.asset_class,
        source=pd_.source,
        is_sample=pd_.is_sample,
        first=idx[0].date(),
        last=idx[-1].date(),
        n_bars=int(len(idx)),
        periods_per_year=periods_per_year(pd_.asset_class),
        warnings=list(pd_.warnings),
    )


@lru_cache(maxsize=4)
def _nyse_sessions(anchor_year: int) -> tuple:
    """All NYSE sessions from Jan 1 of anchor_year-1 to Dec 31 of anchor_year+12 (built once)."""
    import pandas_market_calendars as mcal

    cal = mcal.get_calendar("NYSE")
    sched = cal.schedule(start_date=date(anchor_year - 1, 1, 1), end_date=date(anchor_year + 12, 12, 31))
    return tuple(d.date() for d in sched.index)


def prewarm_calendar() -> None:
    _nyse_sessions(date.today().year)


def future_dates(last: date, horizon: int, asset_class: str) -> list[date]:
    """Length horizon+1; [0] = last data date. NYSE sessions for equity, calendar days for crypto."""
    if asset_class == "crypto":
        return [last + timedelta(days=i) for i in range(horizon + 1)]
    sessions = _nyse_sessions(date.today().year)
    i = bisect.bisect_right(sessions, last)
    if sessions and sessions[0] < last and len(sessions) - i >= horizon:
        return [last] + list(sessions[i:i + horizon])
    import pandas_market_calendars as mcal  # outside the cached window: compute directly

    cal = mcal.get_calendar("NYSE")
    span = int(horizon * 1.6) + 30
    while True:
        sched = cal.schedule(start_date=last + timedelta(days=1), end_date=last + timedelta(days=span))
        days = [d.date() for d in sched.index]
        if len(days) >= horizon:
            break
        span *= 2
    return [last] + days[:horizon]


# ------------------------------------------------------------------ steps
def _get_engine(name: str, **options):
    try:
        return registry.get_engine(name, **options)
    except NotImplementedError as e:
        raise HTTPException(501, f"engine {name} not implemented yet: {e}".rstrip(": ")) from e
    except KeyError as e:
        raise HTTPException(
            422, f"unknown engine {name!r}; available: {registry.available()}"
        ) from e


def _check_request(engine, req: SimRequest) -> None:
    allowed = frozenset(getattr(engine, "param_keys", frozenset()))
    unknown = sorted(set(req.engine_params) - allowed)
    if unknown:
        raise HTTPException(
            422,
            f"unknown engine_params {unknown} for engine {req.engine!r}; allowed: {sorted(allowed)}",
        )
    if req.antithetic and not getattr(engine, "supports_antithetic", True):
        raise HTTPException(422, f"engine {req.engine!r} does not support antithetic sampling")
    if req.qmc and not getattr(engine, "supports_qmc", True):
        raise HTTPException(422, f"engine {req.engine!r} does not support qmc (Sobol) sampling")
    multi = bool(getattr(engine, "multi_asset", False))
    if multi and not req.copula_symbols:
        raise HTTPException(422, f"engine {req.engine!r} needs copula_symbols")


def _load_single(req: SimRequest, start: date, end: date):
    pdata = load_or_http(req.data.symbol, start, end, req.data.source)
    try:
        returns = log_returns(pdata.frame["adj_close"])
    except ValueError as e:
        raise HTTPException(422, err_text(e)) from e
    S0 = float(pdata.frame["adj_close"].iloc[-1])
    return (pdata, returns, S0, [], pdata.frame.index[-1].date(),
            periods_per_year(pdata.asset_class), pdata.asset_class)


def _load_multi(req: SimRequest, start: date, end: date):
    symbols = [req.data.symbol] + list(req.copula_symbols)
    try:
        datas = data.load_many(symbols, start, end, req.data.source)
        if isinstance(datas, dict):
            datas = [datas[s] for s in symbols]
        aligned = data.align_returns(datas)
    except data.DataError as e:
        raise _http_from_data_error(e) from e
    except ValueError as e:
        raise HTTPException(422, err_text(e)) from e
    warns: list[str] = []
    if isinstance(aligned, tuple):
        returns = aligned[0]
        for extra in aligned[1:]:
            if isinstance(extra, str):
                warns.append(extra)
            elif isinstance(extra, (list, tuple)):
                warns.extend(str(w) for w in extra)
    else:
        returns = aligned
    if not isinstance(returns, pd.DataFrame) or returns.empty:
        raise HTTPException(404, "no overlapping history for the requested symbols")
    ppy = int(returns.attrs.get("periods_per_year") or periods_per_year(datas[0].asset_class))  # read now: copies drop attrs
    mix = returns.attrs.get("asset_class_mix") or data.asset_class_mix(datas)
    # steps live on the aligned calendar: only an all-crypto basket trades every calendar day
    cal_class = "crypto" if mix == "crypto" else "equity"
    last_common = returns.index[-1]
    S0 = np.array([float(d.frame["adj_close"].loc[last_common]) for d in datas], dtype=float)
    primary = datas[0]
    if any(d.is_sample for d in datas):  # A1-4: a SAMPLE companion must show the SAMPLE badge
        parts = [f"{d.symbol}:{d.source}" for d in datas]
        primary = replace(primary, is_sample=True, source="mixed (" + ", ".join(parts) + ")")
    return primary, returns, S0, warns, last_common.date(), ppy, cal_class


def _fit(engine, returns, ppy: int | None = None) -> FitResult:
    # rev 3.1: engines annualise diagnostics via core.types.ppy_of(returns)
    if ppy is not None:
        returns.attrs["periods_per_year"] = int(ppy)
    try:
        return engine.fit(returns)
    except HTTPException:
        raise
    except ENGINE_ERRORS as e:
        raise HTTPException(422, err_text(e)) from e


def prepare_engine(req: SimRequest):
    """Cheap pre-validation (engine lookup, param keys, capability flags). Raises HTTPException."""
    # copula family is a top-level SimRequest field; engine_params["family"] still wins if given
    engine = _get_engine(req.engine, **({"family": req.copula_family} if req.engine == "copula" else {}))
    _check_request(engine, req)
    return engine


# ------------------------------------------------------------------ cost estimate (no data load)
_CAL_SYMBOLS = ("QQQ", "IWM", "TLT", "GLD", "DIA", "EFA", "EEM", "XLF", "XLE")


def _cal_run(engine_name: str, na: int, family: str, horizon: int, n_paths: int) -> tuple[float, float]:
    req = SimRequest.model_validate({
        "data": {"symbol": "SPY", "source": "sample"}, "engine": engine_name,
        "horizon_days": horizon, "n_paths": n_paths, "copula_family": family,
        "copula_symbols": list(_CAL_SYMBOLS[: na - 1]) if engine_name == "copula" else []})
    t0 = time.perf_counter()
    run_simulation(req)
    return float(n_paths * horizon * na), time.perf_counter() - t0


@lru_cache(maxsize=32)
def _calibrate(engine_name: str, n_assets: int, family: str) -> tuple[float, float, float, float]:
    """Measured (a, b, c_ref, growth_exp) for t(cells) ~ a + b*cells, from the WHOLE pipeline (data
    load, fit, simulate, summarise) on SAMPLE data: a discarded warm-up, a tiny run (fixed cost a), a
    ~1.5M-cell run, and, for cheap engines (that run took < 1 s), a ~6M-cell run. The per-cell rate
    grows with size (cache/memory), so heavy engines, which are not measured that large, get a larger
    extrapolation exponent. Cached per engine."""
    na = max(n_assets, 1)
    _cal_run(engine_name, na, family, 60, 100)
    c1, t1 = _cal_run(engine_name, na, family, 60, 200)
    c2, t2 = _cal_run(engine_name, na, family, 300, 5000)
    if t2 < 1.0:
        c3, t3 = _cal_run(engine_name, na, family, 300, 20000)
        return t1, max((t3 - t1) / (c3 - c1), 0.0), c3, 0.1
    return t1, max((t2 - t1) / (c2 - c1), 0.0), c2, 0.25


def estimate_simulation(req: SimRequest) -> dict[str, Any]:
    """Rough cost with no data load: {est_seconds, cells, engine}. Raises 422/501 for bad requests.
    Deliberately pessimistic: beyond the largest calibration size the per-cell rate is inflated by
    (cells/c_ref)**exp, and everything gets a SAFETY factor."""
    prepare_engine(req)
    n_assets = 1 + len(req.copula_symbols)
    cells = int(req.n_paths) * int(req.horizon_days) * n_assets
    try:
        a, b, c_ref, k = _calibrate(req.engine, n_assets, req.copula_family)
    except Exception:  # noqa: BLE001 - an estimate must not fail the request
        a, b, c_ref, k = DEFAULT_FIT_S, DEFAULT_PER_CELL_S, 1.0e6, 0.25
    growth = max(1.0, (cells / c_ref) ** k)
    est = SAFETY * (a + b * cells * growth * (2.0 if req.qmc else 1.0))
    return {"est_seconds": float(round(est, 3)), "cells": cells, "engine": req.engine}


def _cancel_aware(progress: Optional[ProgressFn], run_id: Optional[str]) -> Optional[ProgressFn]:
    """Wrap `progress` so every engine progress tick checks jobs.is_cancelled(run_id)."""
    if not run_id:
        return progress

    def cb(pct: float, stage: str) -> None:
        if jobs.is_cancelled(run_id):
            raise Cancelled()
        if progress is not None:
            progress(pct, stage)
    return cb


def run_simulation(req: SimRequest, progress: Optional[ProgressFn] = None,
                   run_id: Optional[str] = None, engine=None) -> SimResult:
    from api import store

    t0 = time.perf_counter()
    progress = _cancel_aware(progress, run_id)
    if engine is None:
        engine = prepare_engine(req)  # before loading data or fitting
    multi = bool(getattr(engine, "multi_asset", False))

    start, end = req.data.resolved()
    if progress:
        progress(1.0, "loading data")
    pdata, returns, S0, load_warns, last_date, ppy, cal_class = (
        _load_multi(req, start, end) if multi else _load_single(req, start, end)
    )
    n_ret = len(returns)
    min_obs = int(getattr(engine, "min_obs", 2))
    if n_ret < min_obs:
        raise HTTPException(
            422, f"engine {req.engine!r} needs >= {min_obs} daily returns; only {n_ret} available"
        )

    if progress:
        progress(2.0, "fitting")  # also a cancel checkpoint
    fit = _fit(engine, returns, ppy)
    fit.params = {**fit.params, **req.engine_params}

    try:
        res = engine.simulate(fit, S0, req.horizon_days, req.n_paths, req.seed,
                              req.antithetic, req.qmc, progress)
    except HTTPException:
        raise
    except ENGINE_ERRORS as e:
        raise HTTPException(422, err_text(e)) from e

    if progress:
        progress(99.0, "summarising")
    paths = np.asarray(res.paths)
    extra = res.extra if isinstance(res.extra, dict) else {}
    S0_primary = float(np.asarray(S0).reshape(-1)[0])

    optional: dict[str, Any] = {}
    if paths.ndim == 3:
        names = list(res.asset_names or ([req.data.symbol] + list(req.copula_symbols)))
        summ = summarise(paths[0], S0_primary, req.target, req.stop, req.display_paths, req.seed)
        optional.update(mapping.multi_asset(
            paths, extra, names, np.asarray(S0, dtype=float).reshape(-1),
            returns if isinstance(returns, pd.DataFrame) else None, fit.params, req.seed))
        n_out = int(paths.shape[1])
    else:
        summ = summarise(paths, S0_primary, req.target, req.stop, req.display_paths, req.seed)
        n_out = int(paths.shape[0])

    if extra.get("variance_paths") is not None:
        optional["variance_quantiles"] = mapping.variance_quantiles(np.asarray(extra["variance_paths"]), ppy)

    hist_frame_dates = list(returns.index.date) if hasattr(returns.index, "date") else None
    has_regimes = extra.get("regime_paths") is not None
    if has_regimes:
        optional["regimes"] = mapping.regimes(extra["regime_paths"], fit.history, hist_frame_dates)

    info = data_info(pdata)
    if ppy != info.periods_per_year:
        info = info.model_copy(update={"periods_per_year": ppy})
    if last_date != info.last:
        info = info.model_copy(update={"last": last_date})
        load_warns = load_warns + [f"aligned history ends {last_date}, earlier than {pdata.symbol}'s own last bar"]
    hist = pdata.frame["adj_close"].iloc[-HISTORY_BARS:]
    hist = hist[hist.index.date <= last_date]
    warnings = list(dict.fromkeys(  # de-duplicate, keep order (fit and simulate may repeat one)
        list(pdata.warnings) + load_warns + list(fit.warnings) + list(res.warnings)
        + list(summ.get("notes", []))))

    return SimResult(
        run_id=run_id or store.new_run_id(),
        request=req,
        data=info,
        engine=req.engine,
        S0=S0_primary,
        horizon_days=req.horizon_days,
        n_paths=n_out,
        future_dates=future_dates(last_date, req.horizon_days, cal_class),
        quantiles=summ["quantiles"],
        display_paths=summ["display_paths"],
        terminal_hist=summ["terminal_hist"],
        terminal_kde=summ["terminal_kde"],
        stats=summ["stats"],
        convergence=summ["convergence"],
        params=mapping.jsonable(res.params or fit.params),
        history_dates=[d.date() for d in hist.index],
        history_close=[float(v) for v in hist.to_numpy()],
        diagnostics=mapping.diagnostics(fit.history, extra, has_regimes, set(fit.params) | set(res.params or {})),
        warnings=warnings,
        runtime_ms=(time.perf_counter() - t0) * 1000.0,
        seed=req.seed,
        **optional,
    )
