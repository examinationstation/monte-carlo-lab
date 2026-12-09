import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { SimResult } from '../src/api/client'

vi.mock('plotly.js-dist-min', () => {
  const api = { react: vi.fn(() => Promise.resolve()), restyle: vi.fn(() => Promise.resolve()), purge: vi.fn(), downloadImage: vi.fn(), Plots: { resize: vi.fn() } }
  return { default: api, ...api }
})

// The optional panels are stubbed (they have their own tests); the simulator's own chart and histogram are the real ones.
vi.mock('../src/charts', () => ({
  VolFan: () => <div data-testid="volfan-stub" />,
  RegimeChart: () => <div data-testid="regime-stub" />,
  AssetFans: () => <div data-testid="assets-stub" />,
  CorrelationHeatmap: () => <div data-testid="corr-stub" />,
  DiagnosticsTable: () => <div data-testid="diag-stub" />,
  fanXRange: (h: string[], f: string[]) => (f.length ? [h[0] ?? f[0], f[f.length - 1]] : undefined),
}))

import App from '../src/App'
import { openAdvanced } from './sim/helpers'
import { initialSimState, useSimStore } from '../src/state/simStore'

function fixture(over: { is_sample?: boolean; warnings?: string[]; extra?: Record<string, unknown> } = {}): SimResult {
  const dates = ['2025-01-01', '2025-01-02', '2025-01-03']
  const row = [100, 101, 102]
  return {
    run_id: 'run-1',
    request: { data: { symbol: 'SPY' } },
    data: {
      symbol: 'SPY', asset_class: 'equity', source: 'yfinance', is_sample: over.is_sample ?? false,
      first: '2015-01-01', last: '2025-01-01', n_bars: 2516, periods_per_year: 252, warnings: [],
    },
    engine: 'gbm', S0: 100, horizon_days: 2, n_paths: 10000,
    future_dates: dates,
    quantiles: { p05: row, p25: row, p50: row, p75: row, p95: row },
    display_paths: [row, row],
    terminal_hist: { bin_edges: [90, 100, 110, 120], counts: [10, 50, 40] },
    terminal_kde: { x: [], y: [] },
    stats: {
      mean_terminal: 102, median_terminal: 102, std_terminal: 5,
      expected_return: 0.0834, var95: 0.1234, cvar95: 0.2, var99: 0.3, cvar99: 0.4, p_up: 0.5678,
      p_touch_target: null, p_touch_stop: 0.05,
      max_drawdown_quantiles: { p05: 0.05, p50: 0.1, p95: 0.4 },
    },
    convergence: [], params: {}, history_dates: [], history_close: [],
    warnings: over.warnings ?? [], runtime_ms: 123.4, seed: 42,
    ...(over.extra ?? {}),
  } as SimResult
}

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
}

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  // Home is the default view; these tests drive the Path Fan form, so say so explicitly.
  window.location.hash = '#/simulate'
  useSimStore.setState({ ...initialSimState })
  fetchMock = vi.fn((url: string) => (url.startsWith('/api/symbols') ? json([]) : json(fixture())))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const simulateCalls = () => fetchMock.mock.calls.filter((c) => String(c[0]) === '/api/simulate')

test('shows the empty state initially', () => {
  render(<App />)
  expect(screen.getByText('Pick a symbol and run')).toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: /^Try / })).toHaveLength(1)
})

test('Run posts the store request to /api/simulate and renders stat cards', async () => {
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Run' }))
  await waitFor(() => expect(screen.getAllByTestId('stat-card')).toHaveLength(4))
  const calls = simulateCalls()
  expect(calls).toHaveLength(1)
  expect(calls[0][1].method).toBe('POST')
  const body = JSON.parse(calls[0][1].body)
  expect(body.data.symbol).toBe('SPY')
  expect(body.n_paths).toBe(10000)
  expect(body.horizon_days).toBe(252)
  expect(body.engine).toBe('gbm')
  expect(within(screen.getAllByTestId('stat-card')[0]).getByText('$102.00')).toBeInTheDocument() // median end price (last column of p50)
  expect(within(screen.getAllByTestId('stat-card')[0]).getByText('+2.0%')).toBeInTheDocument() // ... as a change from the start price 100
  const cards = screen.getAllByTestId('stat-card')
  expect(within(cards[1]).getByText('56.8%')).toBeInTheDocument() // p_up
  expect(within(cards[2]).getByText('12.3%')).toBeInTheDocument() // var95
  expect(screen.getByText('Chance of touching the stop')).toBeInTheDocument() // a stop was hit in this fixture
  expect(within(cards[3]).getByText('5.0%')).toBeInTheDocument() // touch stop
  expect(screen.getByTestId('prob-below-start')).toHaveTextContent('43.2%') // 1 minus p_up
  expect(screen.getByTestId('meta-line').textContent).toContain('Yahoo Finance')
  expect(screen.getByTestId('meta-line').textContent).toContain('seed 42')
  expect(screen.queryByTestId('sample-banner')).toBeNull()
})

