/**
 * The Wave 10 word dictionary: ids from the API become full, plain words. No visible text may contain an
 * underscore, a hyphen between letters, an en or em dash, or a spaced hyphen (the words e2e spec enforces it).
 *
 * Views import from here and delete their local label maps. Unknown ids fall back to `plainWords`.
 * Tickers are data and keep their shape (BRK-B, BTC-USD).
 */

/** What to show where a value is missing (never an em dash). */
export const MISSING = 'Not available'

/** True minus sign (U+2212). */
export const MINUS = '−'

// ---------------------------------------------------------------------------------------------------------------
// Sanitiser
// ---------------------------------------------------------------------------------------------------------------

/** A ticker the user typed: kept as written. */
const TICKER = /\b[A-Z]{1,5}[-.][A-Z]{1,4}\b/g

const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** An ISO date, optionally with a time part: 2026-11-25 or 2026-11-25T14:03:00Z. */
const ISO_DATE = /\b(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+−-]\d{2}:?\d{2})?)?\b/g

const isIdLike = (s: string) => /^[a-z0-9]+(?:[_-][a-z0-9]+)*$/.test(s)

function isoToLong(y: string, m: string, d: string): string {
  const mi = Number(m) - 1
  if (mi < 0 || mi > 11) return `${y} ${m} ${d}`
  return `${Number(d)} ${MONTHS_LONG[mi]} ${y}`
}

/**
 * Sanitise any text for display:
 *  - underscores and hyphens between letters or digits become spaces ("walk_forward" gives "walk forward");
 *  - en and em dashes and a spaced hyphen become a comma, or "to" between two numbers;
 *  - ISO dates become long dates ("2026-11-25" gives "25 November 2026");
 *  - a hyphen used as a minus sign before a number becomes a true minus sign;
 *  - tickers (BRK-B, BTC-USD) and numbers are kept.
 * A bare lower case id ("walk_forward") also gets a capital first letter.
 */
export function plainWords(input: string | null | undefined, capitalise = true): string {
  if (input == null) return ''
  let s = String(input)
  if (s === '') return s
  const idLike = isIdLike(s)

  // Protect tickers while the rest is rewritten.
  const held: string[] = []
  s = s.replace(TICKER, (t) => {
    held.push(t)
    return `\u0000${held.length - 1}\u0000`
  })

  s = s.replace(ISO_DATE, (_m, y: string, mo: string, d: string) => isoToLong(y, mo, d))
  // Ranges of numbers or money: "$618 - $951", "10 – 20" read "to".
  if (!idLike) s = s.replace(/([\d%)])\s*[–—-]\s*(?=[$€£]?\d)/g, (_m, a: string) => `${a} to `)
  // Dashes between words read as a comma.
  s = s.replace(/\s*[–—]\s*/g, ', ')
  s = s.replace(/\s+-\s+/g, ', ')
  s = s.replace(/_/g, ' ')
  // Hyphen inside a word or between a word and a number ("walk-forward", "momentum-12-1", "k-fold").
  s = s.replace(/([A-Za-z0-9])-(?=[A-Za-z0-9])/g, '$1 ')
  // A leading hyphen before a number is a minus sign.
  s = s.replace(/(^|[\s(\[,])-(?=[\d.])/g, `$1${MINUS}`)
  // Anything left (trailing hyphens, doubled marks) becomes a space.
  s = s.replace(/-/g, ' ')
  s = s.replace(/[ \t]{2,}/g, ' ').replace(/ ,/g, ',').trim()

  s = s.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => held[Number(i)])
  return idLike && capitalise ? s.charAt(0).toUpperCase() + s.slice(1) : s
}

/** Title Case for a sanitised id: "walk forward" gives "Walk Forward". */
export function titleCase(s: string): string {
  return plainWords(s)
    .split(' ')
    .map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(' ')
}

/**
 * True when the text contains something the brief forbids: an underscore, a hyphen between letters or digits
 * (tickers like BRK-B are allowed), an en or em dash, or a spaced hyphen. The e2e spec carries a copy of the
 * regexes below (it cannot import from src).
 */
export function hasForbiddenDash(text: string): boolean {
  const t = text.replace(TICKER, '')
  return /_|[–—]|\s-\s|[A-Za-z0-9]-[A-Za-z0-9]/.test(t)
}

// ---------------------------------------------------------------------------------------------------------------
// Dates and numbers
// ---------------------------------------------------------------------------------------------------------------

