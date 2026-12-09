import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
vi.mock('plotly.js-dist-min', () => {
  const api = { react: vi.fn(() => Promise.resolve()), restyle: vi.fn(() => Promise.resolve()), purge: vi.fn(), downloadImage: vi.fn(), Plots: { resize: vi.fn() } }
  return { default: api, ...api }
})
vi.mock('../../src/charts', () => ({
  VolFan: () => <div />,
  RegimeChart: () => <div />,
  AssetFans: () => <div />,
  CorrelationHeatmap: () => <div />,
  DiagnosticsTable: () => <div />,
  fanXRange: () => undefined,
}))

import { ApiError, BACKEND_DOWN, api } from '../../src/api/client'
import { ApiHealth } from '../../src/components'
import App from '../../src/App'
import { initialSimState, useSimStore } from '../../src/state/simStore'
import { estimateSimulate } from '../../src/views/useSimulate'

const resp = (status: number, body?: unknown, raw?: string) =>
  Promise.resolve(
    new Response(raw ?? (body === undefined ? '' : JSON.stringify(body)), {
      status,
      headers: raw !== undefined || body === undefined ? {} : { 'Content-Type': 'application/json' },
    }),
  )

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

// ---------- client: backend-down mapping ----------

test.each([502, 503, 504])('proxy %i without a JSON detail says the backend is not reachable', async (code) => {
  vi.stubGlobal('fetch', vi.fn(() => resp(code, undefined, 'Bad Gateway')))
  const e = await api.health().catch((x) => x)
  expect(e).toBeInstanceOf(ApiError)
  expect(e.status).toBe(code)
  expect(e.message).toBe(BACKEND_DOWN)
  expect(e.message).toContain('dev.ps1')
  expect(e.message).toContain('8000')
})

test('a real API detail on 503 is kept untouched', async () => {
  vi.stubGlobal('fetch', vi.fn(() => resp(503, { detail: 'engine heston is not available' })))
  await expect(api.health()).rejects.toMatchObject({ status: 503, message: 'engine heston is not available' })
})

test('network failure names port 8000 and dev.ps1', async () => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('failed'))))
  await expect(api.simulate({} as never)).rejects.toMatchObject({ status: 0, message: expect.stringContaining('dev.ps1') })
})

test('simulateEstimate POSTs /simulate/estimate', async () => {
  const f = vi.fn((_u: string, _i?: RequestInit) => resp(200, { est_seconds: 3 }))
  vi.stubGlobal('fetch', f)
  await expect(api.simulateEstimate({} as never)).resolves.toMatchObject({ est_seconds: 3 })
  expect(f.mock.calls[0][0]).toBe('/api/simulate/estimate')
  expect((f.mock.calls[0][1] as RequestInit).method).toBe('POST')
})

// ---------- estimate fallback ----------

test('estimate 404 falls back to the cells heuristic', async () => {
  vi.stubGlobal('fetch', vi.fn(() => resp(404, { detail: 'Not Found' })))
  const big = await estimateSimulate({ n_paths: 20000, horizon_days: 500 } as never)
  expect(big.est_seconds).toBeGreaterThan(20)
  const f = vi.fn(() => resp(404, { detail: 'Not Found' }))
  vi.stubGlobal('fetch', f)
  const small = await estimateSimulate({ n_paths: 10000, horizon_days: 252 } as never)
  expect(small.est_seconds).toBe(0)
  expect(f).not.toHaveBeenCalled() // small runs skip the estimate round trip
})

test('estimate uses the API value when present', async () => {
  vi.stubGlobal('fetch', vi.fn(() => resp(200, { est_seconds: 45, cells: 1 })))
  expect((await estimateSimulate({ n_paths: 100000, horizon_days: 500 } as never)).est_seconds).toBe(45)
})

// ---------- health indicator ----------

test('health indicator shows API ok, then API offline, with text', async () => {
  vi.useFakeTimers()
  const f = vi
    .fn()
    .mockImplementationOnce(() => resp(200, { status: 'ok' }))
    .mockImplementation(() => Promise.reject(new TypeError('x')))
  vi.stubGlobal('fetch', f)
  render(<ApiHealth />)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0)
  })
  expect(screen.getByTestId('api-health')).toHaveTextContent('API ok')
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10_000)
  })
  expect(screen.getByTestId('api-health')).toHaveTextContent('API offline')
  expect(screen.getByTestId('api-health')).toHaveAttribute('data-state', 'offline')
  expect(f).toHaveBeenCalledTimes(2)
})

test('health indicator rechecks on window focus', async () => {
  const f = vi.fn(() => resp(200, { status: 'ok' }))
  vi.stubGlobal('fetch', f)
  render(<ApiHealth />)
  await waitFor(() => expect(f).toHaveBeenCalledTimes(1))
  act(() => {
    window.dispatchEvent(new Event('focus'))
  })
  await waitFor(() => expect(f).toHaveBeenCalledTimes(2))
})

// ---------- simulate: background + cancel ----------