test('Path Fan request body is identical with Advanced closed (defaults) and the secondary fields stay in the DOM', async () => {
  render(<App />)
  const adv = screen.getByRole('button', { name: /Advanced/ })
  expect(adv).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByLabelText('Seed')).toBeInTheDocument() // mounted, just hidden
  fireEvent.click(screen.getByRole('button', { name: 'Run' }))
  await waitFor(() => expect(simulateCalls()).toHaveLength(1))
  const closed = JSON.parse(simulateCalls()[0][1].body)
  expect(closed).toEqual(useSimStore.getState().toRequest())
  expect(closed).toMatchObject({ data: { symbol: 'SPY' }, engine: 'gbm', horizon_days: 252, n_paths: 10000, seed: 42 })
  expect('target' in closed).toBe(false)
  expect('stop' in closed).toBe(false)
})

test('dragging does not run; a commit runs once after the debounce; a background sized run never runs by itself', async () => {
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Run' }))
  await screen.findAllByTestId('stat-card')
  expect(simulateCalls()).toHaveLength(1)

  // drag: onChange only
  const slider = screen.getByRole('slider', { name: 'Number of paths' })
  fireEvent.pointerDown(slider)
  fireEvent.change(slider, { target: { value: '300' } })
  fireEvent.change(slider, { target: { value: '600' } })
  expect(useSimStore.getState().n_paths).toBeGreaterThan(1000)
  expect(useSimStore.getState().n_paths).toBeLessThan(100000)
  await new Promise((r) => setTimeout(r, 600))
  expect(simulateCalls()).toHaveLength(1)

  // release: one run, 400 ms later (not before)
  fireEvent.pointerUp(slider)
  expect(simulateCalls()).toHaveLength(1)
  await new Promise((r) => setTimeout(r, 200))
  expect(simulateCalls()).toHaveLength(1)
  await waitFor(() => expect(simulateCalls()).toHaveLength(2), { timeout: 2000 })
  expect(JSON.parse(simulateCalls()[1][1].body).n_paths).toBe(useSimStore.getState().n_paths)
  await screen.findAllByTestId('stat-card')

  // a request that would go to the background (paths x horizon above 5 million) never runs by itself
  const horizon = screen.getByRole('spinbutton', { name: 'Horizon' })
  fireEvent.change(slider, { target: { value: '1000' } })
  fireEvent.change(horizon, { target: { value: '2520' } })
  fireEvent.blur(horizon)
  await new Promise((r) => setTimeout(r, 900))
  expect(simulateCalls()).toHaveLength(2)
  expect(screen.getByTestId('stale-chip')).toHaveTextContent('Inputs changed, run to update')
})

test('Ctrl+Enter runs', async () => {
  render(<App />)
  fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
  await waitFor(() => expect(simulateCalls()).toHaveLength(1))
})

test('SAMPLE banner and warnings appear for sample data', async () => {
  fetchMock.mockImplementation(() => json(fixture({ is_sample: true, warnings: ['n_paths rounded to 16384'] })))
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Run' }))
  expect(await screen.findByTestId('sample-banner')).toHaveTextContent('SAMPLE DATA')
  expect(screen.getByTestId('warnings')).toHaveTextContent('1 warning')
})

test('shows the loading skeleton while the request is pending', async () => {
  fetchMock.mockImplementation(() => new Promise(() => {}))
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: /Run/ }))
  expect(await screen.findByTestId('sim-skeleton')).toBeInTheDocument()
})

