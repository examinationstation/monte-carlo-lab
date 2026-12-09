import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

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

import CompareView from '../../src/views/compare'
import { ApiError, api } from '../../src/api/client'
import { dmVerdict, annualisedVol, VERDICT_TEXT } from '../../src/charts/compare/metrics'
import { fanOverlayFigure } from '../../src/charts/compare/FanOverlay'
import { makeForecast, makeSim } from './fixtures'

const ENGINES = [
  { name: 'gbm', available: true, multi_asset: false, description: 'x', param_keys: [], supports_antithetic: true, supports_qmc: true },
  { name: 'garch', available: true, multi_asset: false, description: 'x', param_keys: [], supports_antithetic: true, supports_qmc: false },
  { name: 'hmm', available: true, multi_asset: false, description: 'x', param_keys: [], supports_antithetic: false, supports_qmc: false },
  { name: 'copula', available: true, multi_asset: true, description: 'x', param_keys: [], supports_antithetic: false, supports_qmc: false },
]

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockClear())
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => null) as unknown as HTMLCanvasElement['getContext'])
  vi.spyOn(api, 'engines').mockResolvedValue(ENGINES as never)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('metrics helpers', () => {
  it('dmVerdict: better only when p<0.05 and CRPS lower', () => {
    expect(dmVerdict({ model: 'mc:gbm', dm_pvalue: 0.01, beats_random_walk: true } as never)).toBe('better')
    expect(dmVerdict({ model: 'mc:gbm', dm_pvalue: 0.01, beats_random_walk: false } as never)).toBe('worse')
    expect(dmVerdict({ model: 'mc:gbm', dm_pvalue: 0.2, beats_random_walk: true } as never)).toBe('not_significant')
    expect(dmVerdict({ model: 'mc:gbm', dm_pvalue: 0.05, beats_random_walk: true } as never)).toBe('not_significant')
    expect(dmVerdict({ model: 'random_walk', dm_pvalue: null } as never)).toBe('baseline')
    expect(VERDICT_TEXT.not_significant).toBe('Not significantly different from a random walk')
  })
  it('annualised vol of a constant-growth path is 0; null with no paths', () => {
    expect(annualisedVol(makeSim({ display_paths: [[100, 110, 121]] }))).toBeCloseTo(0, 6)
    expect(annualisedVol(makeSim({ display_paths: [] }))).toBeNull()
    expect(annualisedVol(makeSim({ display_paths: [[100, 110, 99], [100, 90, 99]] }))).toBeGreaterThan(0)
  })
  it('fan figure: 3 traces per engine in distinct colours, grouped for legend toggle', () => {
    const f = fanOverlayFigure({ results: [makeSim({}, 'gbm'), makeSim({}, 'garch')] })!
    expect(f.data).toHaveLength(6)
    expect(f.data.filter((d) => d.showlegend)).toHaveLength(2)
    expect(f.data[2].line.color).not.toBe(f.data[5].line.color)
    expect(f.data[0].legendgroup).toBe('gbm')
    // engine i takes categorical token i and dash pattern i, so engines differ without colour too
    expect(f.data[2].line.dash).toBe('solid')
    expect(f.data[5].line.dash).toBe('dot')
  })
})