export type DateStyle = 'long' | 'short'

function toDate(d: Date | string | number): Date | null {
  if (d instanceof Date) return Number.isNaN(d.getTime()) ? null : d
  if (typeof d === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d.trim())
    // A bare date is a calendar day, not an instant: build it in UTC so no time zone can move it.
    if (m) return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12))
  }
  const x = new Date(d)
  return Number.isNaN(x.getTime()) ? null : x
}

/** "25 November 2026" (long) or "25 Nov 2026" (short). An unreadable value is returned as plain words. */
export function fmtDate(d: Date | string | number | null | undefined, style: DateStyle = 'long'): string {
  if (d == null || d === '') return MISSING
  const x = toDate(d)
  if (!x) return plainWords(String(d), false)
  const bare = typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.trim())
  const day = bare ? x.getUTCDate() : x.getDate()
  const mon = bare ? x.getUTCMonth() : x.getMonth()
  const yr = bare ? x.getUTCFullYear() : x.getFullYear()
  return `${day} ${(style === 'long' ? MONTHS_LONG : MONTHS_SHORT)[mon]} ${yr}`
}

/** "25 November 2026 at 14:03" for a timestamp. */
export function fmtDateTime(d: Date | string | number | null | undefined, style: DateStyle = 'long'): string {
  const x = d == null || d === '' ? null : toDate(d)
  if (!x) return d == null || d === '' ? MISSING : plainWords(String(d), false)
  const hh = String(x.getHours()).padStart(2, '0')
  const mm = String(x.getMinutes()).padStart(2, '0')
  return `${fmtDate(x, style)} at ${hh}:${mm}`
}

/** "a to b" for two dates. */
export function fmtRange(a: Date | string | number | null | undefined, b: Date | string | number | null | undefined, style: DateStyle = 'long'): string {
  return `${fmtDate(a, style)} to ${fmtDate(b, style)}`
}

