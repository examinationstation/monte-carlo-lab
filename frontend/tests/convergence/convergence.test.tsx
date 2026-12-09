import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  react: vi.fn(() => Promise.resolve()),
  purge: vi.fn(),
  downloadImage: vi.fn(() => Promise.resolve('')),
  resize: vi.fn(),
  engines: [] as unknown[],
}))
vi.mock('plotly.js-dist-min', () => {
  const api = { react: mocks.react, purge: mocks.purge, downloadImage: mocks.downloadImage, Plots: { resize: mocks.resize } }
  return { default: api, ...api }
})
vi.mock('../../src/views/useEngines', () => ({ useEngines: () => mocks.engines }))

import { api, ApiError, type EngineInfo, type SimRequest, type SimResult } from '../../src/api/client'
import { useResultStore } from '../../src/state/resultStore'
import ConvergenceView, { compareRows, seedMetrics, seedRequests, variantRequest } from '../../src/views/convergence'
import { compareFigure, meanBandFigure, referenceSE, seFigure, seedFigure, spread, tailStdError, varianceReduction } from '../../src/charts/convergence/figures'

const NS = [128, 256, 512, 1024, 2048, 4096]
const convergence = (se1: number, mean = 100) => NS.map((n) => ({ n, mean, std_error: se1 / Math.sqrt(n) }))

function sim(over: Partial<SimResult> & { req?: Partial<SimRequest>; se1?: number; mean?: number; p_up?: number; var95?: number } = {}): SimResult {
  const req = { data: { symbol: 'SPY' }, engine: 'gbm', horizon_days: 252, n_paths: 100000, seed: 42, qmc: false, antithetic: false, ...over.req } as SimRequest
  return {
    run_id: 'r1', request: req,
    data: { symbol: 'SPY', asset_class: 'equity', source: 'yfinance', is_sample: false, first: '2015-01-01', last: '2025-01-01', n_bars: 2516, periods_per_year: 252, warnings: [] },
    engine: req.engine ?? 'gbm', S0: 100, horizon_days: 252, n_paths: req.n_paths ?? 4096, future_dates: ['2025-01-01'],
    quantiles: {}, display_paths: [], terminal_hist: { edges: [], counts: [] }, terminal_kde: { x: [], y: [] },
    stats: { mean_terminal: over.mean ?? 100, median_terminal: 100, std_terminal: 20, expected_return: 0, var95: over.var95 ?? 0.2, cvar95: 0.3, var99: 0.4, cvar99: 0.5, p_up: over.p_up ?? 0.55, max_drawdown_quantiles: {} },
    convergence: convergence(over.se1 ?? 20, over.mean ?? 100), params: {}, history_dates: [], history_close: [],
    warnings: [], runtime_ms: 5, seed: req.seed ?? 42,
  } as unknown as SimResult
}

const engine = (name: string, anti: boolean, qmc: boolean): EngineInfo =>
  ({ name, available: true, param_keys: [], supports_antithetic: anti, supports_qmc: qmc, multi_asset: false, description: '' }) as EngineInfo

