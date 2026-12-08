import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  react: vi.fn(() => Promise.resolve()),
  purge: vi.fn(),
  relayout: vi.fn(() => Promise.resolve()),
  resize: vi.fn(),
}))
vi.mock('plotly.js-dist-min', () => {
  const api = { react: mocks.react, purge: mocks.purge, relayout: mocks.relayout, downloadImage: vi.fn(), Plots: { resize: mocks.resize } }
  return { default: api, ...api }
})

import type { SimResult } from '../../src/api/client'
import HomeView from '../../src/views/home'
import { HERO_REQUEST, matchesHero, resetHeroCache } from '../../src/views/home/useTerrain'

/** Deterministic GBM-like fan: n paths, `h`+1 steps, started at 100. */
function fan(n: number, h: number): number[][] {
  let s = 7
  const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296)
  return Array.from({ length: n }, () => {
    let p = 100
    return Array.from({ length: h + 1 }, (_, i) => (i === 0 ? 100 : (p *= 1 + (rnd() - 0.5) * 0.03)))
  })
}

function result(over: { sample?: boolean; paths?: number[][] } = {}): SimResult {
  const h = 126
  const paths = over.paths ?? fan(120, h)
  const q = (v: number) => Array.from({ length: h + 1 }, () => v)
  return {
    run_id: 'r1', request: { ...HERO_REQUEST },
    data: { symbol: 'SPY', asset_class: 'equity', source: over.sample ? 'sample' : 'yfinance', is_sample: !!over.sample, first: '2015-01-02', last: '2026-11-20', n_bars: 2900, periods_per_year: 252, warnings: [] },
    engine: 'gbm', S0: 100, horizon_days: h, n_paths: 2000,
    future_dates: Array.from({ length: h + 1 }, (_, i) => `d${i}`),
    quantiles: { p05: q(82), p50: q(104.5), p95: q(131) },
    display_paths: paths,
    terminal_hist: { edges: [], counts: [] }, terminal_kde: { x: [], y: [] },
    stats: { mean_terminal: 105, median_terminal: 104.5, std_terminal: 14, expected_return: 0.05, var95: 0.18, cvar95: 0.22, var99: 0.3, cvar99: 0.35, p_up: 0.634, max_drawdown_quantiles: {} },
    convergence: [], params: {}, warnings: [], runtime_ms: 5, seed: 42,
  } as unknown as SimResult
}

const RUNS = [
  { run_id: 'a', kind: 'forecast', status: 'done', symbol: 'SPY', method: 'random_walk,drift', seed: 42, created_at: new Date().toISOString(), request_hash: 'x', label: '' },
  { run_id: 'b', kind: 'backtest', status: 'error', symbol: 'BTC/USD', method: 'cpcv', seed: 1, created_at: new Date(Date.now() - 3 * 3600_000).toISOString(), request_hash: 'y', label: '' },
]

const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } }))
let fetchMock: ReturnType<typeof vi.fn>

