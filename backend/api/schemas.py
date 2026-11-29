"""Public API contract (Pydantic v2). FROZEN after Wave 0 (rev 2, after verifier review).

Frontend types are generated from the OpenAPI schema built from these models
(`npm run gen:types`). Never hand-write frontend types.

UNIT CONVENTIONS (apply to every field unless its description says otherwise)
  * Prices: adjusted close, in the asset's quote currency.
  * "return" fields: SIMPLE returns as decimals (0.05 = +5%), over the stated window.
  * VaR / CVaR / drawdown: POSITIVE decimals meaning a loss (0.2 = 20% loss).
  * Annualised metrics use DataInfo.periods_per_year (252 equity, 365 crypto)
    and BacktestRequest.risk_free_annual.
  * Non-finite floats in results serialise as null.

Limits: n_paths <= 100_000, horizon_days <= 2520, display_paths <= 500,
  n_paths * horizon_days * n_assets <= 50_000_000 (float32 output ≈ 200 MB; engines must
  chunk so peak memory stays under ~1 GB).
"""
from __future__ import annotations

import re
from datetime import date
from typing import Annotated, Any, Literal, Optional, Union

import pandas as pd
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, field_validator, model_validator

SCHEMA_VERSION = 2
MAX_CELLS = 50_000_000
MAX_SEED = 2**63 - 1
MIN_START = date(1970, 1, 1)
# Equity/ETF tickers (SPY, BRK-B, BRK.B, ^VIX) or crypto pairs (BTC/USD, ETH/USDT).
SYMBOL_RE = re.compile(r"^(\^?[A-Z0-9][A-Z0-9.\-=]{0,14})(/[A-Z0-9]{2,10})?$")

Source = Literal["auto", "yfinance", "twelvedata", "ccxt", "sample"]
EngineName = Literal[
    "gbm", "merton", "heston", "garch", "gjr_garch", "egarch",
    "bootstrap_iid", "bootstrap_block", "fhs", "hmm", "copula", "vg", "nig",
]
ModelName = Literal[
    "random_walk", "drift", "hist_mean", "arima", "ets", "garch_vol",
    "quantile_reg", "lightgbm", "random_forest", "lstm", "gru", "tft_lite",
    "bayes_drift", "ensemble", "hybrid_mc",
]
BacktestMode = Literal[
    "split", "walk_forward", "purged_kfold", "cpcv", "mc_paths",
    "trade_bootstrap", "permutation", "stress", "event",
]
_BuiltinStrategy = Literal[
    "buy_hold", "sma_cross", "ema_cross", "rsi_mr", "bollinger", "momentum_12_1",
    "vol_target", "mc_signal",
]


def _known_strategy(v: str) -> str:
    """A name must be a built-in or a plugin registered in backtest.strategies.registry."""
    from backtest.strategies import registry
    names = registry.names()
    if v not in names:
        raise ValueError(f"unknown strategy {v!r}; known: {names}")
    return v


# Built-ins stay in the OpenAPI enum (anyOf [enum, string]); plugins are accepted by name.
StrategyName = Annotated[Union[_BuiltinStrategy, str], AfterValidator(_known_strategy)]


def normalise_symbol(v: str) -> str:
    s = v.strip().upper()
    if not SYMBOL_RE.match(s):
        raise ValueError(
            f"invalid symbol {v!r}: use a ticker like SPY / BRK-B or a pair like BTC/USD"
        )
    return s


class _Req(BaseModel):
    """Request base: unknown fields and inf/nan rejected."""
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class _Res(BaseModel):
    """Result base: non-finite floats serialise as null instead of breaking JSON."""
    model_config = ConfigDict(extra="forbid", ser_json_inf_nan="null")


