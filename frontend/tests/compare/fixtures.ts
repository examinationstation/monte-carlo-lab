import type { Forecast, SimResult } from '../../src/api/client'

/** Hand-built, backend-shaped SimResult (only the fields the views read are meaningful). */
export function makeSim(over: Partial<Record<string, unknown>> = {}, engine = 'gbm'): SimResult {
  const dates = ['2024-01-02', '2024-01-03', '2024-01-04']
  const up = (k: number) => [100, 100 + k, 100 + 2 * k]
  const base = {
    run_id: `r-${engine}`,
    request: { data: { symbol: 'SPY' }, engine, horizon_days: 2, n_paths: 1000, seed: 42, target: null, stop: null },
    data: { symbol: 'SPY', asset_class: 'equity', source: 'sample', is_sample: false, first: '2020-01-01', last: '2024-01-02' },
    engine,
    S0: 100,
    horizon_days: 2,
    n_paths: 1000,
    future_dates: dates,
    quantiles: { p01: up(-3), p05: up(-2), p25: up(-1), p50: up(0.5), p75: up(1), p95: up(2), p99: up(3) },
    display_paths: [[100, 101, 102], [100, 99, 101]],
    terminal_hist: { bin_edges: [80, 90, 100, 110, 120], counts: [100, 400, 400, 100] },
    terminal_kde: { x: [80, 100, 120], y: [0.005, 0.03, 0.005] },
    stats: {
      mean_terminal: 100, median_terminal: 100, std_terminal: 10, expected_return: 0,
      var95: 0.2, cvar95: 0.2, var99: 0.2, cvar99: 0.2, p_up: 0.5,
      p_touch_target: null, p_touch_stop: null, max_drawdown_quantiles: { p05: 0.01, p50: 0.05, p95: 0.2 },
    },
    convergence: [], params: {}, history_dates: [], history_close: [], diagnostics: {}, warnings: [], runtime_ms: 5, seed: 42,
  }
  return { ...base, ...over } as unknown as SimResult
}

export function makeForecast(scores: Partial<Record<string, unknown>>[]): Forecast {
  return {
    run_id: 'f1',
    request: {},
    data: {},
    actual_dates: [],
    actual: [],
    holdout_start: '2023-01-02',
    series: [],
    scores: scores.map((s) => ({
      n_origins: 12, crps: 0.03, coverage90: 0.9, pit_hist: [1, 2, 1, 1, 2, 1, 1, 2, 1, 1],
      dm_pvalue: null, beats_random_walk: null, ...s,
    })),
    warnings: ['few origins'],
    runtime_ms: 10,
  } as unknown as Forecast
}
