import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { SimResult } from '../../src/api/client'
import HomeView from '../../src/views/home'

function result(over: { sample?: boolean } = {}): SimResult {
  const h = 126
  const q = (v: number) => Array.from({ length: h + 1 }, () => v)
  return {
    run_id: 'sim1',
    request: { data: { symbol: 'SPY', source: 'auto' }, engine: 'gbm', horizon_days: h, n_paths: 2000, seed: 42 },
    data: { symbol: 'SPY', asset_class: 'equity', source: over.sample ? 'sample' : 'yfinance', is_sample: !!over.sample, first: '2015-01-02', last: '2026-11-20', n_bars: 2900, periods_per_year: 252, warnings: [] },
    engine: 'gbm', S0: 100, horizon_days: h, n_paths: 2000,
    future_dates: Array.from({ length: h + 1 }, (_, i) => `d${i}`),
    quantiles: { p05: q(82), p50: q(104.5), p95: q(131) },
    display_paths: [],
    terminal_hist: { edges: [], counts: [] }, terminal_kde: { x: [], y: [] },
    stats: { mean_terminal: 105, median_terminal: 104.5, std_terminal: 14, expected_return: 0.05, var95: 0.18, cvar95: 0.22, var99: 0.3, cvar99: 0.35, p_up: 0.634, max_drawdown_quantiles: {} },
    convergence: [], params: {}, warnings: [], runtime_ms: 5, seed: 42,
  } as unknown as SimResult
}

const RUNS = [
  { run_id: 'a', kind: 'forecast', status: 'done', symbol: 'SPY', method: 'random_walk,drift', seed: 42, created_at: new Date().toISOString(), request_hash: 'x', label: '' },
  { run_id: 'b', kind: 'backtest', status: 'error', symbol: 'BTC/USD', method: 'cpcv', seed: 1, created_at: new Date(Date.now() - 3 * 3600_000).toISOString(), request_hash: 'y', label: '' },
]
const SIM_RUN = { ...RUNS[0], run_id: 'sim1', kind: 'simulate', method: 'gbm' }

const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } }))
let fetchMock: ReturnType<typeof vi.fn>