# ------------------------------------------------------------------ shared pieces
class DataSpec(_Req):
    symbol: str = Field(..., min_length=1, max_length=26, examples=["SPY", "BTC/USD"])
    start: Optional[date] = Field(None, description="Default: end minus 10 years")
    end: Optional[date] = Field(None, description="Default: today. Must not be in the future")
    interval: Literal["1d"] = "1d"
    source: Source = "auto"

    @field_validator("symbol")
    @classmethod
    def _sym(cls, v: str) -> str:
        return normalise_symbol(v)

    @model_validator(mode="after")
    def _range(self):
        today = date.today()
        if self.end and self.end > today:
            raise ValueError("end is in the future")
        if self.start and self.start < MIN_START:
            raise ValueError(f"start before {MIN_START} is not supported")
        end = self.end or today
        if self.start and self.start >= end:
            raise ValueError("start must be before end")
        return self

    def resolved(self) -> tuple[date, date]:
        """Single place where default dates are resolved."""
        end = self.end or date.today()
        start = self.start or (pd.Timestamp(end) - pd.DateOffset(years=10)).date()  # clamps 29 Feb
        return start, end


class Histogram(_Res):
    bin_edges: list[float]
    counts: list[int]


class Curve(_Res):
    x: list[float]
    y: list[float]


class DataInfo(_Res):
    symbol: str
    asset_class: Literal["equity", "crypto"]
    source: str
    is_sample: bool = Field(..., description="True => UI must show a SAMPLE badge")
    first: date
    last: date
    n_bars: int
    periods_per_year: int
    warnings: list[str] = []


# ------------------------------------------------------------------ simulate
class SimRequest(_Req):
    data: DataSpec
    engine: EngineName = "gbm"
    engine_params: dict[str, Any] = Field(
        {}, description="Overrides of fitted params, DAILY units. Engine validates keys (422 on unknown)."
    )
    horizon_days: int = Field(252, ge=1, le=2520, description="Trading steps ahead")
    n_paths: int = Field(10_000, ge=1, le=100_000)
    seed: int = Field(42, ge=0, le=MAX_SEED)
    antithetic: bool = Field(False, description="Odd n_paths: last path is unpaired")
    qmc: bool = Field(False, description="Sobol; n_paths rounded up to a power of 2 (warning)")
    display_paths: int = Field(300, ge=0, le=500)
    target: Optional[float] = Field(None, gt=0, description="Price level")
    stop: Optional[float] = Field(None, gt=0, description="Price level")
    copula_symbols: list[str] = Field([], max_length=9, description="Extra symbols; engine='copula' only")
    copula_family: Literal["gaussian", "student_t"] = "gaussian"

    @field_validator("copula_symbols")
    @classmethod
    def _cs(cls, v: list[str]) -> list[str]:
        out = [normalise_symbol(s) for s in v]
        if len(set(out)) != len(out):
            raise ValueError("copula_symbols has duplicates")
        return out

    @model_validator(mode="after")
    def _checks(self):
        if self.engine == "copula" and not self.copula_symbols:
            raise ValueError("engine='copula' needs at least one copula_symbols entry")
        if self.engine != "copula" and self.copula_symbols:
            raise ValueError("copula_symbols only applies to engine='copula'")
        if self.qmc and self.antithetic:
            raise ValueError("choose qmc or antithetic, not both")
        n_assets = 1 + len(self.copula_symbols)
        n_sim = self.n_paths
        if self.qmc:  # QMC rounds n_paths up to a power of two (engines/rng.py): cap what runs
            n_sim = 1 << max(self.n_paths - 1, 0).bit_length()
        cells = n_sim * self.horizon_days * n_assets
        if cells > MAX_CELLS:
            note = f" (qmc rounds n_paths up to {n_sim:,})" if n_sim != self.n_paths else ""
            raise ValueError(
                f"n_paths * horizon_days * assets = {cells:,} exceeds {MAX_CELLS:,}{note}; "
                "reduce paths or horizon"
            )
        return self