describe('CompareView', () => {
  it('lists single-asset engines only and shows the empty state', async () => {
    render(<CompareView />)
    await screen.findByLabelText('Geometric Brownian Motion')
    expect(screen.queryByLabelText('Copula for Several Assets')).toBeNull()
    expect(screen.getByTestId('empty-state')).toBeInTheDocument()
  })

  it('engine load error shows API detail', async () => {
    vi.spyOn(api, 'engines').mockRejectedValue(new ApiError(500, 'engines exploded'))
    render(<CompareView />)
    expect(await screen.findByText('engines exploded')).toBeInTheDocument()
  })

  it('requires 2 engines', async () => {
    render(<CompareView />)
    await screen.findByLabelText('Geometric Brownian Motion')
    fireEvent.click(screen.getByLabelText('GARCH'))
    expect(screen.getByRole('alert').textContent).toContain('between 2 and 5')
    expect((screen.getByText('Run comparison') as HTMLButtonElement).disabled).toBe(true)
  })

  it('runs engines sequentially with the same seed, renders table and fans', async () => {
    let inFlight = 0
    let maxInFlight = 0
    const order: string[] = []
    const sim = vi.spyOn(api, 'simulate').mockImplementation(async (req) => {
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      order.push(`${req.engine}:${req.seed}:${req.n_paths}`)
      await new Promise((r) => setTimeout(r, 5))
      inFlight--
      return makeSim({ warnings: [`w-${req.engine}`] }, req.engine)
    })
    render(<CompareView />)
    await screen.findByLabelText('Geometric Brownian Motion')
    fireEvent.click(screen.getByText('Run comparison'))
    await waitFor(() => expect(screen.getAllByTestId('tail-row')).toHaveLength(2))
    expect(sim).toHaveBeenCalledTimes(2)
    expect(maxInFlight).toBe(1)
    expect(order).toEqual(['gbm:42:5000', 'garch:42:5000'])
    const row = screen.getAllByTestId('tail-row')[0].textContent!
    expect(row).toContain('20.0%') // var95
    expect(row).toContain('5.0%') // median max DD
    expect(screen.getByTestId('fan-overlay')).toBeInTheDocument()
    await waitFor(() => expect(mocks.react).toHaveBeenCalled())
    expect(screen.getByText('Geometric Brownian Motion: W gbm')).toBeInTheDocument()
    // legend toggle redraws with one engine
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const lastLen = () => { const c = mocks.react.mock.calls as any[][]; return c.length ? (c[c.length - 1][1] as unknown[]).length : -1 }
    await waitFor(() => expect(lastLen()).toBe(6))
    fireEvent.click(screen.getByRole('group', { name: 'Show engines' }).querySelector('input')!)
    await waitFor(() => expect(lastLen()).toBe(3))
  })

  it('cancel stops later engines and shows Cancelled', async () => {
    vi.spyOn(api, 'simulate').mockImplementation(
      (_req, signal) =>
        new Promise((_res, rej) => {
          signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')))
        }),
    )
    render(<CompareView />)
    await screen.findByLabelText('Geometric Brownian Motion')
    fireEvent.click(screen.getByText('Run comparison'))
    await screen.findByTestId('run-progress')
    fireEvent.click(screen.getByText('Cancel'))
    await waitFor(() => expect(screen.queryByTestId('run-progress')).toBeNull())
    const items = screen.getAllByRole('listitem').map((l) => l.textContent)
    expect(items).toEqual(['Geometric Brownian Motion: Cancelled', 'GARCH: Cancelled'])
    expect(api.simulate).toHaveBeenCalledTimes(1)
  })

  it('an engine error shows the API detail and the others continue', async () => {
    vi.spyOn(api, 'simulate').mockImplementation(async (req) => {
      if (req.engine === 'gbm') throw new ApiError(422, 'bad horizon for gbm')
      return makeSim({}, req.engine)
    })
    render(<CompareView />)
    await screen.findByLabelText('Geometric Brownian Motion')
    fireEvent.click(screen.getByText('Run comparison'))
    expect(await screen.findByText('bad horizon for gbm')).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByTestId('tail-row')).toHaveLength(1))
  })

  it('calibration leaderboard: highlights only significant rows, plain wording otherwise', async () => {
    const fc = makeForecast([
      { model: 'mc:gbm', crps: 0.02, dm_pvalue: 0.01, beats_random_walk: true, coverage90: 0.88, n_origins: 12 },
      { model: 'mc:garch', crps: 0.029, dm_pvalue: 0.4, beats_random_walk: true },
      { model: 'random_walk', crps: 0.03, dm_pvalue: null },
    ])
    vi.spyOn(api, 'forecastEstimate').mockResolvedValue({ est_seconds: 1 })
    const f = vi.spyOn(api, 'forecast').mockResolvedValue(fc)
    render(<CompareView />)
    await screen.findByLabelText('Geometric Brownian Motion')
    fireEvent.click(screen.getByText('Run calibration'))
    await screen.findByTestId('leaderboard')
    const req = f.mock.calls[0][0] as unknown as Record<string, unknown>
    expect(req.models).toEqual(['random_walk'])
    expect(req.engines).toEqual(['gbm', 'garch'])
    const rows = screen.getAllByTestId('lb-row')
    expect(rows.map((r) => r.getAttribute('data-verdict'))).toEqual(['better', 'not_significant', 'baseline'])
    expect(rows[0].textContent).toContain('Better than random walk')
    expect(rows[0].textContent).toContain('88% ± 9%')
    expect(rows[0].textContent).toContain('12 forecast origins')
    expect(rows[1].textContent).toContain('Not significantly different from a random walk')
    expect(rows[1].textContent).not.toContain('Better than random walk')
    expect(screen.getAllByRole('img', { name: /Probability Integral Transform histogram/ }).length).toBe(3)
    expect(screen.getByText('few origins')).toBeInTheDocument()
  })

  it('calibration error shows API detail', async () => {
    vi.spyOn(api, 'forecastEstimate').mockResolvedValue({ est_seconds: 1 })
    vi.spyOn(api, 'forecast').mockRejectedValue(new ApiError(422, 'engines: copula is multi-asset'))
    render(<CompareView />)
    await screen.findByLabelText('Geometric Brownian Motion')
    fireEvent.click(screen.getByText('Run calibration'))
    expect(await screen.findByText('engines: copula is multi asset')).toBeInTheDocument()
  })
})
