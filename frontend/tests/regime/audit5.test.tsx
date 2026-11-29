import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('plotly.js-dist-min', () => {
  const api = { react: vi.fn(() => Promise.resolve()), purge: vi.fn(), downloadImage: vi.fn(() => Promise.resolve('')), Plots: { resize: vi.fn() } }
  return { default: api, ...api }
})

import { api, type SimResult } from '../../src/api/client'
import { useResultStore } from '../../src/state/resultStore'
import RegimeView from '../../src/views/regime'
import { regimeHistory } from '../../src/views/SimulateView'
import { stateSegment } from '../../src/charts/RegimeChart'

const regimes = {
  labels: ['calm bull', 'bear'],
  transition_matrix: [[0.9, 0.1], [0.2, 0.8]],
  history_states: [0, 0, 1, 1, 0, 0],
  history_dates: ['d1', 'd2', 'd3', 'd4', 'd5', 'd6'],
  state_means: [0.0004, -0.0003],
  state_vols: [0.006, 0.012],
  regime_share: [[0.5, 0.4], [0.5, 0.6]],
}

function sim(engine: string, n_paths = 2000, horizon = 1): SimResult {
  return {
    run_id: `r-${engine}-${n_paths}`,
    request: { data: { symbol: 'SPY' }, engine, horizon_days: horizon, n_paths, seed: 7 },
    data: { symbol: 'SPY', asset_class: 'equity', source: 'yfinance', is_sample: false, first: '2015-01-01', last: '2025-01-06', n_bars: 6, periods_per_year: 252, warnings: [] },
    engine, S0: 100, horizon_days: horizon, n_paths, future_dates: ['2025-01-06', '2025-01-07'],
    quantiles: {}, display_paths: [], terminal_hist: { edges: [], counts: [] }, terminal_kde: { x: [], y: [] },
    stats: { mean_terminal: 100, median_terminal: 100, std_terminal: 1, expected_return: 0, var95: 0.1, cvar95: 0.2, var99: 0.3, cvar99: 0.4, p_up: 0.5, max_drawdown_quantiles: {} },
    convergence: [], params: {}, history_dates: ['d3', 'd4', 'd5', 'd6'], history_close: [10, 11, 12, 13],
    warnings: [], runtime_ms: 1, seed: 7, regimes: engine === 'hmm' ? regimes : null,
  } as unknown as SimResult
}

beforeEach(() => {
  useResultStore.setState({ lastSim: null })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => null) as unknown as HTMLCanvasElement['getContext'])
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('A5-1 Path Fan regime panel alignment', () => {
  it('cuts states and dates to the shown tail of the price history', () => {
    const h = regimeHistory(regimes, ['d3', 'd4', 'd5', 'd6'], [10, 11, 12, 13])
    expect(h.historyStates).toEqual([1, 1, 0, 0])
    expect(h.historyDates).toEqual(['d3', 'd4', 'd5', 'd6'])
    // the bear stretch is the first two shown prices, not the head of the fitted sequence
    const bear = stateSegment(h.historyClose, h.historyStates as number[], 1)
    expect(bear).toEqual([10, 11, 12, null])
  })
})

describe('A5-3 Regime run uses the estimate and background path', () => {
  it('sends a big run to the background instead of the sync endpoint', async () => {
    vi.stubGlobal('WebSocket', undefined)
    useResultStore.setState({ lastSim: sim('gbm', 19000, 2520) })
    vi.spyOn(api, 'simulateEstimate').mockResolvedValue({ est_seconds: 36, cells: 4.7e7 } as never)
    const sync = vi.spyOn(api, 'simulate').mockRejectedValue(new Error('should not be called'))
    const bg = vi.spyOn(api, 'simulateBackground').mockResolvedValue({ run_id: 'bg1' } as never)
    vi.spyOn(api, 'run').mockResolvedValue(sim('hmm', 19000, 2520) as never)
    render(<RegimeView />)
    fireEvent.click(screen.getByRole('button', { name: 'Run Hidden Markov Regimes on SPY' }))
    await waitFor(() => expect(useResultStore.getState().lastSim?.engine).toBe('hmm'), { timeout: 5000 })
    expect(bg).toHaveBeenCalledTimes(1)
    expect(sync).not.toHaveBeenCalled()
  })
})

describe('A5-6 busy guard', () => {
  it('a second click cannot restart the run while one is in flight', async () => {
    useResultStore.setState({ lastSim: sim('gbm') })
    const spy = vi.spyOn(api, 'simulate').mockImplementation(() => new Promise(() => {}))
    render(<RegimeView />)
    const btn = screen.getByRole('button', { name: 'Run Hidden Markov Regimes on SPY' })
    fireEvent.click(btn)
    fireEvent.click(btn)
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('button', { name: 'Run Hidden Markov Regimes on SPY' })).toBeNull()
  })
})