class RiskStats(_Res):
    mean_terminal: float = Field(..., description="Price level")
    median_terminal: float
    std_terminal: float
    expected_return: float = Field(..., description="mean(S_T/S0 - 1), simple, full horizon")
    var95: float = Field(..., description="Loss fraction of S0 at horizon, positive = loss")
    cvar95: float
    var99: float
    cvar99: float
    p_up: float = Field(..., description="P(S_T > S0)")
    p_touch_target: Optional[float] = Field(None, description="P(path max >= target) at any step")
    p_touch_stop: Optional[float] = Field(None, description="P(path min <= stop) at any step")
    max_drawdown_quantiles: dict[str, float] = Field(
        ..., description='Keys "p05","p50","p95"; positive loss fractions'
    )


class ConvergencePoint(_Res):
    n: int
    mean: float = Field(..., description="Mean terminal price using first n paths")
    std_error: float


class AssetFan(_Res):
    """Per-asset (or portfolio) fan for multi-asset engines. Prices, or portfolio value of
    1.0 invested at t0 for the portfolio."""
    name: str
    S0: float
    quantiles: dict[str, list[float]]
    stats: RiskStats


class SimResult(_Res):
    run_id: str
    schema_version: int = SCHEMA_VERSION
    request: SimRequest
    data: DataInfo
    engine: EngineName
    S0: float
    horizon_days: int
    n_paths: int = Field(..., description="Paths actually simulated (may differ with qmc)")
    future_dates: list[date] = Field(..., description="length horizon_days+1; [0] = last data date")
    quantiles: dict[str, list[float]] = Field(
        ..., description='PRICE LEVELS per step. Keys "p01","p05","p25","p50","p75","p95","p99"'
    )
    display_paths: list[list[float]] = Field(..., description="<=500 price paths, each length horizon_days+1")
    terminal_hist: Histogram
    terminal_kde: Curve = Field(..., description="Empty when n_paths < 2 or zero variance")
    stats: RiskStats
    convergence: list[ConvergencePoint]
    params: dict[str, Any] = Field(..., description="Fitted/used params, daily units")
    history_dates: list[date] = Field([], description="Recent history for context, <= 500 points")
    history_close: list[float] = []
    regimes: Optional[dict[str, Any]] = Field(
        None, description="hmm only: {labels, transition_matrix, history_states, state_means, state_vols, "
                          "regime_share: per-step fraction of paths in each state}"
    )
    variance_quantiles: Optional[dict[str, list[float]]] = Field(
        None, description="Stochastic-vol engines: quantiles per step of ANNUALISED volatility "
                          "(sqrt(daily variance * periods_per_year)), keys p05/p25/p50/p75/p95"
    )
    assets: Optional[list[AssetFan]] = Field(None, description="copula only: every asset incl. primary")
    portfolio: Optional[AssetFan] = Field(None, description="copula only: weighted portfolio")
    correlation: Optional[dict[str, Any]] = Field(
        None, description='copula only: {"names", "input": [[..]], "simulated": [[..]]}'
    )
    diagnostics: dict[str, Any] = Field(
        {}, description="Engine-specific JSON (e.g. feller_ok, persistence, jump stats, block_length)"
    )
    warnings: list[str] = []
    runtime_ms: float
    seed: int


