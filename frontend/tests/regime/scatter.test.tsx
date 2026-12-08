import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  react: vi.fn(() => Promise.resolve()),
  relayout: vi.fn(() => Promise.resolve()),
  purge: vi.fn(),
  downloadImage: vi.fn(() => Promise.resolve('')),
  resize: vi.fn(),
}))
vi.mock('plotly.js-dist-min', () => {
  const api = { relayout: mocks.relayout, react: mocks.react, purge: mocks.purge, downloadImage: mocks.downloadImage, Plots: { resize: mocks.resize } }
  return { default: api, ...api }
})

import type { SimResult } from '../../src/api/client'
import { useResultStore } from '../../src/state/resultStore'
import RegimeView from '../../src/views/regime'
import { cloudSummary, expectedDuration, logReturns, regimeCloud, regimeScatterFigure, rollingStd } from '../../src/charts/regime/cloud'

describe('regime cloud maths', () => {
  it('logReturns: null first, ln(c1/c0) after, null around a non-positive price', () => {
    const r = logReturns([100, 110, 99, 0, 5])
    expect(r[0]).toBeNull()
    expect(r[1]).toBeCloseTo(Math.log(1.1), 12)
    expect(r[2]).toBeCloseTo(Math.log(0.9), 12)
    expect(r[3]).toBeNull()
    expect(r[4]).toBeNull()
  })
  it('rollingStd of +1/-1 alternating values over 2 is sqrt(2) (sample sd), null before the first full window', () => {
    const out = rollingStd([1, -1, 1, -1], 2)
    expect(out[0]).toBeNull()
    expect(out[1]).toBeCloseTo(Math.SQRT2, 12)
    expect(out[3]).toBeCloseTo(Math.SQRT2, 12)
  })
  it('rollingStd of a constant series is 0; the classic 2,4,4,4,5,5,7,9 window gives sqrt(32/7)', () => {
    expect(rollingStd([3, 3, 3, 3], 3)).toEqual([null, null, 0, 0])
    const v = rollingStd([2, 4, 4, 4, 5, 5, 7, 9], 8)
    expect(v[7]).toBeCloseTo(Math.sqrt(32 / 7), 12)
  })
  it('rollingStd is null while the window contains a missing value', () => {
    expect(rollingStd([null, 1, 2, 3], 2)).toEqual([null, null, Math.SQRT1_2, Math.SQRT1_2])
  })
  it('regimeCloud annualises the rolling sd by sqrt(periods per year) and reports percent', () => {
    // constant 1% log growth then a jump: first window of returns has sd 0
    const close = [100, 100 * Math.exp(0.01), 100 * Math.exp(0.02), 100 * Math.exp(0.03)]
    const pts = regimeCloud({ dates: ['a', 'b', 'c', 'd'], close, states: [0, 0, 1, 1] }, 252, 2)
    expect(pts).toHaveLength(2) // returns exist from bar 1, a window of 2 ends at bar 2
    expect(pts[0].date).toBe('c')
    expect(pts[0].retPct).toBeCloseTo(1, 9)
    expect(pts[0].volPct).toBeCloseTo(0, 9)
    expect(pts[0].state).toBe(1)
    // returns +1% and -1%: sd = sqrt(2) * 1% per bar
    const up = regimeCloud({ dates: ['a', 'b', 'c'], close: [100, 100 * Math.exp(0.01), 100], states: [0, 0, 0] }, 252, 2)
    expect(up).toHaveLength(1)
    expect(up[0].volPct).toBeCloseTo(Math.SQRT2 * 1 * Math.sqrt(252), 9)
    expect(up[0].retPct).toBeCloseTo(-1, 9)
  })
  it('expectedDuration is 1 / (1 - P(stay)); null for an absorbing state', () => {
    const m = [[0.9, 0.1], [0.5, 0.5]]
    expect(expectedDuration(m, 0)).toBeCloseTo(10, 12)
    expect(expectedDuration(m, 1)).toBeCloseTo(2, 12)
    expect(expectedDuration([[1, 0], [0, 1]], 0)).toBeNull()
    expect(expectedDuration(m, 5)).toBeNull()
  })
  it('figure: a 2D scatter per used state with its own colour and marker shape, date on x and return on y, no 3D trace', () => {
    const pts = [
      { date: '2025-01-01', retPct: 1, volPct: 10, state: 0 },
      { date: '2025-01-02', retPct: -2, volPct: 30, state: 1 },
      { date: '2025-01-03', retPct: 0.5, volPct: 12, state: 0 },
    ]
    const f = regimeScatterFigure(pts, ['calm bull', 'crisis', 'unused'])!
    expect(f.data.map((d) => d.name)).toEqual(['calm bull', 'crisis']) // 'unused' has no bars
    expect(f.data.every((d) => d.type === 'scatter' && d.mode === 'markers')).toBe(true)
    expect(f.data[0].x).toEqual(['2025-01-01', '2025-01-03'])
    expect(f.data[0].y).toEqual([1, 0.5])
    expect(f.data[0].customdata.map((c: unknown[]) => c[1])).toEqual([10, 12]) // volatility rides along for the hover
    expect(f.data[0].marker.color).not.toBe(f.data[1].marker.color)
    expect(f.data[0].marker.symbol).not.toBe(f.data[1].marker.symbol)
    expect(f.layout.xaxis.type).toBe('date')
    expect(f.layout.yaxis.title.text).toMatch(/Return/)
    expect(regimeScatterFigure([], ['a'])).toBeNull()
  })
  it('summary counts the bars per state from the points', () => {
    const pts = [
      { date: '2025-01-01', retPct: 1, volPct: 10, state: 0 },
      { date: '2025-01-02', retPct: -2, volPct: 30, state: 1 },
    ]
    expect(cloudSummary(pts, ['calm bull', 'crisis'])).toMatch(/Bars per state: calm bull 1, crisis 1/i)
    expect(cloudSummary([], ['a'])).toMatch(/No bars/)
  })
})

