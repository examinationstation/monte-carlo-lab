import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { SimResult } from '../../src/api/client'
import HomeView from '../../src/views/home'

function result(symbol = 'SPY', sample = false): SimResult {
  const h = 252
  const q = (v: number) => Array.from({ length: h + 1 }, () => v)
  return {
    run_id: `sim-${symbol}`,
    request: { data: { symbol, source: 'auto' }, engine: 'gbm', horizon_days: h, n_paths: 10000, seed: 42 },
    data: { symbol, asset_class: 'equity', source: sample ? 'sample' : 'yfinance', is_sample: sample, first: '2015-01-02', last: '2026-11-20', n_bars: 2900, periods_per_year: 252, warnings: [] },
    engine: 'gbm', S0: 100, horizon_days: h, n_paths: 10000,
    future_dates: Array.from({ length: h + 1 }, (_, i) => `2026-11-${String(1 + (i % 28)).padStart(2, '0')}`),
    quantiles: { p05: q(82), p50: q(104.5), p95: q(131) },
    display_paths: [], history_dates: [], history_close: [],
    terminal_hist: { edges: [80, 100, 120], counts: [10, 20] }, terminal_kde: { x: [], y: [] },
    stats: { mean_terminal: 105, median_terminal: 104.5, std_terminal: 14, expected_return: 0.05, var95: 0.18, cvar95: 0.22, var99: 0.3, cvar99: 0.35, p_up: 0.634, max_drawdown_quantiles: {} },
    convergence: [], params: {}, warnings: [], runtime_ms: 5, seed: 42,
  } as unknown as SimResult
}

/** 300 daily closes growing 0.1 percent a day, with a 10 percent dip in the middle. */
function series(symbol: string, sample = false) {
  const close = Array.from({ length: 300 }, (_, i) => 100 * 1.001 ** i * (i >= 100 && i < 130 ? 0.9 : 1))
  return {
    info: { symbol, asset_class: 'equity', source: sample ? 'sample' : 'yfinance', is_sample: sample, first: '2025-01-02', last: new Date().toISOString().slice(0, 10), n_bars: 300, periods_per_year: 252, warnings: [] },
    dates: close.map((_, i) => `d${i}`),
    close,
  }
}

const RUNS = [
  { run_id: 'a', kind: 'forecast', status: 'done', symbol: 'SPY', method: 'random_walk,drift', seed: 42, created_at: new Date().toISOString(), request_hash: 'x', label: '' },
  { run_id: 'b', kind: 'backtest', status: 'error', symbol: 'BTC/USD', method: 'cpcv', seed: 1, created_at: new Date(Date.now() - 3 * 3600_000).toISOString(), request_hash: 'y', label: '' },
]

const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } }))
let fetchMock: ReturnType<typeof vi.fn>