# ------------------------------------------------------------------ forecast
class ForecastRequest(_Req):
    data: DataSpec
    models: list[ModelName] = Field(
        ["random_walk", "drift", "arima", "lightgbm"],
        min_length=1,
        description="random_walk is always added as the baseline if missing",
    )
    engines: list[EngineName] = Field(
        [], max_length=13,
        description="Also score these single-asset MC engines on the same holdout (models.engine_model). "
                    "Their scores/series are named 'mc:<engine>'. Multi-asset engines are rejected (422).")
    horizon_days: int = Field(20, ge=1, le=252)
    holdout_days: int = Field(250, ge=20, le=2000)
    step: int = Field(20, ge=1, le=252, description="Rolling-origin step inside the holdout")
    seed: int = Field(42, ge=0, le=MAX_SEED)
    conformal: bool = True
    n_samples: int = Field(1000, ge=100, le=5000, description="Samples per forecast (CRPS/PIT)")
    max_origins: int = Field(60, ge=1, le=500, description="Cap on rolling origins (cost control)")

    @model_validator(mode="after")
    def _checks(self):
        if len(set(self.models)) != len(self.models):
            raise ValueError("models has duplicates")
        if len(set(self.engines)) != len(self.engines):
            raise ValueError("engines has duplicates")
        if "copula" in self.engines:
            raise ValueError("copula is multi-asset; it can't be scored as a single-asset forecast")
        if self.horizon_days >= self.holdout_days:
            raise ValueError("horizon_days must be smaller than holdout_days")
        if self.step > self.holdout_days - self.horizon_days:
            raise ValueError("step too large: fewer than one forecast origin")
        return self


class ModelScore(_Res):
    """Errors are on CUMULATIVE LOG RETURNS over the horizon (scale-free); mape on price."""
    model: str
    n_origins: int
    rmse: Optional[float]
    mae: Optional[float]
    mape: Optional[float] = Field(None, description="On price level, percent")
    directional_accuracy: Optional[float]
    crps: Optional[float]
    pinball: Optional[float] = Field(None, description="Mean over quantiles 0.05,0.25,0.5,0.75,0.95")
    coverage90: Optional[float]
    coverage50: Optional[float]
    winkler90: Optional[float] = None
    crps_by_horizon: list[float] = []
    beats_random_walk: Optional[bool] = Field(None, description="CRPS lower than random_walk")
    dm_stat: Optional[float] = Field(None, description="Diebold–Mariano vs random_walk, HAC lag h-1")
    dm_pvalue: Optional[float] = None
    pit_values: list[float] = []
    pit_hist: list[int] = Field([], description="10 equal bins of pit_values")
    conformal_applied: bool = False
    conformal_n_applied: int = Field(0, description="Origins actually recalibrated (rest scored raw)")
    conformal_n_records: int = Field(0, description="Origins scored in total")
    warnings: list[str] = []


class ForecastSeries(_Res):
    """Final-origin forecast, converted to PRICE LEVELS."""
    model: str
    train_end: date
    dates: list[date]
    point: list[float]
    lo90: list[float]
    hi90: list[float]
    lo50: list[float]
    hi50: list[float]


class Forecast(_Res):
    run_id: str
    schema_version: int = SCHEMA_VERSION
    request: ForecastRequest
    data: DataInfo
    actual_dates: list[date]
    actual: list[float]
    holdout_start: date
    series: list[ForecastSeries]
    scores: list[ModelScore] = Field(..., description="Sorted by crps ascending, nulls last")
    ensemble_weights: dict[str, float] = {}
    warnings: list[str] = []
    runtime_ms: float


# ------------------------------------------------------------------ backtest
class Costs(_Req):
    """Same fields as core.types.CostModel; convert with CostModel(**costs.model_dump())."""
    commission_bps: float = Field(1.0, ge=0, le=1000)
    slippage_bps: float = Field(2.0, ge=0, le=1000)
    spread_bps: float = Field(1.0, ge=0, le=1000)
    impact_coef: float = Field(0.0, ge=0, le=1000)
    borrow_bps_annual: float = Field(0.0, ge=0, le=10000)
    funding_bps_daily: float = Field(0.0, ge=0, le=1000)
    notional: float = Field(100_000.0, gt=0, le=1e10, description="Account size in currency units (market impact only)")


# Typed per-mode parameters (contract rev 5). Units: ROWS (trading bars of the asset), not
# calendar days. BacktestRequest validates `mode_params` against MODE_PARAMS[mode] (422 on an
# unknown key or bad value) and stores the normalised dict with defaults filled in.
class _ModeP(_Req):
    pass


