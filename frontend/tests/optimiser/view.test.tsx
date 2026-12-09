import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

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

const click = (el: Element) => fireEvent.click(el)

import OptimiserView from '../../src/views/optimiser'
import { ApiError, api } from '../../src/api/client'
import { makeResult, makeSpikeResult } from './fixtures'

const STRATS = [
  { name: 'sma_cross', description: 'SMA crossover', defaults: { fast: 50, slow: 200 }, space: { fast: [10, 20, 50], slow: [100, 150, 200] }, uses_short: false },
  { name: 'bollinger', description: 'Bollinger', defaults: { period: 20, k: 2.0, mode: 'breakout' }, space: { period: [10, 20, 50], k: [1.5, 2.0, 2.5] }, uses_short: false },
]

beforeEach(() => {
  sessionStorage.clear()
  Object.values(mocks).forEach((m) => m.mockClear())
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => null) as unknown as HTMLCanvasElement['getContext'])
  vi.spyOn(api, 'backtestStrategies').mockResolvedValue(STRATS)
  vi.spyOn(api, 'optimiseEstimate').mockResolvedValue({ est_seconds: 1 })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const ready = async () => {
  render(<OptimiserView />)
  await waitFor(() => expect(screen.getByTestId('cell-count')).toHaveTextContent('9 grid cells'))
}
type ReactCall = [unknown, { type: string; z: (number | null)[][] }[]]
const heatmapCalls = () => (mocks.react.mock.calls as unknown as ReactCall[]).filter((c) => c[1]?.[0]?.type === 'heatmap')
const run = async () => {
  click(screen.getByRole('button', { name: 'Run optimiser' }))
}

