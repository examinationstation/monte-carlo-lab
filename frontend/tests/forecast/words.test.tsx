import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const mocks = vi.hoisted(() => ({
  react: vi.fn((..._a: unknown[]) => Promise.resolve()),
  purge: vi.fn(),
  models: vi.fn(),
  engines: vi.fn(),
  estimate: vi.fn(),
  forecast: vi.fn(),
  origins: vi.fn(),
}))

vi.mock('plotly.js-dist-min', () => {
  const api = { react: mocks.react, purge: mocks.purge, downloadImage: vi.fn(() => Promise.resolve('')), Plots: { resize: vi.fn() } }
  return { default: api, ...api }
})

vi.mock('../../src/api/client', async (orig) => {
  const m = await orig<typeof import('../../src/api/client')>()
  return {
    ...m,
    api: { ...m.api, models: mocks.models, engines: mocks.engines, forecastEstimate: mocks.estimate, forecast: mocks.forecast, origins: mocks.origins },
  }
})

import ForecastView from '../../src/views/forecast'
import { hasForbiddenDash } from '../../src/lib/words'
import { ARIMA, DRIFT, LGBM, RW, makeForecast, originsResponse } from './fixture'

const MODELS = ['random_walk', 'drift', 'hist_mean', 'arima', 'ets', 'bayes_drift', 'garch_vol', 'hybrid_mc', 'quantile_reg', 'lightgbm', 'random_forest', 'lstm', 'gru', 'tft_lite', 'ensemble']
  .map((name) => ({ name, available: true, description: 'Model' }))

/** Everything a person can read or hear on the page: text, attributes, and the Plotly text handed to Plotly. */
function visibleStrings(): string[] {
  const out: string[] = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push((n.textContent ?? '').trim())
  document.querySelectorAll('option').forEach((o) => out.push(o.textContent ?? ''))
  document.querySelectorAll('[placeholder],[aria-label],[title],[alt]').forEach((el) => {
    for (const a of ['placeholder', 'aria-label', 'title', 'alt']) {
      const v = el.getAttribute(a)
      if (v) out.push(v)
    }
  })
  for (const call of mocks.react.mock.calls) {
    const [, data, layout] = call as [unknown, Record<string, unknown>[], Record<string, unknown>]
    const title = (x: unknown) => (typeof x === 'string' ? x : (x as { text?: string } | undefined)?.text ?? '')
    out.push(title(layout?.title))
    for (const k of Object.keys(layout ?? {})) {
      if (/^[xyz]?axis\d*$/.test(k)) out.push(title((layout[k] as { title?: unknown })?.title))
    }
    for (const a of (layout?.annotations as { text?: string }[] | undefined) ?? []) out.push(a?.text ?? '')
    for (const tr of data ?? []) {
      out.push(String(tr?.name ?? ''))
      out.push(String(tr?.hovertemplate ?? ''))
    }
  }
  return out.filter(Boolean)
}

const offenders = () => [...new Set(visibleStrings().filter((t) => hasForbiddenDash(t)))]

beforeEach(() => {
  sessionStorage.clear()
  Object.values(mocks).forEach((m) => m.mockClear())
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => null) as unknown as HTMLCanvasElement['getContext'])
  mocks.models.mockResolvedValue(MODELS)
  mocks.engines.mockResolvedValue([{ name: 'gbm', available: true, multi_asset: false, description: 'GBM' }, { name: 'bootstrap_block', available: true, multi_asset: false, description: 'Block' }])
  mocks.estimate.mockResolvedValue({ est_seconds: 3.2, origins: 12, fits: 52 })
  mocks.origins.mockImplementation((_id: string, p: { model: string; offset: number; limit: number }) => Promise.resolve(originsResponse(p.model, 60, p.offset, p.limit)))
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Forecast Lab words: no underscores, dashes or raw ids', () => {
  it('the form, with Advanced open, reads in full words', async () => {
    render(<ForecastView />)
    await screen.findByRole('checkbox', { name: /Random Walk/ })
    fireEvent.click(screen.getByRole('button', { name: /Advanced/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /GRU Neural Network/ }))
    await waitFor(() => expect(screen.getByTestId('estimate-text')).toBeInTheDocument())
    expect(offenders()).toEqual([])
    expect(screen.getByLabelText('Symbol')).toHaveAttribute('placeholder', 'For example SPY, Apple or Bitcoin')
  })

  it('the results, charts and tables read in full words', async () => {
    mocks.forecast.mockResolvedValue(makeForecast([DRIFT, ARIMA, RW, LGBM]))
    render(<ForecastView />)
    await screen.findByRole('checkbox', { name: 'Drift' })
    fireEvent.click(screen.getByRole('button', { name: 'Run forecast' }))
    await screen.findByTestId('forecast-results')
    await screen.findByTestId('origins-range')
    await waitFor(() => expect(mocks.react).toHaveBeenCalled())
    expect(offenders()).toEqual([])
    // Dates are long dates, never ISO.
    expect(document.body.textContent).toContain('1 January 2020 to 31 December 2024')
    expect(document.body.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/)
  })
})