class _SelectP(_ModeP):
    param_grid: dict[str, list[Any]] = Field(
        {}, description="Configs to choose from on each train set ({} = strategy.space). Every config is a trial.")
    select_metric: Literal["sharpe", "sortino", "calmar"] = "sharpe"

    @field_validator("param_grid")
    @classmethod
    def _cap_grid(cls, grid: dict[str, list[Any]]) -> dict[str, list[Any]]:
        from backtest.modes import MAX_CONFIGS
        out: dict[str, list[Any]] = {}
        size = 1
        for k, vals in grid.items():
            seen, uniq = set(), []
            for v in vals:
                key = repr(v)
                if key not in seen:
                    seen.add(key)
                    uniq.append(v)
            out[k] = uniq
            size *= max(len(uniq), 1)
            if size > MAX_CONFIGS:  # checked as we go so a huge product never builds
                raise ValueError(
                    f"param_grid has more than {MAX_CONFIGS} distinct cells after removing "
                    f"duplicate values; max {MAX_CONFIGS}")
        return out


class SplitParams(_ModeP):
    train_fraction: float = Field(0.7, gt=0.1, lt=0.95)


class WalkForwardParams(_SelectP):
    scheme: Literal["anchored", "rolling"] = "rolling"
    train_bars: int = Field(504, ge=20, le=20_000)
    test_bars: int = Field(63, ge=5, le=5_000)
    refit_every: int = Field(63, ge=1, le=5_000, description="Re-select params every N test bars (<= test_bars)")


class PurgedKFoldParams(_SelectP):
    n_splits: int = Field(5, ge=2, le=20)
    embargo_bars: int = Field(5, ge=0, le=500)


class CPCVParams(_SelectP):
    n_groups: int = Field(6, ge=3, le=16)
    n_test_groups: int = Field(2, ge=1, le=8)
    embargo_bars: int = Field(5, ge=0, le=500)

    @model_validator(mode="after")
    def _k(self):
        if self.n_test_groups >= self.n_groups:
            raise ValueError("n_test_groups must be < n_groups")
        from math import comb
        if comb(self.n_groups, self.n_test_groups) > 500:
            raise ValueError("C(n_groups, n_test_groups) > 500 splits")
        return self


class MCPathsParams(_ModeP):
    engine: EngineName = "gbm"
    n_paths: int = Field(200, ge=10, le=2000)
    horizon: int = Field(252, ge=20, le=2520)
    fit_bars: int = Field(1260, ge=100, le=20_000, description="Rows of history the engine is fitted on")
    ruin_drawdown: float = Field(0.5, gt=0, lt=1, description="Ruin = drawdown at least this deep")


class TradeBootstrapParams(_ModeP):
    method: Literal["trade_shuffle", "block_bootstrap"] = "block_bootstrap"
    n_boot: int = Field(1000, ge=50, le=20_000)
    block_len: int = Field(20, ge=1, le=500)
    ruin_drawdown: float = Field(0.5, gt=0, lt=1, description="Ruin = drawdown at least this deep")


class PermutationParams(_ModeP):
    n_perm: int = Field(500, ge=50, le=20_000)
    method: Literal["shuffle_returns", "block_shuffle_returns"] = "block_shuffle_returns"
    block_len: int = Field(20, ge=1, le=500)


class StressParams(_ModeP):
    scenarios: list[str] = Field(
        [], description="Preset names from GET /backtest/scenarios ([] = all that overlap the data)")


class EventParams(_ModeP):
    pass


MODE_PARAMS: dict[str, type[_ModeP]] = {
    "split": SplitParams, "walk_forward": WalkForwardParams, "purged_kfold": PurgedKFoldParams,
    "cpcv": CPCVParams, "mc_paths": MCPathsParams, "trade_bootstrap": TradeBootstrapParams,
    "permutation": PermutationParams, "stress": StressParams, "event": EventParams,
}


