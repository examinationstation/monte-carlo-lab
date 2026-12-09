import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor, fireEvent, within } from '@testing-library/react'

const mocks = vi.hoisted(() => ({
  react: vi.fn(() => Promise.resolve()),
  purge: vi.fn(),
  downloadImage: vi.fn(() => Promise.resolve('')),
  resize: vi.fn(),
  models: vi.fn(),
  engines: vi.fn(),
  estimate: vi.fn(),
  forecast: vi.fn(),
  forecastBackground: vi.fn(),
  origins: vi.fn(),
}))

vi.mock('plotly.js-dist-min', () => {
  const api = { react: mocks.react, purge: mocks.purge, downloadImage: mocks.downloadImage, Plots: { resize: mocks.resize } }
  return { default: api, ...api }
})

vi.mock('../../src/api/client', async (orig) => {
  const m = await orig<typeof import('../../src/api/client')>()
  return {
    ...m,
    api: {
      ...m.api,
      models: mocks.models, engines: mocks.engines, forecastEstimate: mocks.estimate,
      forecast: mocks.forecast, forecastBackground: mocks.forecastBackground, origins: mocks.origins,
    },
  }
})

import ForecastView from '../../src/views/forecast'
import { ApiError } from '../../src/api/client'
import { ARIMA, DRIFT, LGBM, RW, makeForecast, originsResponse } from './fixture'

const MODELS = [
  { name: 'random_walk', available: true, description: 'Baseline' },
  { name: 'drift', available: true, description: 'Drift' },
  { name: 'arima', available: true, description: 'ARIMA' },
  { name: 'lightgbm', available: true, description: 'LGBM' },
  { name: 'ensemble', available: true, description: 'Ensemble' },
  { name: 'lstm', available: false, description: 'needs torch' },
]

