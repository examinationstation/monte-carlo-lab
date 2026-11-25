import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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
import { expectedDuration, logReturns, regimeCloud, regimeCloudFigure, rollingStd } from '../../src/charts/regime/cloud'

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
  it('figure: a scatter3d per used state coloured differently, a time path line, 2D fallback without WebGL', () => {
    const pts = [
      { date: '2025-01-01', retPct: 1, volPct: 10, state: 0 },
      { date: '2025-01-02', retPct: -2, volPct: 30, state: 1 },
      { date: '2025-01-03', retPct: 0.5, volPct: 12, state: 0 },
    ]
    const f = regimeCloudFigure(pts, ['calm bull', 'crisis', 'unused'], { webgl: true })!
    expect(f.data[0].mode).toBe('lines')
    const states = f.data.slice(1)
    expect(states.map((d) => d.name)).toEqual(['calm bull', 'crisis']) // 'unused' has no bars
    expect(states[0].x).toEqual(['2025-01-01', '2025-01-03'])
    expect(states[0].y).toEqual([1, 0.5])
    expect(states[0].z).toEqual([10, 12])
    expect(states[0].marker.color).not.toBe(states[1].marker.color)
    expect(f.layout.scene.zaxis.title.text).toMatch(/volatility/)
    const f2 = regimeCloudFigure(pts, ['calm bull', 'crisis', 'unused'], { webgl: false })!
    expect(f2.data.every((d) => d.type === 'scatter')).toBe(true)
    expect(f2.data[0].x).toEqual([10, 12]) // volatility on x in 2D
    expect(regimeCloudFigure([], ['a'], { webgl: true })).toBeNull()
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

describe('RegimeView 3D scatter', () => {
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
    expect(screen.getByRole('radio', { name: 'Return × volatility' })).toBeDisabled() // no WebGL in this test
  })

  it('toggles to the 3D return x volatility x time scatter with a camera reset', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({})) as unknown as HTMLCanvasElement['getContext'])
    render(<RegimeView />)
    expect(screen.getByTestId('regime-price-chart')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'Return × volatility' }))
    await screen.findByTestId('regime-cloud')
    await waitFor(() => {
      const c = mocks.react.mock.calls as unknown as unknown[][]
      const types = ((c[c.length - 1]?.[1] ?? []) as { type: string }[]).map((d) => d.type)
      expect(types).toContain('scatter3d')
    })
    expect(screen.getByRole('button', { name: 'Reset camera' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /3D scatter of return, rolling volatility and time/ })).toHaveAccessibleName(/bars per state: calm bull \d+, crisis \d+/i)
    fireEvent.click(screen.getByRole('radio', { name: 'Price by state' }))
    expect(await screen.findByTestId('regime-price-chart')).toBeInTheDocument()
  })
})