class BacktestRequest(_Req):
    data: DataSpec
    strategy: StrategyName = "sma_cross"
    strategy_params: dict[str, Any] = Field({}, description="Strategy validates keys (422 on unknown)")
    sizing: Literal["fixed", "kelly", "half_kelly", "vol_target"] = "fixed"
    sizing_params: dict[str, float] = Field(
        {}, description="vol_target: target_vol (annual, default 0.15), lookback (default 63); "
                        "kelly/half_kelly: lookback (default 252), cap (default 1.0)")
    mode: BacktestMode = "walk_forward"
    mode_params: dict[str, Any] = Field(
        {}, description="Validated against MODE_PARAMS[mode]; see GET /backtest/modes for defaults. "
                        "Units are rows (trading bars).")

    @model_validator(mode="after")
    def _mode_params(self):
        model = MODE_PARAMS[self.mode]
        try:
            parsed = model.model_validate(self.mode_params)
        except Exception as e:  # pydantic ValidationError -> 422 via ValueError
            raise ValueError(f"mode_params for {self.mode!r}: {e}") from None
        object.__setattr__(self, "mode_params", parsed.model_dump())
        return self
    costs: Costs = Costs()
    allow_short: bool = False
    benchmark: Optional[str] = Field(
        "auto", description='"auto" = SPY for equity, BTC/USD for crypto; null = none'
    )
    risk_free_annual: float = Field(0.0, ge=0, le=0.25)
    seed: int = Field(42, ge=0, le=MAX_SEED)
    n_trials: int = Field(1, ge=1, le=100_000, description="Trials tried so far (deflated Sharpe)")

    @field_validator("benchmark")
    @classmethod
    def _bm(cls, v):
        return v if v in (None, "auto") else normalise_symbol(v)


class Metrics(_Res):
    """Fractions as decimals; drawdowns positive. Optional => undefined (e.g. no trades)."""
    cagr: Optional[float]
    volatility: Optional[float] = Field(None, description="Annualised")
    sharpe: Optional[float] = Field(None, description="Annualised, excess of risk_free_annual")
    sortino: Optional[float]
    calmar: Optional[float]
    max_drawdown: Optional[float]
    max_drawdown_duration_days: Optional[int]
    ulcer_index: Optional[float]
    win_rate: Optional[float]
    profit_factor: Optional[float]
    expectancy: Optional[float] = Field(None, description="Mean net return per trade")
    turnover: Optional[float] = Field(None, description="Annualised one-way turnover")
    exposure: Optional[float] = Field(None, description="Fraction of bars with a position")
    n_trades: int
    gross_return: Optional[float] = Field(None, description="Total return before costs")
    net_return: Optional[float]
    total_costs: Optional[float]
    beta: Optional[float]
    alpha: Optional[float] = Field(None, description="Annualised")
    skew: Optional[float]
    kurtosis: Optional[float] = Field(None, description="Non-excess (normal = 3)")
    n_obs: int
    probabilistic_sharpe: Optional[float] = Field(None, description="PSR vs sharpe_benchmark=0")
    deflated_sharpe: Optional[float]
    min_track_record_length: Optional[float] = Field(None, description="In bars")
    pbo: Optional[float]
    n_trials: int


class FoldResult(_Res):
    fold: int
    train_start: date
    train_end: date
    test_start: date
    test_end: date
    train_ranges: list[tuple[date, date]] = Field(
        [], description="Contiguous train blocks after purge/embargo (disjoint for k-fold/CPCV)")
    test_groups: list[int] = Field([], description="CPCV group ids in the test set")
    params: dict[str, Any] = Field({}, description="Params selected on this fold's train set")
    sharpe: Optional[float]
    net_return: Optional[float]