test('422 shows the parsed message and Retry re-sends', async () => {
  fetchMock.mockImplementation(() =>
    json({ detail: [{ loc: ['body', 'horizon_days'], msg: 'Input should be >= 1', type: 'x' }] }, 422),
  )
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Run' }))
  expect(await screen.findByText('Horizon in Days: Input should be >= 1')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  await waitFor(() => expect(simulateCalls()).toHaveLength(2))
})

test('string detail errors are shown verbatim', async () => {
  fetchMock.mockImplementation(() => json({ detail: 'engine not available' }, 501))
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Run' }))
  expect(await screen.findByText('engine not available')).toBeInTheDocument()
})

test('toRequest omits null target/stop and includes them when set', () => {
  const r = useSimStore.getState().toRequest()
  expect('target' in r).toBe(false)
  expect('stop' in r).toBe(false)
  useSimStore.getState().setTarget(500)
  useSimStore.getState().setStop(400)
  const r2 = useSimStore.getState().toRequest()
  expect(r2.target).toBe(500)
  expect(r2.stop).toBe(400)
})

test('antithetic and qmc are mutually exclusive', () => {
  const s = useSimStore.getState()
  s.setAntithetic(true)
  expect(useSimStore.getState().toRequest()).toMatchObject({ antithetic: true, qmc: false })
  useSimStore.getState().setQmc(true)
  expect(useSimStore.getState().toRequest()).toMatchObject({ antithetic: false, qmc: true })
  expect(useSimStore.getState().antithetic).toBe(false)
})

test('Ctrl+Enter is ignored while a run is pending', async () => {
  fetchMock.mockImplementation(() => new Promise(() => {}))
  render(<App />)
  fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
  await screen.findByTestId('sim-skeleton')
  fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
  fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
  expect(simulateCalls()).toHaveLength(1)
})

test('horizon is clamped to the API max of 2520', () => {
  useSimStore.getState().setHorizon(9999)
  expect(useSimStore.getState().horizon).toBe(2520)
  useSimStore.getState().setHorizon(0)
  expect(useSimStore.getState().horizon).toBe(1)
  useSimStore.getState().setNPaths(10_000_000)
  expect(useSimStore.getState().n_paths).toBe(100000)
})

test('paths x horizon over 50M shows a hint, disables Run and blocks Ctrl+Enter', () => {
  useSimStore.setState({ n_paths: 100000, horizon: 2520 })
  render(<App />)
  expect(screen.getByTestId('size-hint')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Run' })).toBeDisabled()
  fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
  expect(simulateCalls()).toHaveLength(0)
})

test('no hint at exactly the limit', () => {
  useSimStore.setState({ n_paths: 50000, horizon: 1000 })
  render(<App />)
  expect(screen.queryByTestId('size-hint')).toBeNull()
  expect(screen.getByRole('button', { name: 'Run' })).toBeEnabled()
})

test('a response without a result shape is reported as an error', async () => {
  fetchMock.mockImplementation(() => json({ job_id: 'abc', status: 'queued' }, 202))
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Run' }))
  expect(await screen.findByText(/Unexpected response/)).toBeInTheDocument()
})


// ---------- Wave 2c: engine catalogue, params, optional panels ----------

const ENGINE_LIST = [
  { name: 'gbm', available: true, param_keys: ['mu', 'sigma'], supports_antithetic: true, supports_qmc: true, multi_asset: false, description: 'Geometric Brownian motion' },
  { name: 'heston', available: true, param_keys: ['kappa', 'theta', 'corr_matrix'], supports_antithetic: true, supports_qmc: false, multi_asset: false, description: 'Stochastic variance' },
  { name: 'copula', available: true, param_keys: [], supports_antithetic: false, supports_qmc: false, multi_asset: true, description: 'Multi-asset copula' },
  { name: 'nig', available: false, param_keys: [], supports_antithetic: false, supports_qmc: false, multi_asset: false, description: 'NIG' },
]

function route(sim: () => Promise<Response> | Response) {
  fetchMock.mockImplementation((url: string) => {
    if (url.startsWith('/api/engines')) return json(ENGINE_LIST)
    if (url.startsWith('/api/symbols')) return json([])
    return Promise.resolve(sim())
  })
}
const ok = (extra: Record<string, unknown> = {}) => () => new Response(JSON.stringify(fixture({ extra })), { status: 200 })

test('engine picker renders from /engines with human names and disables unavailable ones', async () => {
  route(ok())
  render(<App />)
  openAdvanced()
  const heston = await screen.findByRole('option', { name: 'Heston Stochastic Volatility' })
  expect(heston).not.toBeDisabled()
  expect(heston).toHaveAttribute('title', 'Stochastic variance')
  expect(screen.getByRole('option', { name: 'Normal Inverse Gaussian (unavailable)' })).toBeDisabled()
  expect(screen.getByRole('option', { name: 'Copula for Several Assets' })).toBeInTheDocument()
})

test('selecting heston disables QMC with a tooltip; engine change clears flags', async () => {
  route(ok())
  render(<App />)
  openAdvanced()
  await screen.findByRole('option', { name: 'Heston Stochastic Volatility' })
  fireEvent.click(screen.getByLabelText('Quasi Monte Carlo'))
  expect(useSimStore.getState().qmc).toBe(true)
  fireEvent.change(screen.getByLabelText('Engine'), { target: { value: 'heston' } })
  expect(screen.getByLabelText('Quasi Monte Carlo')).toBeDisabled()
  expect(screen.getByLabelText('Quasi Monte Carlo').closest('label')).toHaveAttribute('title', expect.stringContaining('does not support'))
  expect(screen.getByLabelText('Antithetic')).toBeEnabled()
  expect(useSimStore.getState().qmc).toBe(false)
})

test('copula shows the symbols input and blocks Run until a symbol is added', async () => {
  route(ok())
  render(<App />)
  openAdvanced()
  await screen.findByRole('option', { name: 'Copula for Several Assets' })
  expect(screen.queryByTestId('copula-box')).toBeNull()
  fireEvent.change(screen.getByLabelText('Engine'), { target: { value: 'copula' } })
  expect(screen.getByTestId('copula-box')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Run' })).toBeDisabled()
  fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
  expect(simulateCalls()).toHaveLength(0)
  const input = screen.getByRole('combobox', { name: /Copula symbols \(/ })
  fireEvent.change(input, { target: { value: 'qqq' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(screen.getByRole('button', { name: 'Remove QQQ' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Run' })).toBeEnabled()
  fireEvent.change(screen.getByLabelText('Family'), { target: { value: 'student_t' } })
  fireEvent.click(screen.getByRole('button', { name: 'Run' }))
  await waitFor(() => expect(simulateCalls()).toHaveLength(1))
  const body = JSON.parse(simulateCalls()[0][1].body)
  expect(body.engine).toBe('copula')
  expect(body.copula_symbols).toEqual(['QQQ'])
  expect(body.copula_family).toBe('student_t')
})

test('an edited fitted param is sent as an engine_params override; reset removes it', async () => {
  route(ok({ engine: 'heston', params: { kappa: 2, theta: 0.04, corr_matrix: [[1, 0.5], [0.5, 1]] } }))
  useSimStore.setState({ engine: 'heston' })
  render(<App />)
  openAdvanced()
  await screen.findByRole('option', { name: 'Heston Stochastic Volatility' })
  fireEvent.click(screen.getByRole('button', { name: 'Run' }))
  await screen.findAllByTestId('stat-card')
  const kappa = screen.getByLabelText('Mean Reversion Speed') as HTMLInputElement
  expect(kappa.value).toBe('2')
  expect(screen.getByTestId('param-corr_matrix')).toHaveTextContent('[[1,0.5],[0.5,1]]')
  fireEvent.change(kappa, { target: { value: '3.5' } })
  expect(screen.getByText('Mean Reversion Speed (override)')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Run' }))
  await waitFor(() => expect(simulateCalls()).toHaveLength(2))
  expect(JSON.parse(simulateCalls()[1][1].body).engine_params).toEqual({ kappa: 3.5 })
  fireEvent.click(screen.getByRole('button', { name: 'Reset Mean Reversion Speed' }))
  expect(useSimStore.getState().toRequest().engine_params).toBeUndefined()
})

test('overrides clear on engine or symbol change', () => {
  useSimStore.getState().setOverride('mu', 0.1)
  useSimStore.getState().setSymbol('QQQ')
  expect(useSimStore.getState().overrides).toEqual({})
  useSimStore.getState().setOverride('mu', 0.1)
  useSimStore.getState().setEngine('heston')
  expect(useSimStore.getState().overrides).toEqual({})
})

test('optional panels render only when their field is present', async () => {
  route(ok())
  const { unmount } = render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Run' }))
  await screen.findAllByTestId('stat-card')
  for (const id of ['panel-volfan', 'panel-regime', 'panel-assets', 'panel-correlation']) {
    expect(screen.queryByTestId(id)).toBeNull()
  }
  fireEvent.click(screen.getByRole('button', { name: 'Details' }))
  expect(screen.getByTestId('model-details')).toBeInTheDocument()
  unmount()
  cleanup()

  const asset = { name: 'SPY', S0: 100, quantiles: { p50: [1, 2] }, stats: fixture().stats }
  route(
    ok({
      variance_quantiles: { p50: [0.2, 0.2] },
      regimes: { labels: ['a', 'b'], history_states: [0, 1], regime_share: [[1], [0]], transition_matrix: [[1, 0], [0, 1]] },
      assets: [asset],
      portfolio: asset,
      correlation: { names: ['SPY'], input: [[1]], simulated: [[1]] },
    }),
  )
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Run' }))
  await screen.findAllByTestId('stat-card')
  expect(screen.queryByTestId('panel-volfan')).toBeNull() // the panels only mount once Details is open
  fireEvent.click(screen.getByRole('button', { name: 'Details' }))
  for (const id of ['panel-volfan', 'panel-regime', 'panel-assets', 'panel-correlation']) {
    expect(screen.getByTestId(id)).toBeInTheDocument()
  }
  expect(screen.getByTestId('diag-stub')).toBeInTheDocument()
})

test('warnings are deduplicated', async () => {
  route(ok({ warnings: ['same', 'same', 'other'] }))
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Run' }))
  expect(await screen.findByTestId('warnings')).toHaveTextContent('2 warnings')
})

test('Fan is the default view; the toggle switches to Paths and back without a new run; no 3D controls remain', async () => {
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Run' }))
  const chart = await screen.findByTestId('sim-chart')
  const group = screen.getByRole('radiogroup', { name: 'Chart view' })
  expect(group).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: 'Fan' })).toHaveAttribute('aria-checked', 'true')
  expect(chart.querySelector('[data-mode]')).toHaveAttribute('data-mode', 'fan')

  fireEvent.click(screen.getByRole('radio', { name: 'Paths' }))
  expect(useSimStore.getState().viewMode).toBe('paths')
  expect(screen.getByRole('radio', { name: 'Paths' })).toHaveAttribute('aria-checked', 'true')
  expect(chart.querySelector('[data-mode]')).toHaveAttribute('data-mode', 'paths')
  // the rest of the result is unchanged
  expect(screen.getAllByTestId('stat-card')).toHaveLength(4)

  fireEvent.click(screen.getByRole('radio', { name: 'Fan' }))
  expect(chart.querySelector('[data-mode]')).toHaveAttribute('data-mode', 'fan')
  expect(simulateCalls()).toHaveLength(1) // toggling never re-runs the simulation
  expect(screen.queryByRole('radio', { name: '3D' })).toBeNull()
  expect(screen.queryByRole('radio', { name: 'Terrain' })).toBeNull()
  expect(screen.queryByTestId('cloud-stub')).toBeNull()
})

test('every stat card explains itself in plain English', async () => {
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Run' }))
  await screen.findAllByTestId('stat-card')
  const tips = screen.getAllByRole('tooltip', { hidden: true }).map((t) => t.textContent ?? '')
  expect(tips.some((t) => /half of the simulated paths end above/.test(t))).toBe(true) // median
  expect(tips.some((t) => /5 in 100 paths/.test(t))).toBe(true) // VaR 95
  expect(tips.some((t) => /finishing higher than today/.test(t))).toBe(true) // P(up)
  expect(tips.some((t) => /falls to your stop price/.test(t))).toBe(true) // stop
  for (const tile of screen.getAllByTestId('stat-card')) {
    expect(within(tile).getByRole('button', { name: /^About / })).toBeInTheDocument()
  }
})

test('the empty state offers one-click quick starts that set the form and run', async () => {
  useSimStore.getState().setSymbol('BTC/USD')
  useSimStore.getState().setHorizon(90)
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Try SPY' }))
  await waitFor(() => expect(simulateCalls()).toHaveLength(1))
  const body = JSON.parse(simulateCalls()[0][1].body)
  expect(body.data.symbol).toBe('SPY')
  expect(body.horizon_days).toBe(252)
})