beforeEach(() => {
  mocks.engines = [engine('gbm', true, true), engine('garch', false, false)]
  useResultStore.setState({ lastSim: null })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => null) as unknown as HTMLCanvasElement['getContext'])
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('maths', () => {
  it('reference line is 1/sqrt(n) anchored at the first point', () => {
    const pts = [{ n: 100, mean: 0, std_error: 2 }, { n: 400, mean: 0, std_error: 5 }, { n: 10000, mean: 0, std_error: 1 }]
    const ref = referenceSE(pts)
    expect(ref[0]).toBe(2)
    expect(ref[1]).toBeCloseTo(1) // 2 * sqrt(100/400)
    expect(ref[2]).toBeCloseTo(0.2) // 2 * sqrt(100/10000)
    expect(referenceSE([])).toEqual([])
  })
  it('variance reduction is (SE_base / SE_run)^2', () => {
    expect(varianceReduction(2, 1)).toBe(4)
    expect(varianceReduction(1, 1)).toBe(1)
    expect(varianceReduction(1, 2)).toBe(0.25)
    expect(varianceReduction(1, 0)).toBeNull()
    expect(varianceReduction(NaN, 1)).toBeNull()
  })
  it('tailStdError uses the largest n; spread gives sample sd and CV', () => {
    expect(tailStdError([{ n: 10, mean: 1, std_error: 9 }, { n: 1000, mean: 1, std_error: 0.5 }, { n: 100, mean: 1, std_error: 3 }])).toBe(0.5)
    expect(tailStdError([])).toBeNull()
    const s = spread([2, 4, 4, 4, 5, 5, 7, 9]) // classic: mean 5, sample sd sqrt(32/7)
    expect(s.mean).toBe(5)
    expect(s.sd).toBeCloseTo(Math.sqrt(32 / 7))
    expect(s.cv).toBeCloseTo(Math.sqrt(32 / 7) / 5)
    expect(spread([3]).cv).toBeNull()
    expect(spread([-1, 1]).cv).toBeNull() // zero mean
  })
  it('figures: log-log axes, reference trace, band, seed panels', () => {
    const pts = convergence(10)
    const se = seFigure(pts)!
    expect(se.layout.xaxis.type).toBe('log')
    expect(se.layout.yaxis.type).toBe('log')
    expect(se.data[1].name).toContain('one over the square root of n')
    expect(se.data[1].y[0]).toBeCloseTo(pts[0].std_error)
    expect(seFigure([])).toBeNull()
    const mb = meanBandFigure(pts)!
    expect(mb.data[0].y[0]).toBeCloseTo(100 + 2 * pts[0].std_error)
    expect(mb.data[1].y[0]).toBeCloseTo(100 - 2 * pts[0].std_error)
    const sf = seedFigure(seedMetrics([sim(), sim({ mean: 101 })]))!
    expect(sf.data).toHaveLength(3)
    expect(sf.data[1].xaxis).toBe('x2')
  })
  it('compare figure: series i uses categorical token i and dash pattern i', () => {
    const pts = convergence(5)
    const f = compareFigure([{ name: 'a', points: pts }, { name: 'b', points: pts }, { name: 'c', points: pts }])!
    expect(f.data.map((d) => d.line.dash)).toEqual(['solid', 'dot', 'dash'])
    expect(new Set(f.data.map((d) => d.line.color)).size).toBe(3)
    expect(compareFigure([])).toBeNull()
  })
  it('compareRows computes the factor against the pseudo run; requests keep symbol/engine/horizon', () => {
    const rows = compareRows({ pseudo: sim({ se1: 20 }), antithetic: sim({ se1: 10 }), qmc: sim({ se1: 5 }) })
    expect(rows.map((r) => r.vr)).toEqual([1, 4, 16])
    expect(compareRows({ qmc: sim() })[0].vr).toBeNull() // no baseline
    const base = sim({ req: { engine: 'garch', horizon_days: 30 } }).request as SimRequest
    const q = variantRequest(base, 'qmc', 4096)
    expect(q).toMatchObject({ engine: 'garch', horizon_days: 30, n_paths: 4096, qmc: true, antithetic: false })
    expect(q.data.symbol).toBe('SPY')
    const seeds = seedRequests(base, 4, 1024)
    expect(seeds.map((s) => s.req.seed)).toEqual([42, 43, 44, 45])
  })
})