const N = 40
const dates = Array.from({ length: N }, (_, i) => `2025-02-${String(i + 1).padStart(2, '0')}`)
const close = Array.from({ length: N }, (_, i) => 100 + i + (i % 3))
const regimes = {
  labels: ['calm bull', 'crisis'],
  transition_matrix: [[0.9, 0.1], [0.5, 0.5]],
  history_states: Array.from({ length: N }, (_, i) => (i > 30 ? 1 : 0)),
  history_dates: dates,
  state_means: [0.0004, -0.002],
  state_vols: [0.006, 0.03],
  regime_share: [[0.5, 0.4], [0.5, 0.6]],
}
function sim(): SimResult {
  return {
    run_id: 'r1',
    request: { data: { symbol: 'SPY' }, engine: 'hmm', horizon_days: 1, n_paths: 2000, seed: 7 },
    data: { symbol: 'SPY', asset_class: 'equity', source: 'sample', is_sample: true, first: '2015-01-01', last: '2025-01-06', n_bars: N, periods_per_year: 252, warnings: [] },
    engine: 'hmm', S0: 100, horizon_days: 1, n_paths: 2000, future_dates: ['2025-03-02', '2025-03-03'],
    quantiles: {}, display_paths: [], terminal_hist: { edges: [], counts: [] }, terminal_kde: { x: [], y: [] },
    stats: { mean_terminal: 100, median_terminal: 100, std_terminal: 1, expected_return: 0, var95: 0.1, cvar95: 0.2, var99: 0.3, cvar99: 0.4, p_up: 0.5, max_drawdown_quantiles: {} },
    convergence: [], params: {}, history_dates: dates, history_close: close, warnings: [], runtime_ms: 1, seed: 7, regimes,
  } as unknown as SimResult
}

describe('RegimeView', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockClear())
    useResultStore.setState({ lastSim: sim() })
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('shows tiles with the API-derived stay numbers and a SAMPLE badge', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => null) as unknown as HTMLCanvasElement['getContext'])
    render(<RegimeView />)
    const tiles = screen.getAllByTestId('stat-tile').map((t) => t.textContent ?? '')
    expect(tiles.some((t) => t.includes('Latest state') && t.includes('crisis'))).toBe(true)
    expect(tiles.some((t) => t.includes('Chance it stays') && t.includes('50.0%'))).toBe(true)
    expect(tiles.some((t) => t.includes('Typical stay') && t.includes('2.0 bars'))).toBe(true)
    expect(screen.getAllByText('SAMPLE').length).toBeGreaterThan(0)
  })

  it('has no 3D toggle or camera; the returns scatter is a 2D chart in its own card and the price chart stays', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({})) as unknown as HTMLCanvasElement['getContext'])
    render(<RegimeView />)
    expect(screen.getByTestId('regime-price-chart')).toBeInTheDocument()
    expect(screen.getByTestId('returns-card')).toBeInTheDocument()
    await screen.findByTestId('regime-scatter')
    expect(screen.queryByTestId('regime-cloud')).toBeNull()
    expect(screen.queryByRole('radio', { name: 'Return × volatility' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Reset camera' })).toBeNull()
    await waitFor(() => {
      const types = (mocks.react.mock.calls as unknown as unknown[][]).flatMap((c) => ((c[1] ?? []) as { type: string }[]).map((d) => d.type))
      expect(types).toContain('scatter')
      expect(types.some((t) => /3d/.test(t))).toBe(false)
    })
    expect(screen.getByRole('img', { name: /Scatter of return per bar over time/ })).toHaveAccessibleName(/bars per state: calm bull \d+, crisis \d+/i)
  })
})