describe('Optimiser view', () => {
  it('shows the empty state and prefills the editor from the strategy default space', async () => {
    await ready()
    expect(screen.getByTestId('empty-state')).toHaveTextContent('No optimisation yet')
    expect(screen.getByLabelText('Fast Window values')).toHaveValue('10, 20, 50')
    expect(screen.getByLabelText('Slow Window values')).toHaveValue('100, 150, 200')
  })

  it('updates the cell count live and rejects a grid over 5000', async () => {
    await ready()
    const big = Array.from({ length: 80 }, (_, i) => i + 1).join(',')
    fireEvent.change(screen.getByLabelText('Fast Window values'), { target: { value: big } })
    fireEvent.change(screen.getByLabelText('Slow Window values'), { target: { value: big } })
    expect(screen.getByTestId('cell-count')).toHaveTextContent('6,400 grid cells')
    expect(screen.getByTestId('cell-count')).toHaveTextContent('over the 5000 limit')
    expect(screen.getByRole('button', { name: 'Run optimiser' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Slow Window values'), { target: { value: '1,2' } })
    expect(screen.getByTestId('cell-count')).toHaveTextContent('160 grid cells')
    expect(screen.getByRole('button', { name: 'Run optimiser' })).toBeEnabled()
  })

  it('validates lo < hi for random and hides n_iter for grid', async () => {
    await ready()
    expect(screen.queryByLabelText('Iterations')).toBeNull()
    click(screen.getByRole('radio', { name: 'Random Search' }))
    expect(screen.getByLabelText('Iterations')).toBeInTheDocument()
    expect(screen.queryByTestId('cell-count')).toBeNull()
    fireEvent.change(screen.getByLabelText('Fast Window low'), { target: { value: '50' } })
    fireEvent.change(screen.getByLabelText('Fast Window high'), { target: { value: '10' } })
    expect(within(screen.getByTestId('space-row-fast')).getByRole('alert')).toHaveTextContent('low value must be less than the high value')
    expect(screen.getByRole('button', { name: 'Run optimiser' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Fast Window high'), { target: { value: '60' } })
    expect(screen.getByRole('button', { name: 'Run optimiser' })).toBeEnabled()
  })

  it('runs through the estimate and renders a plateau result with all cards', async () => {
    const opt = vi.spyOn(api, 'optimise').mockResolvedValue(makeResult())
    await ready()
    await run()
    await screen.findByTestId('optimise-results')
    expect(api.optimiseEstimate).toHaveBeenCalledTimes(1)
    const req = opt.mock.calls[0][0]
    expect(req.method).toBe('grid')
    expect(req.space).toEqual({ fast: [10, 20, 50], slow: [100, 150, 200] })
    expect(req.data.symbol).toBe('SPY')
    expect(screen.queryByTestId('overfit-banner')).toBeNull()
    expect(screen.getByTestId('verdict-label')).toHaveTextContent('Plateau')
    expect(screen.getByTestId('plateau-score')).toHaveTextContent('0.780')
    expect(screen.getByText(/median neighbour \/ best/)).toBeInTheDocument()
    expect(screen.getByTestId('mintrl-vs-bars')).toHaveTextContent('versus 2,500 bars available: enough data')
    expect(screen.getByTestId('count-tried')).toHaveTextContent('Tried in this run: 16')
    expect(screen.getByTestId('count-logged')).toHaveTextContent('logged for this symbol and strategy: 21')
    expect(screen.getByTestId('count-dsr')).toHaveTextContent('Deflated by the Deflated Sharpe Ratio: 16 trials')
    expect(screen.getByTestId('pbo-gauge')).toBeInTheDocument()
    expect(screen.getByTestId('logit-histogram')).toBeInTheDocument()
    expect(screen.queryByTestId('projection-note')).toBeNull()
    expect(screen.queryByTestId('oos-note')).toBeNull()
    const labels = screen.getAllByTestId('metric-card').map((c) => c.textContent)
    expect(labels.some((t) => t?.includes('Deflated Sharpe Ratio') && t.includes('0.610'))).toBe(true)
    // heatmap drawn with the 4x4 surface (no 3D view exists)
    await waitFor(() => expect(heatmapCalls().length).toBeGreaterThan(0))
  })

  it('submits the default request unchanged with Advanced closed', async () => {
    const opt = vi.spyOn(api, 'optimise').mockResolvedValue(makeResult())
    await ready()
    expect(screen.getByRole('button', { name: /Advanced/ })).toHaveAttribute('aria-expanded', 'false')
    await run()
    await screen.findByTestId('optimise-results')
    expect(opt.mock.calls[0][0]).toEqual({
      data: { symbol: 'SPY' },
      strategy: 'sma_cross',
      strategy_params: expect.any(Object),
      n_trials: 1,
      space: { fast: [10, 20, 50], slow: [100, 150, 200] },
      method: 'grid',
      objective: 'sharpe',
      oos_fraction: 0.3,
      costs: { commission_bps: 1, slippage_bps: 2, spread_bps: 1, impact_coef: 0, borrow_bps_annual: 0, funding_bps_daily: 0, notional: 100000 },
    })
    for (const id of ['warnings', 'surface', 'key-numbers', 'overfitting', 'trials']) expect(document.getElementById(id), id).not.toBeNull()
  })

  it('keeps advanced fields (dates, OOS, costs) in the DOM while closed', async () => {
    await ready()
    for (const l of ['Start date (optional)', 'Held out fraction', 'Commission (basis points)']) expect(screen.getByLabelText(l)).toBeInTheDocument()
  })

  it('draws the surface as a 2D heatmap only: no mode toggle, no camera buttons, no 3D trace', async () => {
    vi.spyOn(api, 'optimise').mockResolvedValue(makeResult())
    await ready()
    await run()
    const chart = await screen.findByTestId('surface-heatmap')
    expect(chart).toHaveAttribute('role', 'img')
    await waitFor(() => expect(heatmapCalls().length).toBeGreaterThan(0))
    expect(screen.queryByRole('radio', { name: '3D surface' })).toBeNull()
    expect(screen.queryByRole('radio', { name: '2D heatmap' })).toBeNull()
    for (const name of ['Reset camera', 'Isometric view', 'Top view', 'Side view']) expect(screen.queryByRole('button', { name })).toBeNull()
    expect(screen.queryByTestId('surface-chart')).toBeNull()
    expect(screen.queryByTestId('surface-plot')).toBeNull()
    const types = (mocks.react.mock.calls as unknown as ReactCall[]).flatMap((c) => c[1]?.map((d) => d.type) ?? [])
    expect(types.some((t) => t === 'surface' || t === 'scatter3d')).toBe(false)
  })

  it('every metric card explains itself', async () => {
    vi.spyOn(api, 'optimise').mockResolvedValue(makeResult())
    await ready()
    await run()
    await screen.findByTestId('surface-heatmap')
    for (const t of [/never used for tuning/, /bottom half out of sample/, /after allowing for how many settings/]) {
      expect(screen.getAllByText(t).length).toBeGreaterThanOrEqual(1)
    }
    for (const c of screen.getAllByTestId('metric-card')) expect(within(c).getByRole('button', { name: /^(About .*|More information)$/  })).toBeInTheDocument()
  })

  it('strategy cards and explained method/objective pickers', async () => {
    await ready()
    const cards = screen.getByRole('radiogroup', { name: 'Strategy cards' })
    expect(within(cards).getAllByRole('radio').length).toBe(2)
    click(within(cards).getByRole('radio', { name: /Bollinger Bands/ }))
    await waitFor(() => expect(screen.getByLabelText('Period values')).toBeInTheDocument())
    expect(screen.getByText(/Try every combination/)).toBeInTheDocument()
    click(screen.getByRole('radio', { name: 'Adaptive Search' }))
    expect(screen.getByText(/smart search that learns/)).toBeInTheDocument()
    click(screen.getByRole('radio', { name: 'Deflated Sharpe Ratio' }))
    expect(screen.getByText(/most cautious choice/)).toBeInTheDocument()
  })

  it('shows the spike banner with reasons, the OOS note and the max-projection warning', async () => {
    vi.spyOn(api, 'optimise').mockResolvedValue(makeSpikeResult())
    await ready()
    await run()
    const banner = await screen.findByTestId('overfit-banner')
    expect(banner).toHaveAttribute('role', 'alert')
    expect(banner).toHaveTextContent('isolated spike')
    expect(banner).toHaveTextContent('held out tail')
    expect(screen.getByTestId('verdict-label')).toHaveTextContent('Isolated spike')
    expect(screen.getByTestId('oos-note')).toHaveTextContent('The out of sample value is negative while the value on the tuning data is positive')
    expect(screen.getByTestId('projection-note')).toHaveTextContent('more than 2 parameters')
    // null-valued metrics are dashes, never invented numbers
    expect(screen.getAllByTitle('undefined').length).toBeGreaterThanOrEqual(3)
    // null heatmap cells reach Plotly as null
    // Plotly.react runs in a passive effect, which React flushes in a later task than the DOM commit
    // that findByTestId saw, so wait for the heatmap call instead of reading calls[0] straight away.
    await waitFor(() => expect(heatmapCalls().length).toBeGreaterThan(0))
    expect(heatmapCalls()[0][1][0].z[0][1]).toBeNull()
  })

  it('shows the API detail on error', async () => {
    vi.spyOn(api, 'optimise').mockRejectedValue(new ApiError(422, 'grid has 6400 cells; max 5000'))
    await ready()
    await run()
    const err = await screen.findByTestId('error-state')
    expect(err).toHaveTextContent('grid has 6400 cells; max 5000')
    expect(screen.queryByTestId('optimise-results')).toBeNull()
  })

  it('sorts and paginates the trials table', async () => {
    const many = makeResult({
      trials: Array.from({ length: 45 }, (_, i) => ({ params: { fast: i, slow: 100 }, value: i === 3 ? null : i / 10 })),
    })
    vi.spyOn(api, 'optimise').mockResolvedValue(many)
    await ready()
    await run()
    const table = await screen.findByTestId('trials-table')
    expect(within(table).getAllByTestId('trial-row')).toHaveLength(20)
    expect(screen.getByTestId('trials-page')).toHaveTextContent('Page 1 of 3')
    // default sort: value descending, so fast=44 first
    expect(within(table).getAllByTestId('trial-row')[0]).toHaveTextContent('44')
    click(within(table).getByRole('button', { name: 'Next' }))
    expect(screen.getByTestId('trials-page')).toHaveTextContent('Page 2 of 3')
    click(within(table).getByRole('button', { name: /^Fast Window/ }))
    expect(screen.getByTestId('trials-page')).toHaveTextContent('Page 1 of 3')
    expect(within(table).getAllByTestId('trial-row')[0]).toHaveTextContent('0')
    expect(within(table).getByRole('columnheader', { name: /Fast Window/ })).toHaveAttribute('aria-sort', 'ascending')
  })

  it('downloads the trial matrix by paging through /runs/{id}/trials', async () => {
    vi.spyOn(api, 'optimise').mockResolvedValue(makeResult())
    const trials = vi.spyOn(api, 'trials').mockImplementation(async (_id, p) => {
      const off = p?.offset ?? 0
      return {
        n_trials: 3, n_bars: 1, index: ['2024-01-02'], params: [{ fast: off }], sharpe_bar: [0.1], returns: [[off / 10]],
      }
    })
    const created: Blob[] = []
    const createObjectURL = vi.fn((b: Blob) => (created.push(b), 'blob:x'))
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }))
    await ready()
    await run()
    click(await screen.findByRole('button', { name: 'Download trial matrix' }))
    await waitFor(() => expect(createObjectURL).toHaveBeenCalled())
    expect(trials.mock.calls.map((c) => [c[0], c[1]?.offset, c[1]?.full])).toEqual([
      ['run_opt_1', 0, true],
      ['run_opt_1', 1, true],
      ['run_opt_1', 2, true],
    ])
    const text = await created[0].text()
    expect(text.trim().split('\n')[0]).toBe('date,trial_1 fast=0,trial_2 fast=1,trial_3 fast=2')
    vi.unstubAllGlobals()
  })

  it('shows a download error from the API', async () => {
    vi.spyOn(api, 'optimise').mockResolvedValue(makeResult())
    vi.spyOn(api, 'trials').mockRejectedValue(new ApiError(404, 'trial matrix not found'))
    await ready()
    await run()
    click(await screen.findByRole('button', { name: 'Download trial matrix' }))
    expect(await screen.findByText(/download failed: trial matrix not found/)).toBeInTheDocument()
  })

  it('handles a result with no surface', async () => {
    vi.spyOn(api, 'optimise').mockResolvedValue(makeResult({ surface: null, plateau_score: null }))
    await ready()
    await run()
    await screen.findByTestId('optimise-results')
    expect(screen.getByText(/No surface/)).toBeInTheDocument()
    expect(screen.getByTestId('verdict-label')).toHaveTextContent('Undefined')
  })

  it('labels the three trial counts separately (2x2 grid, 16 logged)', async () => {
    const base = makeResult()
    vi.spyOn(api, 'optimise').mockResolvedValue(
      makeResult({
        trials: base.trials.slice(0, 4),
        n_trials: 4,
        n_trials_logged: 16,
      }),
    )
    await ready()
    await run()
    await screen.findByTestId('optimise-results')
    expect(screen.getByTestId('count-tried')).toHaveTextContent('Tried in this run: 4')
    expect(screen.getByTestId('count-logged')).toHaveTextContent('logged for this symbol and strategy: 16')
    expect(screen.getByTestId('count-dsr')).toHaveTextContent('Deflated by the Deflated Sharpe Ratio: 4 trials')
  })
})

describe('audit A6-2 stale heatmap axis', () => {
  it('does not send an axis whose parameter was unticked', async () => {
    await ready()
    const spy = vi.spyOn(api, 'optimise').mockResolvedValue(makeResult())
    fireEvent.click(screen.getByText(/Advanced/i))
    fireEvent.change(screen.getByLabelText('Heatmap x axis'), { target: { value: 'fast' } })
    fireEvent.click(screen.getByLabelText('Search Fast Window'))
    click(screen.getByRole('button', { name: 'Run optimiser' }))
    await waitFor(() => expect(spy).toHaveBeenCalled())
    expect(spy.mock.calls[0][0]).not.toHaveProperty('x_param')
  })
})
