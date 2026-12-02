import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  react: vi.fn(() => Promise.resolve()),
  purge: vi.fn(),
  downloadImage: vi.fn(() => Promise.resolve('')),
  resize: vi.fn(),
}))
vi.mock('plotly.js-dist-min', () => {
  const api = { react: mocks.react, purge: mocks.purge, downloadImage: mocks.downloadImage, Plots: { resize: mocks.resize } }
  return { default: api, ...api }
})

import { api, ApiError, type SimRequest, type SimResult } from '../../src/api/client'
import { useResultStore } from '../../src/state/resultStore'
import RegimeView, { hmmRequest } from '../../src/views/regime'
import { alignHistory, parseRegimes, regimePriceFigure, stateRows, transitionFigure } from '../../src/charts/regime/figures'

const regimes = {
  labels: ['calm bull', 'bear', 'crisis'],
  transition_matrix: [[0.9, 0.08, 0.02], [0.1, 0.85, 0.05], [0.2, 0.3, 0.5]],
  // 6 fitted bars, 4 price points sent: alignment is on the tail
  history_states: [0, 0, 1, 1, 2, 0],
  history_dates: ['2025-01-01', '2025-01-02', '2025-01-03', '2025-01-04', '2025-01-05', '2025-01-06'],
  state_means: [0.0004, -0.0003, -0.002],
  state_vols: [0.006, 0.012, 0.03],
  regime_share: [[0.5, 0.4], [0.3, 0.3], [0.2, 0.3]],
}

function sim(over: { engine?: string; regimes?: unknown } = {}): SimResult {
  const engine = over.engine ?? 'hmm'
  return {
    run_id: 'r1',
    request: { data: { symbol: 'SPY' }, engine, horizon_days: 1, n_paths: 2000, seed: 7, qmc: true, antithetic: false, engine_params: { x: 1 } },
    data: { symbol: 'SPY', asset_class: 'equity', source: 'yfinance', is_sample: false, first: '2015-01-01', last: '2025-01-06', n_bars: 6, periods_per_year: 252, warnings: [] },
    engine, S0: 100, horizon_days: 1, n_paths: 2000, future_dates: ['2025-01-06', '2025-01-07'],
    quantiles: {}, display_paths: [], terminal_hist: { edges: [], counts: [] }, terminal_kde: { x: [], y: [] },
    stats: { mean_terminal: 100, median_terminal: 100, std_terminal: 1, expected_return: 0, var95: 0.1, cvar95: 0.2, var99: 0.3, cvar99: 0.4, p_up: 0.5, max_drawdown_quantiles: {} },
    convergence: [], params: {},
    history_dates: ['2025-01-03', '2025-01-04', '2025-01-05', '2025-01-06'], history_close: [101, 102, 99, 103],
    warnings: ['fit warning'], runtime_ms: 1, seed: 7,
    regimes: 'regimes' in over ? over.regimes : engine === 'hmm' ? regimes : null,
  } as unknown as SimResult
}