describe('ConvergenceView', () => {
  it('shows an EmptyState without lastSim', () => {
    render(<ConvergenceView />)
    expect(screen.getByTestId('empty-state')).toHaveTextContent('No simulation yet')
    fireEvent.click(screen.getByRole('button', { name: 'Go to Simulate' }))
    expect(location.hash).toBe('#/simulate')
  })

  it('renders the std error and mean band charts from lastSim.convergence', () => {
    useResultStore.setState({ lastSim: sim() })
    render(<ConvergenceView />)
    expect(screen.getByTestId('se-chart')).toBeInTheDocument()
    expect(screen.getByTestId('mean-band-chart')).toBeInTheDocument()
    const first = mocks.react.mock.calls.map((c) => (c as unknown[])[1] as { name?: string }[]).find((d) => d[0]?.name === 'Standard error')!
    expect(first[1].name).toContain('one over the square root of n')
  })

  it('handles a run with no convergence data', () => {
    useResultStore.setState({ lastSim: { ...sim(), convergence: [] } })
    render(<ConvergenceView />)
    expect(screen.getByTestId('no-convergence')).toBeInTheDocument()
  })

  it('QMC vs MC runs three sequential simulations and shows variance reduction', async () => {
    useResultStore.setState({ lastSim: sim() })
    const spy = vi.spyOn(api, 'simulate').mockImplementation(async (req) => sim({ req, se1: req.qmc ? 5 : req.antithetic ? 10 : 20 }))
    render(<ConvergenceView />)
    fireEvent.click(screen.getByRole('button', { name: 'Run comparison' }))
    await waitFor(() => expect(screen.getAllByTestId('compare-row')).toHaveLength(3))
    expect(spy.mock.calls.map((c) => [c[0].qmc, c[0].antithetic, c[0].n_paths])).toEqual([[false, false, 4096], [false, true, 4096], [true, false, 4096]])
    expect(spy.mock.calls.every((c) => c[0].engine === 'gbm' && c[0].horizon_days === 252 && c[0].data.symbol === 'SPY')).toBe(true)
    expect(screen.getByTestId('vr-antithetic')).toHaveTextContent('4.00×')
    expect(screen.getByTestId('vr-qmc')).toHaveTextContent('16.00×')
    expect(screen.getByTestId('compare-chart')).toBeInTheDocument()
  })

  it('disables QMC and antithetic for an engine that does not support them', async () => {
    useResultStore.setState({ lastSim: sim({ req: { engine: 'garch' } }) })
    const spy = vi.spyOn(api, 'simulate').mockImplementation(async (req) => sim({ req }))
    render(<ConvergenceView />)
    fireEvent.click(screen.getByRole('button', { name: /Advanced/ })) // antithetic / QMC live in the disclosure
    expect(screen.getByRole('checkbox', { name: /Antithetic/ })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: /Quasi Monte Carlo/ })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Run comparison' }))
    await waitFor(() => expect(screen.getAllByTestId('compare-row')).toHaveLength(1))
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('seed sweep runs K seeds, shows CV rows, and K is validated to 3-10', async () => {
    useResultStore.setState({ lastSim: sim() })
    let i = 0
    const spy = vi.spyOn(api, 'simulate').mockImplementation(async (req) => sim({ req, mean: 100 + i++, p_up: 0.5 + i * 0.01 }))
    render(<ConvergenceView />)
    const k = screen.getByLabelText('Number of seeds')
    fireEvent.change(k, { target: { value: '2' } })
    expect(screen.getByRole('button', { name: 'Run seed sweep' })).toBeDisabled()
    expect(screen.getByText('Must be at least 3.')).toBeInTheDocument()
    fireEvent.change(k, { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Run seed sweep' }))
    await waitFor(() => expect(screen.getAllByTestId('cv-row')).toHaveLength(3))
    expect(spy.mock.calls.map((c) => c[0].seed)).toEqual([42, 43, 44, 45, 46])
    // mean terminal values 100..104: sample sd sqrt(2.5), mean 102 -> CV
    const expected = ((Math.sqrt(2.5) / 102) * 100).toFixed(2) + '%'
    expect(screen.getByTestId('cv-mean_terminal')).toHaveTextContent(expected)
    expect(screen.getByTestId('seed-chart')).toBeInTheDocument()
  })

  it('shows the API detail when a run fails', async () => {
    useResultStore.setState({ lastSim: sim() })
    vi.spyOn(api, 'simulate').mockRejectedValue(new ApiError(422, 'n_paths * horizon_days too large'))
    render(<ConvergenceView />)
    fireEvent.click(screen.getByRole('button', { name: 'Run seed sweep' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('n paths * horizon days too large')
  })

  it('shows progress, and Cancel stops the sweep and says Cancelled (not an error)', async () => {
    useResultStore.setState({ lastSim: sim() })
    let release: (r: SimResult) => void = () => {}
    const spy = vi.spyOn(api, 'simulate').mockImplementation((req) => new Promise<SimResult>((res) => { release = () => res(sim({ req })) }))
    render(<ConvergenceView />)
    fireEvent.click(screen.getByRole('button', { name: 'Run seed sweep' }))
    const bar = await screen.findByTestId('progress')
    expect(within(bar).getByText(/run 1 of 5/)).toBeInTheDocument()
    await act(async () => release(sim()))
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2))
    fireEvent.click(within(screen.getByTestId('progress')).getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText(/Cancelled \(1 of 5 runs finished\)/)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(spy).toHaveBeenCalledTimes(2) // no further runs after cancel
  })
})
