import { fireEvent, screen } from '@testing-library/react'
import type { SimResult } from '../../src/api/client'

export interface FixtureOpts {
  run_id?: string
  is_sample?: boolean
  warnings?: string[]
  engine?: string
  params?: Record<string, unknown>
  request?: Record<string, unknown>
  paths?: number[][]
  S0?: number
  /** Replace any field of the result. */
  extra?: Record<string, unknown>
}

export const DATES = ['2025-01-01', '2025-01-02', '2025-01-03', '2025-01-06', '2025-01-07']

const col = (a: number, b: number) => DATES.map((_, i) => a + ((b - a) * i) / (DATES.length - 1))

/** A small but complete SimResult: 4 steps, 7 quantile columns, a 3 bin histogram, two display paths. */
export function fixture(o: FixtureOpts = {}): SimResult {
  const S0 = o.S0 ?? 100
  const paths = o.paths ?? [col(S0, 112), col(S0, 94)]
  return {
    run_id: o.run_id ?? 'run-1',
    request: { data: { symbol: 'SPY', source: 'auto' }, engine: o.engine ?? 'gbm', ...(o.request ?? {}) },
    data: {
      symbol: 'SPY', asset_class: 'equity', source: 'yfinance', is_sample: o.is_sample ?? false,
      first: '2015-01-01', last: '2025-01-01', n_bars: 2516, periods_per_year: 252, warnings: [],
    },
    engine: o.engine ?? 'gbm', S0, horizon_days: DATES.length - 1, n_paths: 10000,
    future_dates: DATES,
    quantiles: {
      p01: col(S0, S0 * 0.8), p05: col(S0, S0 * 0.88), p25: col(S0, S0 * 0.96), p50: col(S0, S0 * 1.04),
      p75: col(S0, S0 * 1.1), p95: col(S0, S0 * 1.2), p99: col(S0, S0 * 1.3),
    },
    display_paths: paths,
    terminal_hist: { bin_edges: [80, 100, 120, 140], counts: [300, 500, 200] },
    terminal_kde: { x: [], y: [] },
    stats: {
      mean_terminal: 104, median_terminal: 104, std_terminal: 9,
      expected_return: 0.0834, var95: 0.1234, cvar95: 0.2, var99: 0.3, cvar99: 0.4, p_up: 0.5678,
      p_touch_target: null, p_touch_stop: null,
      max_drawdown_quantiles: { p05: 0.05, p50: 0.1, p95: 0.4 },
    },
    convergence: [], params: o.params ?? {}, history_dates: [], history_close: [],
    warnings: o.warnings ?? [], runtime_ms: 123.4, seed: 42,
    ...(o.extra ?? {}),
  } as unknown as SimResult
}

export const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))

export const ENGINE_LIST = [
  { name: 'gbm', available: true, param_keys: ['mu', 'sigma'], supports_antithetic: true, supports_qmc: true, multi_asset: false, description: 'Geometric Brownian motion' },
  { name: 'heston', available: true, param_keys: ['kappa', 'theta', 'corr_matrix'], supports_antithetic: true, supports_qmc: false, multi_asset: false, description: 'Stochastic variance' },
  { name: 'copula', available: true, param_keys: [], supports_antithetic: false, supports_qmc: false, multi_asset: true, description: 'Multi-asset copula' },
  { name: 'nig', available: false, param_keys: [], supports_antithetic: false, supports_qmc: false, multi_asset: false, description: 'NIG' },
]

/** The baseline body of docs/verify/wave13-baseline.json `ui.requests[0].request_body` (Wave 12, recorded from the real UI). */
export const BASELINE_BODY = {
  antithetic: false,
  data: { source: 'auto', symbol: 'SPY' },
  display_paths: 300,
  engine: 'gbm',
  horizon_days: 252,
  n_paths: 10000,
  qmc: false,
  seed: 42,
}

/** Opens the form's Advanced block (engine, drift and volatility, seed, dates ...) when it is closed. */
export function openAdvanced() {
  const b = screen.getByRole('button', { name: /^Advanced/ })
  if (b.getAttribute('aria-expanded') !== 'true') fireEvent.click(b)
}