/** Replace a leading hyphen-minus with a true minus sign (works on a formatted string or a number). */
export function minus(n: number | string): string {
  const s = typeof n === 'number' ? (Number.isFinite(n) ? String(n) : MISSING) : n
  return s.replace(/(^|[\s(\[$])-(?=[\d.])/g, `$1${MINUS}`)
}

/** "$618.12 to $951.96". */
export function fmtMoneyRange(lo: string, hi: string): string {
  return `${lo} to ${hi}`
}

// ---------------------------------------------------------------------------------------------------------------
// Dictionaries
// ---------------------------------------------------------------------------------------------------------------

const lookup = (table: Record<string, string>, id: string): string => table[id] ?? titleCase(id)

export const ENGINE_NAMES: Record<string, string> = {
  gbm: 'Geometric Brownian Motion',
  merton: 'Merton Jump Diffusion',
  heston: 'Heston Stochastic Volatility',
  garch: 'GARCH',
  gjr_garch: 'Asymmetric GARCH',
  egarch: 'Exponential GARCH',
  bootstrap_iid: 'Independent Bootstrap',
  bootstrap_block: 'Block Bootstrap',
  fhs: 'Filtered Historical Simulation',
  hmm: 'Hidden Markov Regimes',
  copula: 'Copula for Several Assets',
  vg: 'Variance Gamma',
  nig: 'Normal Inverse Gaussian',
}
/** Display name of a simulation engine id. */
export const engineName = (id: string): string => lookup(ENGINE_NAMES, id)

export const MODEL_NAMES: Record<string, string> = {
  random_walk: 'Random Walk',
  drift: 'Drift',
  hist_mean: 'Historical Mean',
  arima: 'ARIMA',
  ets: 'Exponential Smoothing',
  bayes_drift: 'Bayesian Drift',
  garch_vol: 'GARCH Volatility',
  hybrid_mc: 'Hybrid Monte Carlo',
  quantile_reg: 'Quantile Regression',
  lightgbm: 'Gradient Boosted Trees',
  random_forest: 'Random Forest',
  lstm: 'LSTM Neural Network',
  gru: 'GRU Neural Network',
  tft_lite: 'Compact Temporal Fusion Transformer',
  ensemble: 'Ensemble',
}
/** Display name of a forecast model id. A "mc:gbm" style id is a Monte Carlo engine entered as a model. */
export function modelName(id: string): string {
  if (id.startsWith('mc:')) return `Monte Carlo ${engineName(id.slice(3))}`
  return lookup(MODEL_NAMES, id)
}

export const STRATEGY_NAMES: Record<string, string> = {
  buy_hold: 'Buy and Hold',
  sma_cross: 'Moving Average Crossover',
  ema_cross: 'Exponential Moving Average Crossover',
  rsi_mr: 'Relative Strength Mean Reversion',
  bollinger: 'Bollinger Bands',
  momentum_12_1: 'Twelve Month Momentum',
  vol_target: 'Volatility Target',
  mc_signal: 'Monte Carlo Signal',
}
export const strategyName = (id: string): string => lookup(STRATEGY_NAMES, id)

export const MODE_NAMES: Record<string, string> = {
  split: 'Train and Test Split',
  walk_forward: 'Walk Forward',
  purged_kfold: 'Purged Cross Validation',
  cpcv: 'Combinatorial Purged Cross Validation',
  mc_paths: 'Monte Carlo Paths',
  trade_bootstrap: 'Trade Bootstrap',
  permutation: 'Permutation Test',
  stress: 'Stress Windows',
  event: 'Event Engine',
}
/** Display name of a backtest mode id. */
export const modeName = (id: string): string => lookup(MODE_NAMES, id)

export const SIZING_NAMES: Record<string, string> = { fixed: 'Fixed', kelly: 'Kelly', half_kelly: 'Half Kelly', vol_target: 'Volatility Target' }
export const sizingName = (id: string): string => lookup(SIZING_NAMES, id)

export const METHOD_NAMES: Record<string, string> = { grid: 'Grid Search', random: 'Random Search', optuna: 'Adaptive Search' }
/** Optimiser search method. */
export const methodName = (id: string): string => lookup(METHOD_NAMES, id)

export const OBJECTIVE_NAMES: Record<string, string> = {
  sharpe: 'Sharpe Ratio', sortino: 'Sortino Ratio', calmar: 'Calmar Ratio', cagr: 'Compound Annual Growth Rate', deflated_sharpe: 'Deflated Sharpe Ratio',
}
export const objectiveName = (id: string): string => lookup(OBJECTIVE_NAMES, id)

export const ASSET_CLASS_NAMES: Record<string, string> = { equity: 'Equity', crypto: 'Crypto' }
export const assetClassName = (id: string): string => lookup(ASSET_CLASS_NAMES, id)

export const COPULA_NAMES: Record<string, string> = { gaussian: 'Gaussian', student_t: 'Student T' }
export const copulaFamilyName = (id: string): string => lookup(COPULA_NAMES, id)

export const METRIC_NAMES: Record<string, string> = {
  cagr: 'Compound Annual Growth Rate',
  net_return: 'Net Return',
  gross_return: 'Gross Return',
  total_costs: 'Total Costs',
  alpha: 'Alpha',
  beta: 'Beta',
  volatility: 'Volatility',
  sharpe: 'Sharpe Ratio',
  sortino: 'Sortino Ratio',
  calmar: 'Calmar Ratio',
  max_drawdown: 'Maximum Drawdown',
  max_dd_duration: 'Longest Drawdown in Days',
  ulcer_index: 'Ulcer Index',
  skew: 'Skewness',
  kurtosis: 'Kurtosis',
  trades: 'Number of Trades',
  win_rate: 'Win Rate',
  profit_factor: 'Profit Factor',
  expectancy: 'Expectancy',
  turnover: 'Turnover',
  exposure: 'Exposure',
  psr: 'Probabilistic Sharpe Ratio',
  deflated_sharpe: 'Deflated Sharpe Ratio',
  dsr: 'Deflated Sharpe Ratio',
  min_trl: 'Minimum Track Record Length',
  pbo: 'Probability of Backtest Overfitting',
  n_obs: 'Number of Observations',
  ruin: 'Chance of Ruin',
  // forecast scores
  crps: 'Continuous Ranked Probability Score',
  pinball: 'Pinball Loss',
  rmse: 'Root Mean Squared Error',
  mae: 'Mean Absolute Error',
  mape: 'Mean Absolute Percentage Error',
  coverage50: 'Coverage of the 50 Percent Band',
  coverage90: 'Coverage of the 90 Percent Band',
  winkler90: 'Winkler Score of the 90 Percent Band',
  directional_accuracy: 'Directional Accuracy',
  dm_stat: 'Diebold Mariano Statistic',
  dm_pvalue: 'Diebold Mariano P Value',
  beats_random_walk: 'Beats the Random Walk',
  n_origins: 'Number of Forecast Origins',
  // simulation statistics
  p_up: 'Chance of a Gain',
  var95: 'Value at Risk, 95 Percent',
  cvar95: 'Expected Shortfall, 95 Percent',
  var99: 'Value at Risk, 99 Percent',
  cvar99: 'Expected Shortfall, 99 Percent',
  mean: 'Mean',
  median: 'Median',
  std: 'Standard Deviation',
}
/** Display name of a metric id (backtest, forecast score or simulation statistic). */
export const metricName = (id: string): string => lookup(METRIC_NAMES, id)

export const PARAM_NAMES: Record<string, string> = {
  // simulation engines
  mu: 'Daily Drift', sigma: 'Daily Volatility', lam: 'Jump Frequency', mu_j: 'Mean Jump Size', sigma_j: 'Jump Size Spread',
  kappa: 'Mean Reversion Speed', theta: 'Long Run Variance', xi: 'Volatility of Volatility', rho: 'Price and Volatility Correlation',
  v0: 'Starting Variance', omega: 'Variance Floor', alpha: 'Shock Reaction', beta: 'Persistence', gamma: 'Asymmetry', nu: 'Tail Thickness',
  delta: 'Scale', mu_adjust: 'Drift Adjustment', window: 'History Window', block_length: 'Average Block Length', means: 'Mean per Regime',
  vols: 'Volatility per Regime', transition_matrix: 'Switching Odds', correlation: 'Asset Correlations', df: 'Tail Dependence',
  family: 'Copula Family', weights: 'Portfolio Weights',
  // strategies and the optimiser
  fast: 'Fast Window', slow: 'Slow Window', period: 'Period', lookback: 'Lookback Days', lower: 'Lower Level', upper: 'Upper Level',
  num_std: 'Band Width in Standard Deviations', width: 'Band Width', target_vol: 'Target Volatility', entry: 'Entry Level', exit: 'Exit Level',
  skip: 'Days Skipped', n_paths: 'Number of Paths', horizon: 'Horizon in Days', threshold: 'Threshold', refit_every: 'Refit Every',
  // requests
  n_trials: 'Number of Trials', seed: 'Random Seed', horizon_days: 'Horizon in Days', display_paths: 'Paths Shown', risk_free: 'Risk Free Rate',
  commission: 'Commission', slippage: 'Slippage', spread: 'Spread', impact: 'Market Impact', borrow: 'Borrow Cost', funding: 'Funding Cost',
  adj_close: 'Adjusted Close', open: 'Open', high: 'High', low: 'Low', close: 'Close', volume: 'Volume',
}
/** Display name of a parameter or request field id. */
export const paramName = (id: string): string => lookup(PARAM_NAMES, id)

export const RUN_KIND_NAMES: Record<string, string> = { simulate: 'Simulation', forecast: 'Forecast', backtest: 'Backtest', optimise: 'Optimisation' }
export const runKindName = (id: string): string => lookup(RUN_KIND_NAMES, id)

export const RUN_STATUS_NAMES: Record<string, string> = { queued: 'Queued', running: 'Running', done: 'Done', error: 'Error', cancelled: 'Cancelled' }
export const runStatusName = (id: string): string => lookup(RUN_STATUS_NAMES, id)

export const SOURCE_NAMES: Record<string, string> = {
  auto: 'Automatic', yfinance: 'Yahoo Finance', twelvedata: 'Twelve Data', ccxt: 'Crypto Exchange', sample: 'Sample Data',
}
/** Data source. "Sample Data" is the SAMPLE badge's meaning. */
export const sourceName = (id: string): string => lookup(SOURCE_NAMES, id)

/** Plain words for a jargon abbreviation on a label. */
export const ABBREVIATIONS: Record<string, string> = {
  VaR: 'Value at Risk',
  CVaR: 'Expected Shortfall',
  OOS: 'out of sample',
  DSR: 'Deflated Sharpe Ratio',
  PBO: 'Probability of Backtest Overfitting',
  PSR: 'Probabilistic Sharpe Ratio',
  'P(up)': 'Chance of a gain',
  QMC: 'Quasi Monte Carlo',
  CPCV: 'Combinatorial Purged Cross Validation',
}

/** Spell out the jargon abbreviations above inside free text (whole words only), e.g. repository docs in the Console. */
export function expandAbbreviations(text: string): string {
  return text.replace(/\b(CVaR|VaR|OOS|DSR|PBO|PSR|QMC|CPCV)\b/g, (m) => ABBREVIATIONS[m] ?? m)
}