beforeEach(() => {
  useResultStore.setState({ lastSim: null })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => null) as unknown as HTMLCanvasElement['getContext'])
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('regime helpers', () => {
  it('parseRegimes narrows the payload and rejects non-HMM results', () => {
    expect(parseRegimes(null)).toBeNull()
    expect(parseRegimes({})).toBeNull()
    expect(parseRegimes(regimes)!.labels).toHaveLength(3)
  })
  it('alignHistory aligns states, dates and close on the common tail', () => {
    const info = parseRegimes(regimes)!
    const h = alignHistory(info, [], [101, 102, 99, 103])
    expect(h.close).toEqual([101, 102, 99, 103])
    expect(h.dates).toEqual(['2025-01-03', '2025-01-04', '2025-01-05', '2025-01-06'])
    expect(h.states).toEqual([1, 1, 2, 0]) // the last 4 of 6
  })
  it('stateRows annualises mean x ppy and vol x sqrt(ppy) and counts history share', () => {
    const rows = stateRows(parseRegimes(regimes)!, 252)
    expect(rows[0].meanAnn).toBeCloseTo(0.0004 * 252)
    expect(rows[2].volAnn).toBeCloseTo(0.03 * Math.sqrt(252))
    expect(rows[0].historyShare).toBeCloseTo(3 / 6)
    expect(rows[1].historyShare).toBeCloseTo(2 / 6)
    expect(rows[2].endShare).toBeCloseTo(0.3)
  })
  it('figures: one coloured+dashed trace per state; heatmap with a text annotation per cell', () => {
    const info = parseRegimes(regimes)!
    const fig = regimePriceFigure(alignHistory(info, [], [101, 102, 99, 103]), info.labels)!
    expect(fig.data).toHaveLength(3)
    expect(new Set(fig.data.map((d) => d.line.dash)).size).toBe(3)
    const tf = transitionFigure(info.transition_matrix, info.labels)!
    expect(tf.layout.annotations).toHaveLength(9)
    expect(tf.layout.annotations[0].text).toBe('0.90')
    expect(regimePriceFigure({ dates: [], close: [], states: [] }, info.labels)).toBeNull()
  })
  it('hmmRequest keeps symbol, horizon and paths, drops engine params and VR flags', () => {
    const r = hmmRequest(sim({ engine: 'gbm' }).request as SimRequest)
    expect(r).toMatchObject({ engine: 'hmm', n_paths: 2000, horizon_days: 1, qmc: false, antithetic: false })
    expect('engine_params' in r).toBe(false)
    expect(r.data.symbol).toBe('SPY')
  })
})

describe('RegimeView', () => {
  it('shows an EmptyState without lastSim', () => {
    render(<RegimeView />)
    expect(screen.getByTestId('empty-state')).toHaveTextContent('No simulation yet')
  })

  it('renders the charts and the per-state table for an HMM run', () => {
    useResultStore.setState({ lastSim: sim() })
    render(<RegimeView />)
    expect(screen.getByTestId('regime-price-chart')).toBeInTheDocument()
    expect(screen.getByTestId('transition-chart')).toBeInTheDocument()
    expect(screen.getByTestId('regime-share-chart')).toBeInTheDocument()
    expect(screen.queryByTestId('regime-chart')).toBeNull() // the combined figure is not reused here
    const rows = screen.getAllByTestId('state-row')
    expect(rows).toHaveLength(3)
    expect(within(rows[0]).getByText('calm bull')).toBeInTheDocument()
    expect(within(rows[0]).getByText('+10.1%')).toBeInTheDocument() // 0.0004 * 252
    expect(within(rows[2]).getByText('−50.4%')).toBeInTheDocument() // -0.002 * 252, with a sign
    expect(within(rows[2]).getByText('47.6%')).toBeInTheDocument() // 0.03 * sqrt(252)
    expect(screen.getByText(/Yearly: mean times 252/, { selector: 'p' })).toBeInTheDocument()
    expect(screen.getByTestId('warning-list')).toHaveTextContent('1 warning')
  })

  it('explains a non-HMM run and offers a button that runs hmm and makes it current', async () => {
    const gbm = sim({ engine: 'gbm' })
    useResultStore.setState({ lastSim: gbm })
    const spy = vi.spyOn(api, 'simulate').mockResolvedValue(sim())
    render(<RegimeView />)
    expect(screen.getByText('The last run did not use the Hidden Markov Regimes engine')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Run Hidden Markov Regimes on SPY' }))
    await waitFor(() => expect(screen.getAllByTestId('state-row')).toHaveLength(3))
    expect(spy.mock.calls[0][0]).toMatchObject({ engine: 'hmm', n_paths: 2000, qmc: false })
    expect(spy.mock.calls[0][0].data.symbol).toBe('SPY')
    expect(useResultStore.getState().lastSim?.engine).toBe('hmm')
  })

  it('shows the API detail when the HMM run fails and keeps the explanation', async () => {
    useResultStore.setState({ lastSim: sim({ engine: 'gbm' }) })
    vi.spyOn(api, 'simulate').mockRejectedValue(new ApiError(422, 'hmm needs at least 500 bars'))
    render(<RegimeView />)
    fireEvent.click(screen.getByRole('button', { name: 'Run Hidden Markov Regimes on SPY' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('hmm needs at least 500 bars')
    expect(screen.getByText('The last run did not use the Hidden Markov Regimes engine')).toBeInTheDocument()
    expect(useResultStore.getState().lastSim?.engine).toBe('gbm')
  })
})