function setup(impl?: (url: string) => Promise<Response>) {
  fetchMock = vi.fn(impl ?? ((url: string) => (url.startsWith('/api/runs/sim1') ? json(result()) : url.startsWith('/api/runs') ? json([SIM_RUN, ...RUNS]) : json({}))))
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

describe('Home view', () => {
  it('shows real numbers from the last finished simulation and never starts a simulation itself', async () => {
    setup()
    mount()
    await waitFor(() => expect(screen.getAllByTestId('home-stat')).toHaveLength(3))
    const stats = screen.getAllByTestId('home-stat')
    expect(stats[0]).toHaveTextContent('$104.50')
    expect(stats[0]).toHaveTextContent('+4.5%')
    expect(stats[0]).toHaveTextContent('Half of the paths end above this.')
    expect(stats[1]).toHaveTextContent('Nine in ten paths end inside it.')
    expect(stats[2]).toHaveTextContent('Paths that finish above the start.')
    expect(stats[1]).toHaveTextContent('$82.00 to $131.00')
    expect(stats[1].textContent).not.toMatch(/[–—]/)
    expect(stats[2]).toHaveTextContent('63.4%')
    expect(screen.getByText(/SPY, Geometric Brownian Motion, data to 20 November 2026/)).toBeInTheDocument()
    expect(screen.queryByText('SAMPLE')).toBeNull()
    expect(fetchMock.mock.calls.filter((c) => String(c[0]) === '/api/simulate')).toHaveLength(0)
    expect(fetchMock.mock.calls.some((c) => String(c[0]).startsWith('/api/runs/sim1'))).toBe(true)
  })

  it('shows the SAMPLE badge when the stored result is sample data', async () => {
    setup((url) => (url.startsWith('/api/runs/sim1') ? json(result({ sample: true })) : json([SIM_RUN])))
    mount()
    await waitFor(() => expect(screen.getAllByTestId('home-stat')).toHaveLength(3))
    expect(screen.getAllByText('SAMPLE')).toHaveLength(1)
  })

  it('has no 3D terrain, no hero art and no Plotly chart', async () => {
    setup()
    const { container } = mount()
    await screen.findAllByTestId('home-stat')
    expect(screen.queryByTestId('home-terrain')).toBeNull()
    expect(screen.queryByTestId('hero-art')).toBeNull()
    expect(screen.queryByTestId('terrain-chart')).toBeNull()
    expect(container.querySelector('canvas')).toBeNull()
  })

  it('shows an empty state with one button when there is no finished simulation', async () => {
    setup((url) => json(url.startsWith('/api/runs') ? RUNS : {}))
    mount()
    const empty = await screen.findByTestId('home-empty')
    expect(empty).toHaveTextContent('No simulation yet')
    expect(within(empty).getByRole('button', { name: 'Run a simulation' })).toBeInTheDocument()
    expect(screen.queryAllByTestId('home-stat')).toHaveLength(0)
  })

  it('shows the three stat cards at once (skeleton values) while the data is loading', async () => {
    setup(() => new Promise<Response>(() => undefined))
    mount()
    const pending = await screen.findAllByTestId('home-stat-pending')
    expect(pending).toHaveLength(3)
    expect(pending[0]).toHaveTextContent('Middle price')
    expect(within(pending[0]).getByRole('status', { name: 'Loading value' })).toBeInTheDocument()
    expect(screen.queryAllByTestId('home-stat')).toHaveLength(0)
  })

  it('offers three Start here cards with a two word label and a short line each, linking to their hash route', async () => {
    setup()
    mount()
    const cards = await screen.findAllByTestId('journey-card')
    expect(cards.map((c) => c.getAttribute('href'))).toEqual(['#/forecast', '#/backtest', '#/compare'])
    expect(cards[0]).toHaveTextContent('Explore forecasts')
    expect(cards[1]).toHaveTextContent('Test strategies')
    expect(cards[2]).toHaveTextContent('Compare models')
    for (const c of cards) {
      expect(c).toHaveClass('card', 'card-interactive')
      expect(c.querySelector('[data-testid="journey-line"]')!.textContent!.trim().split(/\s+/).length).toBeLessThanOrEqual(3)
      expect(c.querySelector('svg')).not.toBeNull()
      expect(c.querySelector('[data-testid="group-art"]')).toBeNull()
    }
  })

  it('has a page title, one primary button, a tour link and the Research only chip', async () => {
    setup()
    mount()
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument()
    const primary = screen.getByRole('link', { name: 'Run a simulation' })
    expect(primary).toHaveAttribute('href', '#/simulate?run=1')
    expect(screen.queryByRole('link', { name: /Open Path Fan/ })).toBeNull()
    expect(screen.getByTestId('tour-link')).toHaveAttribute('href', '#/intro')
    expect(screen.getByTestId('tour-link')).toHaveTextContent('New here? Take the tour')
    expect(screen.getAllByText('Research only')).toHaveLength(1)
  })

  it('lists recent runs from /runs and says so when there are none', async () => {
    setup()
    const first = mount()
    const rows = await screen.findAllByTestId('recent-run')
    expect(rows).toHaveLength(3)
    expect(rows[1]).toHaveTextContent('SPY')
    expect(rows[1]).toHaveTextContent('Forecast')
    expect(rows[1]).toHaveTextContent('Done')
    expect(rows[1]).toHaveTextContent('Random Walk, Drift')
    expect(rows[2]).toHaveTextContent('BTC/USD')
    expect(rows[2]).toHaveTextContent('Error')
    expect(rows[2].textContent).not.toMatch(/_/)
    first.unmount()

    setup((url) => json(url.startsWith('/api/runs') ? [] : {}))
    mount()
    expect(await screen.findByText('No runs yet.')).toBeInTheDocument()
  })

  it('backend down: an honest error with Retry for the last simulation, and a line for the recent runs', async () => {
    setup(() => Promise.reject(new TypeError('offline')))
    mount()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Could not load the last simulation')
    expect(await screen.findByText(/Could not load recent runs/)).toBeInTheDocument()
    expect(within(alert).getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })
})