class StressWindow(_Res):
    name: str
    start: date
    end: date
    strategy_return: Optional[float]
    benchmark_return: Optional[float]
    max_drawdown: Optional[float]
    n_bars: int


class Candles(_Res):
    """OHLC (adjusted) for trade markers; downsampled to <= 5000 bars."""
    dates: list[date]
    open: list[float]
    high: list[float]
    low: list[float]
    close: list[float]


class TimeSeries(_Res):
    dates: list[date]
    values: list[float]


class TradeMark(_Res):
    date: date
    side: Literal["buy", "sell"]
    price: float
    qty: float


class BacktestResult(_Res):
    run_id: str
    schema_version: int = SCHEMA_VERSION
    request: BacktestRequest
    data: DataInfo
    strategy: StrategyName
    mode: BacktestMode
    metrics: Metrics
    equity: TimeSeries = Field(..., description="Starts at 1.0, net of costs")
    benchmark_equity: Optional[TimeSeries] = None
    drawdown: TimeSeries = Field(..., description="Positive loss fractions")
    rolling_sharpe: TimeSeries
    monthly_returns: dict[str, dict[str, float]] = Field(..., description='year -> "01".."12" -> simple return')
    trades: list[TradeMark] = Field(..., description="Capped at 2000 for display")
    candles: Optional[Candles] = None
    folds: list[FoldResult] = []
    sharpe_distribution: list[float] = []
    sharpe_distribution_kind: Literal["", "cpcv_paths", "mc_paths", "bootstrap", "permutation_null"] = Field(
        "", description="What sharpe_distribution holds (annualised Sharpes); '' = empty")
    pbo_logits: list[float] = []
    p_value: Optional[float] = None
    ruin_probability: Optional[float] = None
    drawdown_quantiles: dict[str, float] = {}
    equity_bands: dict[str, list[float]] = Field(
        {}, description='MC/bootstrap equity quantiles "p05".."p95", aligned with equity_band_x')
    equity_band_x: list[int] = Field([], description="Bar offsets (0 = start) for equity_bands")
    stress: list[StressWindow] = []
    n_trials_logged: int = Field(0, description="Trials logged for this symbol+strategy (feeds DSR)")
    warnings: list[str] = []
    runtime_ms: float


# ------------------------------------------------------------------ optimise
class OptimiseRequest(_Req):
    data: DataSpec
    strategy: StrategyName = "sma_cross"
    strategy_params: dict[str, Any] = Field({}, description="Base params for keys not in `space`")
    n_trials: int = Field(1, ge=1, le=100_000, description="Trials tried elsewhere (deflated Sharpe)")
    space: dict[str, list[Any]] = Field(
        ..., min_length=1, max_length=6,
        description="grid: param -> values; random/optuna: param -> [lo, hi]",
    )
    method: Literal["grid", "random", "optuna"] = "grid"
    n_iter: int = Field(50, ge=1, le=2000, description="Ignored for grid")
    objective: Literal["sharpe", "sortino", "calmar", "cagr", "deflated_sharpe"] = "sharpe"
    x_param: Optional[str] = Field(None, description="Heatmap x axis; default first key")
    y_param: Optional[str] = Field(None, description="Heatmap y axis; default second key")
    oos_fraction: float = Field(0.3, ge=0, le=0.7, description="Held-out tail used to score the best params")
    costs: Costs = Costs()
    seed: int = Field(42, ge=0, le=MAX_SEED)

    @model_validator(mode="after")
    def _checks(self):
        size = 1
        for k, vals in self.space.items():
            if not vals:
                raise ValueError(f"space[{k!r}] is empty")
            if self.method != "grid":
                if len(vals) != 2 or not all(isinstance(x, (int, float)) for x in vals) or vals[0] >= vals[1]:
                    raise ValueError(f"space[{k!r}] must be [lo, hi] with lo < hi for {self.method}")
            size *= len(vals)
        if self.method == "grid" and size > 5000:
            raise ValueError(f"grid has {size} cells; max 5000")
        for p in (self.x_param, self.y_param):
            if p is not None and p not in self.space:
                raise ValueError(f"{p!r} not in space")
        return self


