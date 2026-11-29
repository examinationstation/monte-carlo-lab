import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('plotly.js-dist-min', () => {
  const api = { react: vi.fn(() => Promise.resolve()), purge: vi.fn(), downloadImage: vi.fn(() => Promise.resolve('')), Plots: { resize: vi.fn() } }
  return { default: api, ...api }
})
vi.mock('../../src/views/useEngines', () => ({
  useEngines: () => [{ name: 'gbm', available: true, param_keys: [], supports_antithetic: true, supports_qmc: true, multi_asset: false, description: '' }],
}))

import { api, type SimRequest, type SimResult } from '../../src/api/client'
import { useResultStore } from '../../src/state/resultStore'
import ConvergenceView from '../../src/views/convergence'

const NS = [128, 256, 512, 1024]
function sim(runId: string, symbol: string, req?: Partial<SimRequest>): SimResult {
  const request = { data: { symbol }, engine: 'gbm', horizon_days: 252, n_paths: 100000, seed: 42, qmc: false, antithetic: false, ...req } as SimRequest
  return {
    run_id: runId, request,
    data: { symbol, asset_class: 'equity', source: 'yfinance', is_sample: false, first: '2015-01-01', last: '2025-01-01', n_bars: 2516, periods_per_year: 252, warnings: [] },
    engine: 'gbm', S0: 100, horizon_days: 252, n_paths: request.n_paths ?? 4096, future_dates: ['2025-01-01'],
    quantiles: {}, display_paths: [], terminal_hist: { edges: [], counts: [] }, terminal_kde: { x: [], y: [] },
    stats: { mean_terminal: 100, median_terminal: 100, std_terminal: 20, expected_return: 0, var95: 0.2, cvar95: 0.3, var99: 0.4, cvar99: 0.5, p_up: 0.55, max_drawdown_quantiles: {} },
    convergence: NS.map((n) => ({ n, mean: 100, std_error: 20 / Math.sqrt(n) })), params: {}, history_dates: [], history_close: [],
    warnings: [], runtime_ms: 5, seed: 42,
  } as unknown as SimResult
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => null) as unknown as HTMLCanvasElement['getContext'])
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('A5-2 method comparison resets when a new simulation becomes the base run', async () => {
  useResultStore.setState({ lastSim: sim('run-spy', 'SPY') })
  vi.spyOn(api, 'simulate').mockImplementation(async (req) => sim('x', req.data.symbol, req))
  render(<ConvergenceView />)
  fireEvent.click(screen.getByRole('button', { name: 'Run comparison' }))
  await waitFor(() => expect(screen.getAllByTestId('compare-row')).toHaveLength(3))
  useResultStore.setState({ lastSim: sim('run-qqq', 'QQQ') })
  await waitFor(() => expect(screen.queryAllByTestId('compare-row')).toHaveLength(0))
})
