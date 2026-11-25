import type { BacktestResult } from '../../src/api/client'

/** Catalogue fixtures shaped like the real GET /backtest/strategies, /modes and /scenarios JSON. */
export const STRATEGIES = [
  { name: 'buy_hold', description: '', defaults: {}, space: {}, uses_short: false },
  { name: 'sma_cross', description: 'Long when SMA(fast) > SMA(slow) of adj_close, else flat.', defaults: { fast: 50, slow: 200 }, space: { fast: [10, 20, 50] }, uses_short: false },
  { name: 'rsi_mr', description: 'RSI mean reversion', defaults: { period: 14, lower: 30.0, upper: 70.0, exit: 50.0 }, space: {}, uses_short: true },
  { name: 'bollinger', description: "mode 'breakout': long when close > mid + k*sd.", defaults: { period: 20, k: 2.0, mode: 'breakout' }, space: {}, uses_short: false },
]

const gridSchema = { additionalProperties: { items: {}, type: 'array' }, default: {}, description: 'Configs to choose from on each train set ({} = strategy.space).', type: 'object' }
export const MODES = [
  { name: 'split', description: 'Single train/test split. Least trustworthy: one lucky split proves nothing.', params: { train_fraction: 0.7 }, schema: { properties: { train_fraction: { default: 0.7, exclusiveMaximum: 0.95, exclusiveMinimum: 0.1, type: 'number' } } } },
  {
    name: 'walk_forward', description: 'Re-select parameters on each train window.',
    params: { param_grid: {}, select_metric: 'sharpe', scheme: 'rolling', train_bars: 504, test_bars: 63, refit_every: 63 },
    schema: { properties: { param_grid: gridSchema, select_metric: { enum: ['sharpe', 'sortino', 'calmar'], type: 'string' }, scheme: { enum: ['anchored', 'rolling'], type: 'string' }, train_bars: { minimum: 20, maximum: 20000, type: 'integer' }, test_bars: { minimum: 5, maximum: 5000, type: 'integer' }, refit_every: { description: 'Re-select params every N test bars', minimum: 1, maximum: 5000, type: 'integer' } } },
  },
  { name: 'cpcv', description: 'Combinatorial purged CV.', params: { param_grid: {}, select_metric: 'sharpe', n_groups: 6, n_test_groups: 2, embargo_bars: 5 }, schema: { properties: { n_groups: { minimum: 3, maximum: 16, type: 'integer' } } } },
  { name: 'mc_paths', description: 'Synthetic paths.', params: { engine: 'gbm', n_paths: 200, horizon: 252, fit_bars: 1260, ruin_drawdown: 0.5 }, schema: { properties: { engine: { enum: ['gbm', 'garch', 'hmm'], type: 'string' }, ruin_drawdown: { exclusiveMinimum: 0, exclusiveMaximum: 1, type: 'number' } } } },
  { name: 'permutation', description: 'Null distribution.', params: { n_perm: 500, method: 'block_shuffle_returns', block_len: 20 }, schema: { properties: { method: { enum: ['shuffle_returns', 'block_shuffle_returns'], type: 'string' } } } },
  { name: 'stress', description: 'Stress windows.', params: { scenarios: [] }, schema: { properties: { scenarios: { default: [], items: { type: 'string' }, type: 'array' } } } },
]

export const SCENARIOS = [
  { name: 'gfc_2008', start: '2007-10-09', end: '2009-03-09', asset_class: 'equity', label: 'Global financial crisis bear market (2007-2009)' },
  { name: 'covid_2020', start: '2020-02-19', end: '2020-03-23', asset_class: 'any', label: 'COVID-19 crash (Feb-Mar 2020)' },
]

const dates = Array.from({ length: 12 }, (_, i) => `2024-01-${String(i + 2).padStart(2, '0')}`)
const series = (f: (i: number) => number) => ({ dates, values: dates.map((_, i) => f(i)) })