class FakeWS {
  static last: FakeWS | null = null
  onmessage: ((e: { data: string }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  constructor() {
    FakeWS.last = this
  }
  close() {}
  emit(m: object) {
    this.onmessage?.({ data: JSON.stringify(m) })
  }
}

const ROW = [100, 101, 102]
const SIM = {
  run_id: 'run-1',
  request: { data: { symbol: 'SPY' } },
  data: { symbol: 'SPY', asset_class: 'equity', source: 'yfinance', is_sample: false, first: '2015-01-01', last: '2025-01-01', n_bars: 2516, periods_per_year: 252, warnings: [] },
  engine: 'gbm', S0: 100, horizon_days: 2, n_paths: 10000,
  future_dates: ['2025-01-01', '2025-01-02', '2025-01-03'],
  quantiles: { p05: ROW, p25: ROW, p50: ROW, p75: ROW, p95: ROW },
  display_paths: [ROW, ROW],
  terminal_hist: { bin_edges: [90, 100, 110], counts: [40, 60] }, terminal_kde: { x: [], y: [] },
  stats: { mean_terminal: 102, median_terminal: 102, std_terminal: 5, expected_return: 0.08, var95: 0.12, cvar95: 0.2, var99: 0.3, cvar99: 0.4, p_up: 0.56, p_touch_target: null, p_touch_stop: 0.05, max_drawdown_quantiles: { p05: 0.05, p50: 0.1, p95: 0.4 } },
  convergence: [], params: {}, history_dates: [], history_close: [], warnings: [], runtime_ms: 1, seed: 1,
}

beforeEach(() => {
  window.location.hash = '#/simulate' // these tests drive the Path Fan form
  FakeWS.last = null
  useSimStore.setState({ ...initialSimState })
})

function route(h: (url: string) => Promise<Response> | null) {
  const f = vi.fn((url: string) => {
    if (url.startsWith('/api/health')) return resp(200, {})
    if (url.startsWith('/api/symbols') || url.startsWith('/api/engines')) return resp(200, [])
    return h(url) ?? resp(404, { detail: 'Not Found' })
  })
  vi.stubGlobal('fetch', f)
  return f
}

test('small run stays sync: estimate then POST /simulate, no background', async () => {
  const f = route((url) => {
    if (url === '/api/simulate/estimate') return resp(200, { est_seconds: 0.5 })
    if (url === '/api/simulate') return resp(200, SIM)
    return null
  })
  vi.stubGlobal('WebSocket', FakeWS)
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Run' }))
  await waitFor(() => expect(f.mock.calls.some((c) => c[0] === '/api/simulate')).toBe(true))
  expect(f.mock.calls.some((c) => String(c[0]).includes('background'))).toBe(false)
  expect(FakeWS.last).toBeNull()
})

test('big run goes background with progress, Cancel posts /runs/{id}/cancel and shows Cancelled', async () => {
  const f = route((url) => {
    if (url === '/api/simulate/estimate') return resp(200, { est_seconds: 90 })
    if (url === '/api/simulate?background=true') return resp(202, { run_id: 'r9', status: 'queued' })
    if (url === '/api/runs/r9/cancel') return resp(200, { run_id: 'r9', status: 'cancelled', cancelled: true })
    return null
  })
  vi.stubGlobal('WebSocket', FakeWS)
  useSimStore.setState({ n_paths: 50000, horizon: 500 })
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Run' }))
  await waitFor(() => expect(FakeWS.last).not.toBeNull())
  act(() => FakeWS.last!.emit({ run_id: 'r9', seq: 1, status: 'running', pct: 40, stage: 'simulating' }))
  expect(await screen.findByRole('progressbar')).toHaveAttribute('aria-valuenow', '40')
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(f.mock.calls.some((c) => c[0] === '/api/runs/r9/cancel')).toBe(true))
  act(() => FakeWS.last!.emit({ run_id: 'r9', seq: 2, status: 'cancelled', pct: 40, stage: 'cancelled', message: 'cancelled' }))
  expect(await screen.findByTestId('sim-cancelled')).toHaveTextContent('Cancelled')
  expect(screen.queryByText(/Simulation failed/)).toBeNull()
})

test('estimate 404: a huge request still goes background via the client heuristic', async () => {
  const f = route((url) => {
    if (url === '/api/simulate?background=true') return resp(202, { run_id: 'r1', status: 'queued' })
    return null
  })
  vi.stubGlobal('WebSocket', FakeWS)
  useSimStore.setState({ n_paths: 50000, horizon: 500 })
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Run' }))
  await waitFor(() => expect(f.mock.calls.some((c) => c[0] === '/api/simulate?background=true')).toBe(true))
})

test('backend down: the error panel shows how to start it', async () => {
  vi.stubGlobal('fetch', vi.fn(() => resp(502, undefined, 'Bad Gateway')))
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Run' }))
  expect(await screen.findByText(/dev\.ps1/, { selector: 'p' })).toBeInTheDocument()
})

// ---------- parseDetail list formatting ----------

import { parseDetail } from '../../src/api/client'

test('parseDetail lists at most 5 pydantic errors as field.path: message, then "and N more"', () => {
  const errs = Array.from({ length: 8 }, (_, i) => ({ loc: ['body', 'data', `f${i}`], msg: `bad ${i}`, type: 'x' }))
  const out = parseDetail(errs, 'fallback')
  expect(out).toBe('data.f0: bad 0; data.f1: bad 1; data.f2: bad 2; data.f3: bad 3; data.f4: bad 4; and 3 more')
  expect(parseDetail([{ loc: ['body', 'a', 0], msg: 'm' }], 'x')).toBe('a.0: m')
  expect(parseDetail('plain', 'x')).toBe('plain')
})

test('simulate runs in the background above a 10 s estimate', async () => {
  const f = route((url) => {
    if (url === '/api/simulate/estimate') return resp(200, { est_seconds: 12 })
    if (url === '/api/simulate?background=true') return resp(202, { run_id: 'r2', status: 'queued' })
    return null
  })
  vi.stubGlobal('WebSocket', FakeWS)
  useSimStore.setState({ n_paths: 50000, horizon: 500 })
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Run' }))
  await waitFor(() => expect(f.mock.calls.some((c) => c[0] === '/api/simulate?background=true')).toBe(true))
})