interface Opts { sample?: boolean; fail?: (url: string) => boolean }
function setup(o: Opts = {}) {
  fetchMock = vi.fn((url: string, init?: RequestInit) => {
    if (o.fail?.(url)) return Promise.reject(new TypeError('offline'))
    if (url.startsWith('/api/health')) return json({ status: 'ok' })
    if (url.startsWith('/api/engines')) return json([{ name: 'gbm' }, { name: 'heston' }, { name: 'garch' }])
    if (url.startsWith('/api/models')) return json([{ name: 'random_walk', available: true }, { name: 'drift', available: true }, { name: 'x', available: false }])
    if (url.startsWith('/api/backtest/strategies')) return json([{ name: 'buy_hold' }, { name: 'sma_cross' }])
    if (url.startsWith('/api/runs')) return json(RUNS)
    if (url.startsWith('/api/data')) return json(series(new URL(url, 'http://x').searchParams.get('symbol') ?? 'SPY', o.sample))
    if (url.startsWith('/api/simulate') && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as { data: { symbol: string } }
      return json(result(body.data.symbol, o.sample))
    }
    return json({})
  })
  vi.stubGlobal('fetch', fetchMock)
}
function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <HomeView />
    </QueryClientProvider>,
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Dashboard (home view)', () => {
  it('shows computed metrics for the focus asset and the real counts', async () => {
    setup()
    mount()
    await waitFor(() => expect(screen.getByTestId('m-dd')).toHaveTextContent('−'))
    // growth 1.001^k with a 10 percent dip: the drawdown over the last year window is the dip
    expect(screen.getByTestId('m-last')).toHaveTextContent(/^\$\d/)
    expect(screen.getByTestId('m-vol').textContent).toMatch(/%$/)
    expect(await screen.findByTestId('count-engines')).toHaveTextContent('3')
    expect(await screen.findByTestId('count-models')).toHaveTextContent('2') // the unavailable model is not counted
    const counts = await waitFor(() => {
      const c = screen.getAllByTestId('explore-count').map((e) => e.textContent)
      expect(c.slice(0, 4)).toEqual(['3', '3', '2', '2'])
      return c
    })
    expect(counts).toHaveLength(5)
  })

  it('watchlist lists five assets with last close and a 1y return, and a click switches the hero asset and simulates it', async () => {
    setup()
    mount()
    const rows = await screen.findAllByTestId('watch-row')
    expect(rows).toHaveLength(5)
    await waitFor(() => expect(rows[0]).toHaveTextContent(/1y\s*\+/))
    fireEvent.click(rows[1]) // QQQ
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('QQQ'))
    await waitFor(() => expect(screen.getByTestId('hero-caption')).toHaveTextContent('QQQ'))
    const sims = fetchMock.mock.calls.filter((c) => String(c[0]).startsWith('/api/simulate')).map((c) => JSON.parse(String((c[1] as RequestInit).body)).data.symbol)
    expect(sims).toEqual(expect.arrayContaining(['SPY', 'QQQ']))
    // switching back is served from the cache
    fireEvent.click(rows[0])
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('SPY'))
    const after = fetchMock.mock.calls.filter((c) => String(c[0]).startsWith('/api/simulate')).length
    expect(after).toBe(sims.length)
  })

  it('runs the hero simulation with the app defaults and never labels data SAMPLE unless the API does', async () => {
    setup()
    mount()
    const caption = await screen.findByTestId('hero-caption')
    expect(caption).toHaveTextContent('10,000 paths, 252 days, seed 42')
    const body = JSON.parse(String((fetchMock.mock.calls.find((c) => String(c[0]).startsWith('/api/simulate'))![1] as RequestInit).body))
    expect(body).toMatchObject({ engine: 'gbm', horizon_days: 252, n_paths: 10000, seed: 42 })
    expect(screen.queryByText('SAMPLE')).toBeNull()
  })

  it('shows the plain English verdict and re-simulates over the chosen look-ahead, carried into the Run simulation link', async () => {
    setup()
    mount()
    await waitFor(() => expect(screen.getByTestId('hero-verdict')).toHaveTextContent('In 63 of 100 simulated paths SPY ends higher after 1 year.'))
    fireEvent.click(screen.getByRole('radio', { name: '3 months' }))
    await waitFor(() => {
      const bodies = fetchMock.mock.calls.filter((c) => String(c[0]).startsWith('/api/simulate')).map((c) => JSON.parse(String((c[1] as RequestInit).body)))
      expect(bodies.map((b) => b.horizon_days)).toContain(63)
    })
    expect(screen.getByRole('link', { name: 'Run simulation' })).toHaveAttribute('href', '#/simulate?s=SPY&h=63&run=1')
  })

  it('labels SAMPLE data wherever it is shown', async () => {
    setup({ sample: true })
    mount()
    await screen.findByTestId('hero-caption')
    expect(screen.getAllByText('SAMPLE').length).toBeGreaterThanOrEqual(2)
  })

  it('has one h1, a primary Run simulation link, the tour link, the latest run and the Research only chip', async () => {
    setup()
    mount()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'Run simulation' })).toHaveAttribute('href', '#/simulate?s=SPY&h=252&run=1')
    expect(screen.getByTestId('tour-link')).toHaveAttribute('href', '#/intro')
    const latest = await screen.findByTestId('latest-run')
    expect(latest).toHaveTextContent('SPY')
    expect(latest).toHaveTextContent('Forecast')
    expect(latest.textContent).not.toMatch(/_/)
    expect(screen.getByText('Research only')).toBeInTheDocument()
  })

  it('shows a skeleton per panel while loading', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)))
    mount()
    expect(screen.getByRole('status', { name: 'Simulating SPY' })).toBeInTheDocument()
    expect(screen.getByRole('status', { name: 'Loading metrics' })).toBeInTheDocument()
    expect(screen.getByRole('status', { name: 'Loading volatility' })).toBeInTheDocument()
    expect(screen.getByRole('status', { name: 'Loading distribution' })).toBeInTheDocument()
  })

  it('one failed endpoint does not blank the page: only its panel shows an error', async () => {
    setup({ fail: (u) => u.startsWith('/api/simulate') })
    mount()
    expect(await screen.findByText('Could not simulate SPY')).toBeInTheDocument()
    expect(await screen.findByTestId('m-last')).toBeInTheDocument() // metrics still load
    expect(screen.getAllByTestId('watch-row')).toHaveLength(5)
    expect(screen.getByTestId('dash-explore')).toBeInTheDocument()
  })

  it('backend down: every data panel reports its own error with a Retry, with no invented numbers', async () => {
    setup({ fail: () => true })
    mount()
    await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThanOrEqual(3))
    expect(within(screen.getByTestId('dash-metrics')).getByRole('button', { name: 'Retry' })).toBeInTheDocument()
    expect(screen.queryByTestId('m-last')).toBeNull()
    expect(screen.getAllByTestId('explore-count').map((e) => e.textContent).slice(0, 4)).toEqual(['n/a', 'n/a', 'n/a', 'n/a'])
  })

  it('a short series gives n/a for the 1y return instead of a number', async () => {
    setup()
    const base = fetchMock as unknown as (u: string, i?: RequestInit) => Promise<Response>
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (url.startsWith('/api/data')) {
        const s = series('SPY')
        return json({ ...s, dates: s.dates.slice(0, 50), close: s.close.slice(0, 50) })
      }
      return base(url, init)
    }))
    mount()
    const rows = await screen.findAllByTestId('watch-row')
    await waitFor(() => expect(rows[0]).toHaveTextContent('1y return n/a'))
  })
})