beforeEach(() => {
  sessionStorage.clear()
  Object.values(mocks).forEach((m) => m.mockClear())
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => null) as unknown as HTMLCanvasElement['getContext'])
  mocks.models.mockResolvedValue(MODELS)
  mocks.engines.mockResolvedValue([
    { name: 'gbm', available: true, param_keys: [], supports_antithetic: true, supports_qmc: false, multi_asset: false, description: 'GBM' },
    { name: 'copula', available: true, param_keys: [], supports_antithetic: false, supports_qmc: false, multi_asset: true, description: 'Copula' },
  ])
  mocks.estimate.mockResolvedValue({ est_seconds: 3.2, origins: 12, fits: 52 })
  mocks.origins.mockImplementation((_id: string, p: { model: string; offset: number; limit: number }) =>
    Promise.resolve(originsResponse(p.model, 60, p.offset, p.limit)),
  )
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Forecast view', () => {
  it('shows the empty state and the model list with unavailable reasons', async () => {
    render(<ForecastView />)
    expect(screen.getByTestId('empty-state')).toHaveTextContent('No forecast yet')
    const rw = await screen.findByRole('checkbox', { name: /Random Walk/ })
    expect(rw).toBeChecked()
    expect(rw).toBeDisabled()
    const lstm = screen.getByRole('checkbox', { name: /LSTM Neural Network/ })
    expect(lstm).toBeDisabled()
    expect(screen.getByText(/unavailable: needs torch/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Advanced/ })) // engines live in the Advanced section
    expect(screen.getByRole('checkbox', { name: 'Monte Carlo engine Geometric Brownian Motion' })).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Monte Carlo engine Copula for Several Assets' })).toBeNull()
  })

  it('shows the cost estimate and the conformal warning for default settings', async () => {
    render(<ForecastView />)
    await waitFor(() => expect(screen.getByTestId('estimate-text')).toHaveTextContent('Estimated 3.2 seconds · 12 origins per model · 52 fits'))
    // a fresh page stays calm: the settings warning waits until Run is pressed
    expect(screen.queryByText(/conformal will rarely engage/)).toBeNull()
    mocks.forecast.mockReturnValue(new Promise(() => {}))
    fireEvent.click(screen.getByRole('button', { name: 'Run forecast' }))
    expect(await screen.findByText(/conformal will rarely engage; use step ≤ 5 or a longer holdout/)).toBeInTheDocument()
    const req = mocks.estimate.mock.calls[0][0]
    expect(req.models[0]).toBe('random_walk')
    expect(req.data.symbol).toBe('SPY')
  })

  it('warns about the ensemble and clears the conformal warning with a small step', async () => {
    render(<ForecastView />)
    fireEvent.click(await screen.findByRole('checkbox', { name: /^Ensemble/ }))
    mocks.forecast.mockReturnValue(new Promise(() => {}))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Run forecast' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Run forecast' }))
    expect(await screen.findByText(/ensemble.*slow/i)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Step (days)'), { target: { value: '5' } })
    expect(screen.queryByText(/conformal will rarely engage/)).toBeNull()
  })

  it('shows an estimate failure inline', async () => {
    mocks.estimate.mockRejectedValue(new ApiError(422, 'model lstm is unavailable'))
    render(<ForecastView />)
    await waitFor(() => expect(screen.getByText(/Estimate failed: model lstm is unavailable/)).toBeInTheDocument())
  })

  it('runs and renders every result section from a realistic fixture', async () => {
    mocks.forecast.mockResolvedValue(makeForecast([DRIFT, ARIMA, RW, LGBM]))
    render(<ForecastView />)
    await screen.findByRole('checkbox', { name: /Drift/ })
    fireEvent.click(screen.getByRole('button', { name: 'Run forecast' }))
    await screen.findByTestId('forecast-results')

    expect(screen.getAllByText('SAMPLE').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByTestId('warning-list')).toHaveTextContent('conformal recalibration applies')
    expect(screen.getByTestId('warning-list')).toHaveTextContent('Gradient Boosted Trees: lightgbm: few training rows')
    expect(screen.getByTestId('models-vs-actual')).toBeInTheDocument()

    const board = screen.getByTestId('leaderboard')
    const rows = within(board).getAllByRole('row')
    expect(rows).toHaveLength(5)
    expect(rows[1]).toHaveTextContent('Drift') // lowest CRPS first
    expect(rows[1]).toHaveTextContent('significantly better than random walk (survives Bonferroni)')
    expect(rows[2]).toHaveTextContent('ARIMA')
    expect(rows[2]).toHaveTextContent('fails Bonferroni')
    expect(within(board).getByText('Gradient Boosted Trees').closest('tr')).toHaveTextContent('no significant difference')
    expect(within(board).getByRole('columnheader', { name: 'Coverage of the 90 percent band (expected 0.90)' })).toBeInTheDocument()
    expect(within(board).getByRole('columnheader', { name: 'Lower score than Random Walk' })).toBeInTheDocument()
    expect(within(board).queryByRole('columnheader', { name: 'Beats RW' })).toBeNull()
    expect(screen.getByText(/Lower score alone is not evidence; see the Diebold Mariano test\./)).toBeInTheDocument() // now in the table's info tip
    expect(screen.getByTestId('significance-summary')).toHaveTextContent('0.05/3 = 0.0167')

    expect(screen.getByTestId('conformal-table')).toHaveTextContent('applied to 4 of 25 origins')
    expect(screen.getByTestId('pit-chart')).toBeInTheDocument()
    expect(screen.getByTestId('crps-horizon')).toBeInTheDocument()
    expect(screen.getAllByLabelText('Export PNG').length).toBeGreaterThanOrEqual(3)
    expect(screen.getByLabelText('Export Full results CSV')).toBeInTheDocument()
    expect(screen.getByLabelText('Export Full results PNG')).toBeInTheDocument()
  })

  it('drill-down pages through /origins for the selected model', async () => {
    mocks.forecast.mockResolvedValue(makeForecast([DRIFT, RW]))
    render(<ForecastView />)
    await screen.findByRole('checkbox', { name: /Drift/ })
    fireEvent.click(screen.getByRole('button', { name: 'Run forecast' }))
    await screen.findByTestId('origins-range')
    expect(mocks.origins).toHaveBeenLastCalledWith('run_fc_1', { model: 'drift', offset: 0, limit: 25 })
    expect(screen.getByTestId('origins-range')).toHaveTextContent('Origins 1 to 25 of 60')
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(screen.getByTestId('origins-range')).toHaveTextContent('Origins 26 to 50 of 60'))
    expect(mocks.origins).toHaveBeenLastCalledWith('run_fc_1', { model: 'drift', offset: 25, limit: 25 })
    fireEvent.change(screen.getByLabelText('Drill down model'), { target: { value: 'random_walk' } })
    await waitFor(() => expect(mocks.origins).toHaveBeenLastCalledWith('run_fc_1', { model: 'random_walk', offset: 0, limit: 25 }))
  })

  it('shows the API detail on a failed run', async () => {
    mocks.forecast.mockRejectedValue(new ApiError(422, 'no data for ZZZZ'))
    render(<ForecastView />)
    await screen.findByRole('checkbox', { name: /Drift/ })
    fireEvent.click(screen.getByRole('button', { name: 'Run forecast' }))
    const err = await screen.findByTestId('error-state')
    expect(err).toHaveTextContent('no data for ZZZZ')
  })

  it('A5-10 shows a failed run in plain words, not with a raw field id', async () => {
    mocks.forecast.mockRejectedValue(new ApiError(422, 'horizon_days: must be positive'))
    render(<ForecastView />)
    await screen.findByRole('checkbox', { name: /Drift/ })
    fireEvent.click(screen.getByRole('button', { name: 'Run forecast' }))
    const err = await screen.findByTestId('error-state')
    expect(err.textContent).not.toContain('horizon_days')
    expect(err).toHaveTextContent('must be positive')
  })

  it('shows Cancelled (not an error) when a running forecast is cancelled', async () => {
    mocks.forecast.mockImplementation(() => new Promise(() => {}))
    render(<ForecastView />)
    await screen.findByRole('checkbox', { name: /Drift/ })
    fireEvent.click(screen.getByRole('button', { name: 'Run forecast' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    const c = await screen.findByTestId('cancelled')
    expect(c).toHaveTextContent('Cancelled')
    expect(screen.queryByTestId('error-state')).toBeNull()
  })

  it('shows an error state when the origin fetch fails', async () => {
    mocks.forecast.mockResolvedValue(makeForecast([DRIFT, RW]))
    mocks.origins.mockRejectedValue(new ApiError(404, 'no per-origin records for run run_fc_1'))
    render(<ForecastView />)
    await screen.findByRole('checkbox', { name: /Drift/ })
    fireEvent.click(screen.getByRole('button', { name: 'Run forecast' }))
    await waitFor(() => expect(screen.getByText(/no per-origin records for run run_fc_1/)).toBeInTheDocument())
  })

  it('an empty result (no scores) renders without crashing', async () => {
    mocks.forecast.mockResolvedValue(makeForecast([], { actual: [], actual_dates: [], series: [] }))
    render(<ForecastView />)
    await screen.findByRole('checkbox', { name: /Drift/ })
    fireEvent.click(screen.getByRole('button', { name: 'Run forecast' }))
    await screen.findByTestId('forecast-results')
    expect(screen.getByTestId('significance-summary')).toHaveTextContent('No Diebold Mariano')
    expect(screen.getByText('No price data')).toBeInTheDocument()
  })
})

describe('Forecast view (Wave 8 redesign)', () => {
  it('groups models, hints that deep models are slow, and keeps unavailable ones disabled with the reason', async () => {
    mocks.models.mockResolvedValue([
      ...MODELS,
      { name: 'gru', available: true, description: 'GRU net' },
    ])
    render(<ForecastView />)
    await screen.findByRole('checkbox', { name: /Random Walk/ })
    for (const g of ['Baselines', 'Statistical', 'Machine learning', 'Deep learning', 'Ensemble']) {
      expect(screen.getByRole('group', { name: `${g} models` })).toBeInTheDocument()
    }
    const deep = screen.getByRole('group', { name: 'Deep learning models' })
    expect(within(deep).getAllByText('slow').length).toBeGreaterThanOrEqual(1) // gru is available: a badge on the card
    expect(screen.getAllByText('slower: trains at every origin').length).toBeGreaterThanOrEqual(1) // the reason is in the info tip
    expect(within(deep).getByRole('checkbox', { name: 'LSTM Neural Network' })).toBeDisabled()
    expect(within(deep).getByText(/unavailable: needs torch/)).toBeInTheDocument()
    expect(screen.queryByTestId('deep-note')).toBeNull()
    fireEvent.click(within(deep).getByRole('checkbox', { name: 'GRU Neural Network' }))
    expect(screen.getByTestId('deep-note')).toHaveTextContent('GRU Neural Network: slower: trains at every origin')
  })

  it('shows stat tiles, a ranked leaderboard with badges and plain-English DM phrases, and the honesty note', async () => {
    mocks.forecast.mockResolvedValue(makeForecast([DRIFT, ARIMA, RW, LGBM]))
    render(<ForecastView />)
    await screen.findByRole('checkbox', { name: /Drift/ })
    fireEvent.click(screen.getByRole('button', { name: 'Run forecast' }))
    await screen.findByTestId('forecast-results')
    expect(screen.getByTestId('stat-best')).toHaveTextContent('Drift')
    expect(screen.getByTestId('stat-beating')).toHaveTextContent('2 of 3')
    expect(screen.getByTestId('stat-significant')).toHaveTextContent('2 of 3')
    expect(screen.getByTestId('honesty-note')).toHaveTextContent('most models do not beat it')
    const vis = screen.getByTestId('leaderboard-visual')
    const rows = within(vis).getAllByRole('row')
    expect(rows).toHaveLength(5)
    expect(rows[1]).toHaveTextContent('Drift')
    expect(rows[1]).toHaveTextContent('Beats random walk')
    expect(rows[1]).toHaveTextContent('significant at 5%')
    expect(within(vis).getByText('Gradient Boosted Trees').closest('tr')).toHaveTextContent('not significant')
    expect(within(vis).getByText('Gradient Boosted Trees').closest('tr')).toHaveTextContent('Does not beat it')
    expect(within(vis).getByText('Random Walk').closest('tr')).toHaveTextContent('Baseline')
  })

  it('renders the 2D quantile fan card with a model picker and no 3D controls', async () => {
    mocks.forecast.mockResolvedValue(makeForecast([DRIFT, RW]))
    render(<ForecastView />)
    await screen.findByRole('checkbox', { name: /Drift/ })
    fireEvent.click(screen.getByRole('button', { name: 'Run forecast' }))
    const fan = await screen.findByRole('region', { name: 'Quantile fan' })
    expect(within(fan).queryByText('needs WebGL')).toBeNull()
    expect(within(fan).queryByRole('radio', { name: /3D/ })).toBeNull()
    expect(within(fan).queryByTestId('fan-3d')).toBeNull()
    expect(within(fan).getByLabelText('Fan model')).toHaveValue('drift')
    expect(within(fan).getByTestId('fan-2d')).toHaveAttribute('aria-label', expect.stringContaining('Quantile fan for Drift'))
  })

  it('the empty state offers a quick-start that runs a small real request', async () => {
    mocks.forecast.mockResolvedValue(makeForecast([DRIFT, RW]))
    render(<ForecastView />)
    fireEvent.click(await screen.findByRole('button', { name: /Try SPY/ }))
    await screen.findByTestId('forecast-results')
    const req = mocks.forecast.mock.calls[0][0]
    expect(req.models).toEqual(['random_walk', 'drift'])
    expect(req.max_origins).toBe(6)
  })
})

describe('Forecast view 375 px layout (class/style checks; jsdom cannot measure)', () => {
  it('every grid level can shrink and only the table scrolls', async () => {
    mocks.forecast.mockResolvedValue(makeForecast([DRIFT, ARIMA, RW, LGBM]))
    render(<ForecastView />)
    await screen.findByRole('checkbox', { name: /Drift/ })
    fireEvent.click(screen.getByRole('button', { name: 'Run forecast' }))
    const res = await screen.findByTestId('forecast-results')
    const single = (el: HTMLElement) => {
      expect(el.style.gridTemplateColumns).toMatch(/^minmax\(0(px)?, 1fr\)$/)
      expect(el.style.minWidth).toBe('0px')
    }
    single(screen.getByTestId('forecast-root'))
    single(res)
    // The settings card is a Tailwind `grid min-w-0` form (no inline grid template).
    expect(screen.getByRole('form', { name: 'Forecast settings' }).className).toContain('min-w-0')
    // Panels are label tab plates (`min-w-0`) and the ranking table scrolls sideways inside its own ledger wrap.
    res.querySelectorAll('section').forEach((sec) => {
      const el = sec as HTMLElement
      if (el.getAttribute('data-testid') === 'warning-list') return
      if (el.style.gridTemplateColumns) single(el)
      else expect(el.className, el.getAttribute('aria-label') ?? el.id).toMatch(/min-w-0|plate-root|grid/)
    })
    const board = screen.getByTestId('leaderboard-visual')
    expect(board.className).toContain('overflow-x-auto')
    expect(board.style.maxWidth).toBe('100%')
    const scroller = within(screen.getByTestId('leaderboard')).getByRole('table').parentElement!
    expect(scroller.className).toContain('ledger-wrap')
  })
})

describe('Forecast view (Wave 9)', () => {
  it('submits the default request unchanged with Advanced closed', async () => {
    mocks.forecast.mockResolvedValue(makeForecast([DRIFT, RW]))
    render(<ForecastView />)
    await screen.findByRole('checkbox', { name: /Drift/ })
    expect(screen.getByRole('button', { name: /Advanced/ })).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(screen.getByRole('button', { name: 'Run forecast' }))
    await screen.findByTestId('forecast-results')
    expect(mocks.forecast.mock.calls[0][0]).toEqual({
      data: { symbol: 'SPY' },
      models: ['random_walk', 'drift', 'arima', 'lightgbm'],
      engines: [],
      horizon_days: 20, holdout_days: 250, step: 20, conformal: true, n_samples: 1000, max_origins: 60,
    })
  })

  it('keeps advanced fields in the DOM while closed and exposes the results sections', async () => {
    mocks.forecast.mockResolvedValue(makeForecast([DRIFT, RW]))
    render(<ForecastView />)
    await screen.findByRole('checkbox', { name: /Drift/ })
    expect(screen.getByLabelText('Step (days)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Run forecast' }))
    await screen.findByTestId('forecast-results')
    for (const id of ['key-numbers', 'forecasts', 'leaderboard', 'calibration']) expect(document.getElementById(id), id).not.toBeNull()
  })
})