class Surface(_Res):
    x_param: str
    y_param: str
    xs: list[float]
    ys: list[float]
    z: list[list[Optional[float]]] = Field(..., description="z[y_index][x_index]")


class OptimiseResult(_Res):
    run_id: str
    schema_version: int = SCHEMA_VERSION
    request: OptimiseRequest
    data: DataInfo
    trials: list[dict[str, Any]] = Field(..., description='Each: {"params": {...}, "value": float|null}')
    best_params: dict[str, Any]
    best_value: Optional[float]
    oos_value: Optional[float] = Field(None, description="Best params scored on the held-out tail")
    surface: Optional[Surface] = None
    plateau_score: Optional[float] = Field(
        None, description="Median of 8-neighbour objective / best (radius 1 cell); null if best <= 0"
    )
    overfit_warning: bool
    deflated_sharpe: Optional[float] = Field(None, description="Best config, deflated by max(request, logged) trials")
    probabilistic_sharpe: Optional[float] = None
    min_track_record_length: Optional[float] = Field(None, description="In bars")
    pbo: Optional[float] = None
    pbo_logits: list[float] = []
    n_trials: int
    n_trials_logged: int = 0
    warnings: list[str] = []
    runtime_ms: float


# ------------------------------------------------------------------ misc
class SymbolHit(_Res):
    symbol: str
    name: str
    asset_class: Literal["equity", "crypto"]
    valid: bool


RunKind = Literal["simulate", "forecast", "backtest", "optimise"]
RunStatus = Literal["queued", "running", "done", "error", "cancelled"]


class RunSummary(_Res):
    run_id: str
    kind: RunKind
    status: RunStatus
    symbol: str
    method: str = Field(..., description="engine / mode / strategy name")
    seed: int
    created_at: str = Field(..., description="ISO 8601 UTC")
    runtime_ms: Optional[float] = None
    request_hash: str
    label: str
    schema_version: int = SCHEMA_VERSION


class RunDiff(_Res):
    a: str
    b: str
    request_changes: dict[str, list[Any]] = Field(..., description="dotted path -> [a_value, b_value]")
    metric_changes: dict[str, list[Optional[float]]] = Field(..., description="metric -> [a, b]")


# ------------------------------------------------------------------ Omega console (dev panel)
class WaveStatus(_Res):
    wave: str
    status: str = Field(..., description="Status cell from docs/PLAN.md (markdown stripped)")
    gate: str


class VerifyReport(_Res):
    name: str = Field(..., description='File stem, e.g. "wave4"')
    modified: str = Field(..., description="ISO 8601 UTC mtime")
    verdict: Optional[str] = Field(None, description="First line mentioning PASS/FAIL, if any")
    markdown: str = Field(..., description="Full report, capped at 200 kB")


class ConsoleInfo(_Res):
    """Read-only view of docs/ (PLAN, verifier reports, clarifications, lessons). Never writes."""
    waves: list[WaveStatus]
    next_step: Optional[str] = Field(None, description='The latest "NEXT:" line in PLAN.md')
    reports: list[VerifyReport] = Field(..., description="docs/verify/*.md, newest first")
    clarifications: str = Field("", description="docs/CLARIFICATIONS.md markdown")
    lessons: str = Field("", description="docs/LESSONS.md markdown")
    decisions: int = Field(0, description="Rows in docs/DECISIONS.md")


class JobAccepted(_Res):
    run_id: str
    status: RunStatus


class Progress(_Res):
    run_id: str
    seq: int
    status: RunStatus
    pct: float = Field(..., ge=0, le=100)
    stage: str
    message: Optional[str] = Field(None, description="Error text when status='error'")
    eta_s: Optional[float] = None