function setup(impl?: (url: string) => Promise<Response>) {
  fetchMock = vi.fn(impl ?? ((url: string) => (url.startsWith('/api/runs') ? json(RUNS) : json(result()))))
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

beforeEach(() => {
  resetHeroCache()
  mocks.react.mockClear()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Home view', () => {
  it('runs one real GBM simulation of SPY through the API and draws a 3D terrain from the returned paths', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never) // pretend WebGL exists
    setup()
    mount()
    await waitFor(() => expect(mocks.react).toHaveBeenCalled(), { timeout: 5000 })
    const sims = fetchMock.mock.calls.filter((c) => String(c[0]) === '/api/simulate')
    expect(sims).toHaveLength(1)
    const body = JSON.parse(sims[0][1].body)
    expect(body.data.symbol).toBe('SPY')
    expect(body.engine).toBe('gbm')
    expect(body.horizon_days).toBe(126)
    const fig = mocks.react.mock.calls[0] as unknown as [HTMLElement, { type: string; z?: number[][] }[], { scene: unknown }]
    const types = fig[1].map((d) => d.type)
    expect(types).toContain('surface')
    expect(types).toContain('scatter3d')
    const surf = fig[1].find((d) => d.type === 'surface')!
    expect(surf.z!.length).toBe(90) // price bins
    expect(surf.z![0].length).toBeLessThanOrEqual(70)
    expect(fig[2].scene).toBeTruthy()
  })

  it('without WebGL the same grid is drawn as a flat heatmap (still real data)', async () => {
    setup()
    mount()
    await waitFor(() => expect(mocks.react).toHaveBeenCalled(), { timeout: 5000 })
    const fig = mocks.react.mock.calls[0] as unknown as [HTMLElement, { type: string }[]]
    expect(fig[1][0].type).toBe('heatmap')
    expect(fig[1].some((d) => d.type === 'surface')).toBe(false)
    expect((await screen.findByTestId('terrain-chart')).getAttribute('data-mode')).toBe('2d-fallback')
  })

  it('shows the source and date, real numbers from the response, and no SAMPLE badge for real data', async () => {
    setup()
    mount()
    const card = await screen.findByTestId('home-terrain')
    await waitFor(() => expect(within(card).getByText('Yahoo Finance, SPY, data to 20 November 2026')).toBeInTheDocument())
    // the detail that used to be a paragraph lives in the info tooltip
    expect(screen.getAllByRole('tooltip', { hidden: true }).map((t) => t.textContent).join(' ')).toMatch(/120 display paths from 2,000 simulated/)
    expect(within(card).queryByText('SAMPLE')).toBeNull()
    const stats = screen.getAllByTestId('home-stat')
    expect(stats).toHaveLength(3)
    expect(stats[0]).toHaveTextContent('$104.50')
    expect(stats[0]).toHaveTextContent('+4.5%')
    expect(stats[1]).toHaveTextContent('$82.00 to $131.00')
    expect(stats[1].textContent).not.toMatch(/[–—]/)
    expect(stats[2]).toHaveTextContent('63.4%')
    // accessible summary of the terrain
    expect(screen.getByRole('img', { name: /density of 120 simulated paths over 126 trading days/ })).toBeInTheDocument()
  })

  it('shows the SAMPLE badge when the API says the data is sample', async () => {
    setup((url) => (url.startsWith('/api/runs') ? json([]) : json(result({ sample: true }))))
    mount()
    const card = await screen.findByTestId('home-terrain')
    await waitFor(() => expect(within(card).getByText('SAMPLE')).toBeInTheDocument())
    expect(within(card).getByText(/Sample Data, SPY/)).toBeInTheDocument()
  })

  it('simulates once per session: a remount reuses the result and it is cached in sessionStorage', async () => {
    setup()
    const first = mount()
    await screen.findByTestId('terrain-chart')
    await waitFor(() => expect(sessionStorage.getItem('omega-home-terrain-v1')).not.toBeNull())
    first.unmount()
    mount()
    await screen.findByTestId('terrain-chart')
    expect(fetchMock.mock.calls.filter((c) => String(c[0]) === '/api/simulate')).toHaveLength(1)
  })

  it('reuses a fresh saved SPY/gbm run from Run History instead of simulating again', async () => {
    const today = new Date().toISOString().slice(0, 10)
    const saved = result()
    saved.data.last = today
    const hist = [{ ...RUNS[0], run_id: 'sim1', kind: 'simulate', status: 'done', symbol: 'SPY', method: 'gbm' }]
    setup((url) => {
      if (url.startsWith('/api/runs/sim1')) return json(saved)
      if (url.startsWith('/api/runs')) return json(hist)
      return json(result())
    })
    mount()
    await waitFor(() => expect(mocks.react).toHaveBeenCalled(), { timeout: 5000 })
    expect(fetchMock.mock.calls.filter((c) => String(c[0]) === '/api/simulate')).toHaveLength(0)
    expect(fetchMock.mock.calls.some((c) => String(c[0]).startsWith('/api/runs/sim1'))).toBe(true)
  })

  it('simulates when the saved run is stale or has other parameters', async () => {
    const stale = result()
    stale.data.last = '2020-01-01'
    const other = result()
    other.request = { ...other.request, seed: 7 }
    expect(matchesHero(stale)).toBe(false)
    expect(matchesHero(other)).toBe(false)
    const hist = [{ ...RUNS[0], run_id: 'sim1', kind: 'simulate', status: 'done', symbol: 'SPY', method: 'gbm' }]
    setup((url) => {
      if (url.startsWith('/api/runs/sim1')) return json(stale)
      if (url.startsWith('/api/runs')) return json(hist)
      return json(result())
    })
    mount()
    await waitFor(() => expect(mocks.react).toHaveBeenCalled(), { timeout: 5000 })
    expect(fetchMock.mock.calls.filter((c) => String(c[0]) === '/api/simulate')).toHaveLength(1)
  })

  it('offers three Start here journeys with a two word label and a short line each, each linking to its hash route', async () => {
    setup()
    mount()
    const cards = await screen.findAllByTestId('journey-card')
    expect(cards.map((c) => c.getAttribute('href'))).toEqual(['#/forecast', '#/backtest', '#/compare'])
    expect(cards[0]).toHaveTextContent('Explore forecasts')
    expect(cards[1]).toHaveTextContent('Test strategies')
    expect(cards[2]).toHaveTextContent('Compare models')
    for (const c of cards) {
      expect(c).toHaveClass('lift', 'press')
      expect(c.querySelector('[data-testid="journey-line"]')!.textContent!.trim().split(/\s+/).length).toBeLessThanOrEqual(3) // one short line
      expect(c.querySelector('svg')).not.toBeNull() // with an icon
      expect(c.querySelector('[data-testid="group-art"]')).not.toBeNull() // on a soft wash in its group hue
    }
  })

  it('keeps the welcome plate short: a headline of six words or fewer, one line, a button, a tour link and the product shot', async () => {
    setup()
    mount()
    const plate = await screen.findByTestId('hero-plate')
    const h1 = within(plate).getByRole('heading', { level: 1 })
    expect(h1.textContent!.trim().split(/\s+/).length).toBeLessThanOrEqual(6)
    expect(plate.querySelectorAll('p')).toHaveLength(1)
    expect(screen.getByTestId('tagline').textContent!.trim().split(/\s+/).length).toBeLessThanOrEqual(8)
    const links = within(plate).getAllByRole('link')
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['#/simulate', '#/intro'])
    expect(screen.getByTestId('tour-link')).toHaveTextContent('New here? Take the tour')
    expect(plate).toHaveTextContent('Research only') // one quiet pill, so the disclaimer is inside the view
  })

  it('has a Your gallery strip: a friendly line when empty, linking to the gallery', async () => {
    setup()
    mount()
    const strip = await screen.findByTestId('gallery-strip')
    expect(strip).toHaveTextContent('Nothing here yet.')
    expect(within(strip).getByRole('link', { name: /Open the gallery/ })).toHaveAttribute('href', '#/gallery')
  })

  it('draws the product shot as an aria-hidden canvas with no text', async () => {
    setup()
    mount()
    const art = await screen.findByTestId('hero-art')
    expect(art.textContent).toBe('')
    expect(art.querySelector('canvas')).toHaveAttribute('aria-hidden', 'true')
  })

  it('shows the three stat tiles at once (skeleton values) while the simulation is still running, then real numbers', async () => {
    setup((url) => (url.startsWith('/api/runs') ? json([]) : new Promise<Response>(() => undefined)))
    mount()
    const pending = await screen.findAllByTestId('home-stat-pending')
    expect(pending).toHaveLength(3)
    expect(pending[0]).toHaveTextContent('Middle price')
    expect(within(pending[0]).getByRole('status', { name: 'Loading value' })).toBeInTheDocument()
    expect(screen.queryAllByTestId('home-stat')).toHaveLength(0)
  })

  it('primary links are plain button looking links (ButtonLink): no ripple, no magnetic pull', async () => {
    setup()
    mount()
    const link = await screen.findByRole('link', { name: /Open Path Fan/ })
    expect(link).toHaveAttribute('href', '#/simulate')
    expect(link).toHaveClass('btn', 'btn-primary')
    fireEvent.pointerDown(link, { clientX: 5, clientY: 5 })
    expect(link).not.toHaveAttribute('data-ripple')
  })

  it('has a visible Pause / Play automatic rotation button on the terrain card, and Home shows 3 numbers', async () => {
    setup()
    mount()
    const card = await screen.findByTestId('home-terrain')
    const pause = await within(card).findByRole('button', { name: 'Pause automatic rotation' })
    expect(pause).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(pause)
    const play = within(card).getByRole('button', { name: 'Play automatic rotation' })
    expect(play).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(play)
    expect(within(card).getByRole('button', { name: 'Pause automatic rotation' })).toBeInTheDocument()
    expect(screen.getAllByTestId('home-stat')).toHaveLength(3)
    // the disclaimer is one quiet pill in the hero
    expect(screen.getAllByText('Research only')).toHaveLength(1)
  })

  it('lists recent runs from /runs and says so when there are none', async () => {
    setup()
    const first = mount()
    const rows = await screen.findAllByTestId('recent-run')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('SPY')
    expect(rows[0]).toHaveTextContent('Forecast')
    expect(rows[0]).toHaveTextContent('Done')
    expect(rows[0]).toHaveTextContent('Random Walk, Drift')
    expect(rows[1]).toHaveTextContent('BTC/USD')
    expect(rows[1]).toHaveTextContent('Error')
    expect(rows[1].textContent).not.toMatch(/_/)
    first.unmount()

    setup((url) => (url.startsWith('/api/runs') ? json([]) : json(result())))
    mount()
    expect(await screen.findByText('No runs yet.')).toBeInTheDocument()
  })

  it('backend down: an honest error with Retry, no invented chart', async () => {
    setup(() => Promise.reject(new TypeError('offline')))
    mount()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Could not load the live terrain')
    expect(mocks.react).not.toHaveBeenCalled()
    expect(await screen.findByText(/Could not load recent runs/)).toBeInTheDocument()
    // Retry runs the simulation again
    setup()
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(mocks.react).toHaveBeenCalled(), { timeout: 5000 })
  })

  it('a result with too few paths says so instead of drawing', async () => {
    setup((url) => (url.startsWith('/api/runs') ? json([]) : json(result({ paths: [] }))))
    mount()
    expect(await screen.findByText(/too few paths to draw a terrain/)).toBeInTheDocument()
    expect(mocks.react).not.toHaveBeenCalled()
  })
})
