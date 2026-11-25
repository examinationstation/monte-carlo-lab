"""Internal contracts shared by data/, engines/, models/, backtest/, metrics/.

FROZEN after Wave 0. Changes only via a dedicated orchestrator task.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable, Literal, Optional, Protocol

import numpy as np
import pandas as pd

AssetClass = Literal["equity", "crypto"]

# Columns every price frame from backend/data must have. Index: tz-aware UTC DatetimeIndex
# (normalised to 00:00 UTC for daily bars), sorted ascending, unique.
# `open`, `high`, `low` and `adj_close` are ALL split/dividend ADJUSTED (OHL scaled by
# adj_close/close) so open-to-open backtest returns are continuous across splits.
# `close` is the SOURCE's close, kept for reference only, and is NOT guaranteed raw:
#   yfinance Close (auto_adjust=False) is already SPLIT-adjusted (not dividend-adjusted), and
#   yfinance volume is split-adjusted too; twelvedata/ccxt close == adj_close.
# So adj_close/close carries only dividends for yfinance. Never use `close` to undo splits.
# For ADV/impact costs use volume * adj_close (both split-consistent).
PRICE_COLUMNS = ("open", "high", "low", "close", "adj_close", "volume")

QUANTILE_LEVELS = (0.01, 0.05, 0.25, 0.50, 0.75, 0.95, 0.99)
# Every Model.predict must return at least these quantile keys.
FORECAST_QUANTILES = (0.05, 0.25, 0.50, 0.75, 0.95)


def periods_per_year(asset_class: AssetClass) -> int:
    if asset_class == "crypto":
        return 365
    if asset_class == "equity":
        return 252
    raise ValueError(f"unknown asset_class {asset_class!r}")


def log_returns(prices: pd.Series) -> pd.Series:
    """Daily log returns of a price series, first NaN dropped. Rejects non-positive/non-finite."""
    p = prices.astype(float)
    if not np.isfinite(p).all() or (p <= 0).any():
        raise ValueError("prices must be finite and > 0 to take log returns")
    return np.log(p).diff().dropna()


def ppy_of(returns: pd.Series | pd.DataFrame) -> int:
    """Periods per year for annualising inside Engine.fit (rev 3.1). The service stamps
    returns.attrs["periods_per_year"] (252 equity/mixed, 365 crypto) before calling fit."""
    return int(getattr(returns, "attrs", {}).get("periods_per_year", 252))


# Progress callback for long jobs: (pct 0..100, stage label). Engines/models/backtests accept
# `progress: ProgressFn | None = None` and call it at most ~50 times per run.
ProgressFn = Callable[[float, str], None]


# --------------------------------------------------------------------------- data
@dataclass
class PriceData:
    symbol: str
    asset_class: AssetClass
    source: str                 # "yfinance" | "twelvedata" | "ccxt" | "sample"
    frame: pd.DataFrame         # columns PRICE_COLUMNS, UTC DatetimeIndex
    is_sample: bool = False     # True -> UI must show SAMPLE badge
    warnings: list[str] = field(default_factory=list)


# --------------------------------------------------------------------------- engines
# Contract rev 3 (Wave 2a). Engines: fit() -> FitResult; the service applies user overrides
# to FitResult.params (keys must be in param_keys, checked BEFORE fit); simulate(fit, ...).
@dataclass
class FitResult:
    """Output of Engine.fit.

    params:  JSON-safe dict, DAILY units. The user-overridable subset is `param_keys`; other
             keys are allowed (fitted extras shown in the UI, e.g. "n_obs", "persistence").
    state:   opaque, NOT serialised (residuals, fitted arch/hmm objects, cholesky, ...).
             simulate() must work from params alone when state is None AND from params+state.
             If a user override invalidates state (e.g. new GARCH alpha), simulate uses params.
    history: JSON-safe extras describing the FIT on history, surfaced in SimResult.diagnostics
             (e.g. hmm: {"history_states": [...], "state_means": [...], "transition_matrix": ...}).
    warnings: e.g. "Feller condition violated", "GARCH did not converge".
    """
    params: dict[str, Any]
    state: Any = None
    history: dict[str, Any] = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)


@dataclass
class EngineResult:
    """Raw engine output.

    paths: float32, shape (n_paths, horizon+1), paths[:, 0] == S0 (single asset), or
           (n_assets, n_paths, horizon+1) for multi-asset engines (copula); then
           `asset_names` is set and paths[0] is the PRIMARY symbol.
    extra keys (documented, all optional; service maps them to SimResult):
      "variance_paths"  (n_paths, horizon+1) float32  DAILY variance  heston / garch family / fhs
      "regime_paths"    (n_paths, horizon+1) int8     hmm (state ids sorted by mean return asc)
      "jump_counts"     (n_paths,) int32               merton
      "portfolio_paths" (n_paths, horizon+1) float32   copula (value of 1.0 invested at t0, weights in params)
      "sim_correlation" (n_assets, n_assets) float      copula: realised corr of simulated log returns
    """
    paths: np.ndarray
    params: dict[str, Any]              # parameters actually used (daily units)
    warnings: list[str] = field(default_factory=list)
    extra: dict[str, Any] = field(default_factory=dict)
    asset_names: list[str] | None = None


class Engine(Protocol):
    name: str
    param_keys: frozenset[str]          # keys accepted in engine_params; others -> ValueError
    supports_antithetic: bool           # service returns 422 if requested and False
    supports_qmc: bool
    multi_asset: bool                   # True => fit gets a DataFrame, S0 an array
    min_obs: int                        # fewer daily returns -> ValueError("need >= N returns")
    # rev 3.1: optional, default False. True for history-based engines (bootstrap, fhs):
    # simulate(state=None) must raise ValueError("<engine> requires the fitted history ...").
    needs_state: bool

    def fit(self, returns: pd.Series | pd.DataFrame) -> FitResult:
        """Estimate from DAILY LOG returns (decimals, NOT percent). DataFrame (one column per
        asset, primary first) only for multi_asset engines."""

    def simulate(
        self,
        fit: FitResult,
        S0: float | np.ndarray,
        horizon: int,
        n_paths: int,
        seed: int,
        antithetic: bool = False,
        qmc: bool = False,
        progress: ProgressFn | None = None,
    ) -> EngineResult:
        """All randomness via engines.rng.Streams(seed) named streams. Must raise ValueError
        (with a units hint where relevant) on invalid params. Peak memory <= ~1 GB at the
        API cell limit: generate in path-chunks."""


# --------------------------------------------------------------------------- models
# Contract rev 4 (Wave 3).
#
# TARGET (every model, every metric): the CUMULATIVE LOG RETURN of adj_close from the origin
# close to k steps later, y_k = log(adj_close[t+k] / adj_close[t]), k = 1..horizon, where t is
# the LAST row of the frame passed to fit(). Steps are the asset's own trading rows.
#
# Every model returns SAMPLES of the joint path (n_samples, horizon). All probabilistic metrics
# (CRPS, PIT, coverage, pinball) are computed from samples by metrics/forecast.py, the same way
# for every model, so models are compared on equal terms. Quantiles/point are derived from the
# samples by the model (or exactly, if it has a closed form) and must be consistent with them.
FORECAST_GRID = tuple(round(q / 100, 2) for q in range(1, 100))   # 0.01..0.99 for PIT/pinball
DEFAULT_N_SAMPLES = 1000


@dataclass
class ForecastOut:
    model: str
    point: np.ndarray                    # (horizon,) point forecast of y_k (median or mean; say which in notes)
    # Keys are the EXACT floats in FORECAST_QUANTILES (use those constants, never literals).
    quantiles: dict[float, np.ndarray]   # level -> (horizon,)
    samples: np.ndarray                  # REQUIRED (n_samples, horizon) float64 cumulative log returns
    warnings: list[str] = field(default_factory=list)
    notes: dict[str, Any] = field(default_factory=dict)   # JSON-safe (e.g. arima order, feature list)


class Model(Protocol):
    name: str
    min_obs: int                         # fewer rows -> ValueError("need >= N observations")
    uses_features: bool                  # True => calls models.features.build_features(frame)

    def fit(self, frame: pd.DataFrame, ppy: int) -> "Model":
        """`frame` is a price frame (PRICE_COLUMNS, UTC index) ending at the ORIGIN (inclusive).
        The model must use ONLY these rows (no global state, no peeking). `ppy` = periods per
        year (252 equity, 365 crypto), passed explicitly. Deterministic given its seed."""

    def predict(self, horizon: int, n_samples: int, seed: int) -> ForecastOut:
        """Samples via np.random.default_rng(seed). Must raise ValueError if called before fit."""


@dataclass
class OriginRecord:
    """One rolling-origin evaluation point, persisted for DM tests, conformal calibration, PIT."""
    model: str
    origin: pd.Timestamp                 # date of the origin close
    actual: np.ndarray                   # (horizon,) realised y_k (NaN where beyond data end)
    point: np.ndarray                    # (horizon,)
    quantiles: dict[float, np.ndarray]   # FORECAST_QUANTILES
    samples: np.ndarray                  # (n_keep, horizon) subsample kept for CRPS/PIT (n_keep <= 500)
    fit_seconds: float = 0.0
    warnings: list[str] = field(default_factory=list)


# --------------------------------------------------------------------------- strategies
# Contract rev 5 (Wave 4). Timing (core.align): target position p[t] is DECIDED with data up to
# and including the CLOSE of bar t, EXECUTED at the OPEN of bar t+1, and held open[t+1]->open[t+2].
# So the per-bar P&L at row t, held[t] * r_oo[t], uses information up to open[t+1].
#
# LABEL_SPAN: the number of bars after a decision row whose prices its P&L depends on
# (decision at close t -> realised at open t+2). Purged k-fold / CPCV remove a training row j
# when [j, j + LABEL_SPAN] intersects a test block, and embargo `embargo` rows after each block.
LABEL_SPAN = 2


class Strategy(Protocol):
    """Plugin API. Register with backtest.strategies.registry; user plugins live in
    backend/strategies_user/*.py and expose `STRATEGY = MyStrategy()`."""
    name: str
    defaults: dict[str, Any]             # every accepted param with its default (unknown key -> ValueError)
    space: dict[str, list[Any]]          # default optimiser grid (param -> values)
    uses_short: bool                     # True if it can emit negative targets

    def warmup(self, params: dict[str, Any]) -> int:
        """Rows needed before the first non-zero target (indicator lookback)."""

    def positions(self, frame: pd.DataFrame, params: dict[str, Any], ppy: int) -> pd.Series:
        """Target position in [-1, 1] per row, indexed like `frame` (NaN -> flat).
        CAUSAL: positions(frame.iloc[:t+1])[t] == positions(frame)[t] for every t, bit for bit.
        Enforced by tests/strategy_conformance.py (poison every row after t). Never shift."""


StrategyFn = Callable[[pd.DataFrame, dict[str, Any]], pd.Series]   # deprecated alias; use Strategy


@dataclass
class CostModel:
    """All costs are charged as a fraction of equity on the bar where they occur.
    Per-trade: (commission + slippage + spread/2) bps * |delta position|
               + impact_coef bps * |delta position| * sqrt(|delta position| * notional / ADV)
               (ADV in currency = causal 20-row mean of volume * adj_close)
               (impact is 0 when volume is missing/zero or impact_coef == 0).
    Holding:   borrow_bps_annual / ppy per bar on short exposure; funding_bps_daily per bar on
               |exposure| for crypto (ignored for equity)."""
    commission_bps: float = 1.0
    slippage_bps: float = 2.0
    spread_bps: float = 1.0
    impact_coef: float = 0.0        # bps per (trade_value / ADV) ** 0.5
    borrow_bps_annual: float = 0.0  # shorts
    funding_bps_daily: float = 0.0  # crypto perps
    notional: float = 100_000.0     # account size in currency units; trade_value = |dpos| * notional (impact only)


@dataclass
class BacktestOut:
    """One strategy run over one frame. All Series share `frame.index`."""
    equity: pd.Series               # starts at 1.0 BEFORE the first bar: equity = cumprod(1 + returns)
    returns: pd.Series              # net per-bar simple returns
    gross_returns: pd.Series        # before costs
    costs: pd.Series                # per-bar cost as a fraction of equity (>= 0)
    positions: pd.Series            # HELD (executed) position per bar = next_bar(target)
    target: pd.Series               # decided target per bar (before the shift)
    trades: pd.DataFrame            # columns: time, side ("buy"/"sell"), qty (|delta pos|), price (open), cost
    n_nan_opens: int = 0            # bars whose open-to-open return was undefined (treated as flat)
    meta: dict[str, Any] = field(default_factory=dict)


@dataclass
class Fold:
    """One train/test split, as integer ROW positions into the frame (may be disjoint unions)."""
    fold: int
    train_idx: np.ndarray           # int64, sorted, purged + embargoed
    test_idx: np.ndarray            # int64, sorted
    test_groups: tuple[int, ...] = ()   # CPCV group ids in the test set (empty otherwise)
    params: dict[str, Any] = field(default_factory=dict)   # config selected on train (modes fill it)


@dataclass
class TrialMatrix:
    """Per-bar net returns of every configuration tried (columns), for PBO (CSCV) and DSR.
    Every parameter sweep (optimise, CV param selection) produces one; it is persisted next to
    the run (like forecast origins) so PBO/DSR are reproducible."""
    returns: pd.DataFrame           # (T, n_trials) net simple returns, index = bars
    params: list[dict[str, Any]]    # len n_trials, column order


@dataclass
class ModeResult:
    """What backtest.modes.run_mode returns; api/services/backtest.py maps it to BacktestResult."""
    main: BacktestOut                                   # the headline run (OOS-stitched for CV modes)
    folds: list[Fold] = field(default_factory=list)
    fold_sharpes: list[Optional[float]] = field(default_factory=list)
    sharpe_distribution: list[float] = field(default_factory=list)   # CPCV path Sharpes, MC/bootstrap Sharpes
    sharpe_distribution_kind: str = ""   # "", "cpcv_paths", "mc_paths", "bootstrap", "permutation_null"
    trials: Optional[TrialMatrix] = None
    p_value: Optional[float] = None                     # permutation
    ruin_probability: Optional[float] = None            # bootstrap / mc_paths
    drawdown_quantiles: dict[str, float] = field(default_factory=dict)
    equity_bands: dict[str, np.ndarray] = field(default_factory=dict)   # "p05".."p95" -> (T,) for MC/bootstrap
    stress: list[dict[str, Any]] = field(default_factory=list)          # stress windows (see schemas.StressWindow)
    warnings: list[str] = field(default_factory=list)