export function makeResult(over: Partial<BacktestResult> = {}): BacktestResult {
  const base = {
    run_id: 'run-fixture-1',
    schema_version: 2,
    request: { data: { symbol: 'SPY', interval: '1d', source: 'auto' }, strategy: 'sma_cross', mode: 'walk_forward' },
    data: { symbol: 'SPY', asset_class: 'equity', source: 'yahoo', is_sample: false, first: '2024-01-02', last: '2024-01-13', n_bars: 12, periods_per_year: 252, warnings: [] },
    strategy: 'sma_cross',
    mode: 'walk_forward',
    metrics: {
      cagr: 0.12, volatility: 0.15, sharpe: 0.8, sortino: 1.1, calmar: 0.9, max_drawdown: 0.14, max_drawdown_duration_days: 40,
      ulcer_index: 0.05, win_rate: 0.55, profit_factor: 1.4, expectancy: 0.004, turnover: 2.1, exposure: 0.6, n_trades: 12,
      gross_return: 0.2, net_return: 0.18, total_costs: 0.02, beta: 0.7, alpha: 0.03, skew: -0.2, kurtosis: 4.1, n_obs: 1000,
      probabilistic_sharpe: 0.9, deflated_sharpe: 0.6, min_track_record_length: 500, pbo: null, n_trials: 4,
    },
    equity: series((i) => 1 + i * 0.01),
    benchmark_equity: series((i) => 1 + i * 0.008),
    drawdown: series((i) => (i % 3) * 0.01),
    rolling_sharpe: series((i) => 0.5 + i * 0.05),
    monthly_returns: { '2023': { '01': 0.02, '02': -0.015, '12': 0.03 }, '2024': { '01': -0.01 } },
    trades: [
      { date: '2024-01-03', side: 'buy', price: 100, qty: 10 },
      { date: '2024-01-08', side: 'sell', price: 104, qty: 10 },
    ],
    candles: { dates, open: dates.map(() => 100), high: dates.map(() => 105), low: dates.map(() => 95), close: dates.map(() => 102) },
    folds: [],
    sharpe_distribution: [],
    sharpe_distribution_kind: '',
    pbo_logits: [],
    p_value: null,
    ruin_probability: null,
    drawdown_quantiles: {},
    equity_bands: {},
    equity_band_x: [],
    stress: [],
    n_trials_logged: 3,
    warnings: [],
    runtime_ms: 123,
  }
  return { ...base, ...over } as unknown as BacktestResult
}

export function makeFolds(n: number): BacktestResult['folds'] {
  return Array.from({ length: n }, (_, i) => ({
    fold: i,
    train_start: '2020-01-02', train_end: '2022-12-30',
    test_start: '2023-01-03', test_end: '2023-03-31',
    train_ranges: [['2020-01-02', '2021-06-30'], ['2022-01-03', '2022-12-30']] as [string, string][],
    test_groups: [i % 6, (i + 1) % 6],
    params: { fast: 10 + i, slow: 100 },
    sharpe: i === 1 ? null : 0.5,
    net_return: null,
  }))
}

export const cpcvResult = () =>
  makeResult({
    mode: 'cpcv',
    folds: makeFolds(15),
    sharpe_distribution: [0.1, 0.4, 0.5, 0.9, 1.2],
    sharpe_distribution_kind: 'cpcv_paths',
    pbo_logits: [-1.2, -0.3, 0.2, 0.8, 1.4, 2.0],
    metrics: { ...makeResult().metrics, pbo: 0.62, deflated_sharpe: null },
    warnings: ['Deflated Sharpe unavailable: only 1 trial logged.'],
  })

export const permutationResult = () =>
  makeResult({
    mode: 'permutation',
    sharpe_distribution: Array.from({ length: 200 }, (_, i) => -1 + i * 0.01),
    sharpe_distribution_kind: 'permutation_null',
    p_value: 0.034,
  })

export const mcResult = () =>
  makeResult({
    mode: 'mc_paths',
    sharpe_distribution: [0.2, 0.3, 0.6],
    sharpe_distribution_kind: 'mc_paths',
    equity_band_x: [0, 1, 2, 3],
    equity_bands: { p05: [1, 0.9, 0.85, 0.8], p25: [1, 0.95, 0.95, 0.95], p50: [1, 1, 1.02, 1.05], p75: [1, 1.05, 1.1, 1.15], p95: [1, 1.1, 1.2, 1.3] },
    ruin_probability: 0.07,
    drawdown_quantiles: { p05: 0.05, p50: 0.2, p95: 0.45 },
  })

export const stressResult = () =>
  makeResult({
    mode: 'stress',
    stress: [
      { name: 'covid_2020', start: '2020-02-19', end: '2020-03-23', strategy_return: -0.12, benchmark_return: -0.3, max_drawdown: 0.2, n_bars: 24 },
      { name: 'gfc_2008', start: '2007-10-09', end: '2009-03-09', strategy_return: null, benchmark_return: null, max_drawdown: null, n_bars: 0 },
    ],
  })
