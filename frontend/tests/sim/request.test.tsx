/**
 * Request body safety (Wave 13, HARD constraint): the simulator redesign must send byte identical request bodies for
 * identical inputs. The literals below were recorded from the Wave 12 store (`toRequest()` before any change) and from
 * docs/verify/wave13-baseline.json (`ui.requests[0].request_body`).
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('plotly.js-dist-min', () => {
  const api = { react: vi.fn(() => Promise.resolve()), restyle: vi.fn(() => Promise.resolve()), purge: vi.fn(), downloadImage: vi.fn(), Plots: { resize: vi.fn() } }
  return { default: api, ...api }
})

import App from '../../src/App'
import { stableJson } from '../../src/snapshot/replay'
import { initialSimState, useSimStore } from '../../src/state/simStore'
import { BASELINE_BODY, ENGINE_LIST, fixture, json, openAdvanced } from './helpers'

/** toRequest() of the default state, copied from ui.requests[0].request_body of docs/verify/wave13-baseline.json. */
const BASELINE = BASELINE_BODY

/** Recorded from the Wave 12 store (exact JSON text, key order included). */
const RECORDED = {
  default: '{"data":{"symbol":"SPY","source":"auto"},"engine":"gbm","horizon_days":252,"n_paths":10000,"seed":42,"antithetic":false,"qmc":false,"display_paths":300}',
  B: '{"data":{"symbol":"QQQ","source":"yfinance","start":"2016-01-01","end":"2026-01-01"},"engine":"heston","horizon_days":504,"n_paths":25000,"seed":7,"antithetic":true,"qmc":false,"display_paths":300,"target":450,"stop":380,"engine_params":{"kappa":3.5}}',
  C: '{"data":{"symbol":"BTC/USD","source":"ccxt"},"engine":"gbm","horizon_days":90,"n_paths":100000,"seed":42,"antithetic":false,"qmc":true,"display_paths":300,"engine_params":{"mu":0.0004,"sigma":0.031}}',
  D: '{"data":{"symbol":"SPY","source":"auto"},"engine":"copula","horizon_days":21,"n_paths":1000,"seed":0,"antithetic":false,"qmc":false,"display_paths":300,"copula_symbols":["QQQ","IWM"],"copula_family":"student_t"}',
}

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  window.location.hash = '#/simulate'
  useSimStore.setState({ ...initialSimState })
  fetchMock = vi.fn((url: string) => {
    if (url.startsWith('/api/engines')) return json(ENGINE_LIST)
    if (url.startsWith('/api/symbols')) return json([])
    return json(fixture({ params: { mu: 0.0006, sigma: 0.01 } }))
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const req = () => useSimStore.getState().toRequest()
const simulateCalls = () => fetchMock.mock.calls.filter((c) => String(c[0]) === '/api/simulate')

/** Focus and blur every field of the inputs panel, Advanced included. */
function touchEveryField() {
  const panel = screen.getByTestId('sim-inputs')
  const fields = panel.querySelectorAll<HTMLElement>('input, select, textarea')
  expect(fields.length).toBeGreaterThan(8)
  for (const el of Array.from(fields)) {
    fireEvent.focus(el)
    fireEvent.blur(el)
  }
}

describe('request body is byte identical to Wave 12', () => {
  test('the baseline literal matches docs/verify/wave13-baseline.json', () => {
    const file = resolve(process.cwd(), '../docs/verify/wave13-baseline.json')
    if (!existsSync(file)) return
    const doc = JSON.parse(readFileSync(file, 'utf-8'))
    expect(stableJson(doc.ui.requests[0].request_body)).toBe(stableJson(BASELINE))
  })

  test('default state: toRequest() equals the baseline and the recorded text', () => {
    expect(req()).toEqual(BASELINE)
    expect(stableJson(req())).toBe(stableJson(BASELINE))
    expect(JSON.stringify(req())).toBe(RECORDED.default)
  })

  test('mount, focus and blur every field before a run: toRequest() still equals the baseline', async () => {
    render(<App />)
    openAdvanced()
    await screen.findByRole('option', { name: 'Heston Stochastic Volatility' })
    touchEveryField()
    expect(req()).toEqual(BASELINE)
    expect(JSON.stringify(req())).toBe(RECORDED.default)
    expect(simulateCalls()).toHaveLength(0)
  })

  test('after a run, focusing and blurring every field (sliders included) still gives the baseline', async () => {
    render(<App />)
    openAdvanced()
    await screen.findByRole('option', { name: 'Heston Stochastic Volatility' })
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    await waitFor(() => expect(simulateCalls()).toHaveLength(1))
    await screen.findAllByTestId('stat-card')
    expect(screen.getByRole('spinbutton', { name: 'Drift' })).toBeEnabled()
    touchEveryField()
    for (const el of within(screen.getByTestId('sim-inputs')).getAllByRole('slider')) {
      fireEvent.focus(el)
      fireEvent.blur(el)
    }
    expect(req()).toEqual(BASELINE)
    expect(JSON.stringify(req())).toBe(RECORDED.default)
    expect(JSON.parse(simulateCalls()[0][1].body)).toEqual(BASELINE)
    // the posted body is the baseline too, and no further run was started by touching fields
    expect(simulateCalls()).toHaveLength(1)
  })

  test('edited states equal the recorded literals', () => {
    useSimStore.setState({ ...initialSimState, symbol: 'QQQ', engine: 'heston', horizon: 504, n_paths: 25000, seed: 7, antithetic: true, target: 450, stop: 380, start: '2016-01-01', end: '2026-01-01', source: 'yfinance', overrides: { kappa: 3.5 } })
    expect(JSON.stringify(req())).toBe(RECORDED.B)
    useSimStore.setState({ ...initialSimState, symbol: 'BTC/USD', source: 'ccxt', horizon: 90, n_paths: 100000, qmc: true, overrides: { mu: 0.0004, sigma: 0.031 } })
    expect(JSON.stringify(req())).toBe(RECORDED.C)
    useSimStore.setState({ ...initialSimState, engine: 'copula', copulaSymbols: ['QQQ', 'IWM'], copulaFamily: 'student_t', horizon: 21, n_paths: 1000, seed: 0 })
    expect(JSON.stringify(req())).toBe(RECORDED.D)
  })

  test('UI only state (view, percentile, outcome target, auto update) never reaches the request', () => {
    const s = useSimStore.getState()
    s.setViewMode('paths')
    s.setPercentile(90)
    s.setOutcomeTarget(123)
    s.setAutoUpdate(false)
    expect(JSON.stringify(req())).toBe(RECORDED.default)
    expect(Object.keys(req())).not.toEqual(expect.arrayContaining(['viewMode', 'percentile', 'outcomeTarget', 'autoUpdate']))
  })

  test('editing horizon, paths and seed through the UI gives the body a Wave 12 user would have sent', async () => {
    useSimStore.getState().setAutoUpdate(false)
    render(<App />)
    const horizon = screen.getByRole('spinbutton', { name: 'Horizon' })
    fireEvent.change(horizon, { target: { value: '504' } })
    fireEvent.blur(horizon)
    const paths = screen.getByRole('spinbutton', { name: 'Number of paths' })
    fireEvent.change(paths, { target: { value: '5000' } })
    fireEvent.blur(paths)
    fireEvent.change(screen.getByLabelText('Seed'), { target: { value: '7' } })
    expect(JSON.stringify(req())).toBe(
      '{"data":{"symbol":"SPY","source":"auto"},"engine":"gbm","horizon_days":504,"n_paths":5000,"seed":7,"antithetic":false,"qmc":false,"display_paths":300}',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    await waitFor(() => expect(simulateCalls()).toHaveLength(1))
    expect(JSON.parse(simulateCalls()[0][1].body)).toEqual({ ...BASELINE, horizon_days: 504, n_paths: 5000, seed: 7 })
  })
})

describe('drift and volatility overrides (request body safety b and c)', () => {
  async function runOnce() {
    useSimStore.getState().setAutoUpdate(false)
    render(<App />)
    openAdvanced()
    await screen.findByRole('option', { name: 'Heston Stochastic Volatility' })
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    await screen.findAllByTestId('stat-card')
    await waitFor(() => expect(screen.getByRole('spinbutton', { name: 'Drift' })).toBeEnabled())
  }

  test('drift and volatility are disabled until the first result, with a hint', async () => {
    render(<App />)
    openAdvanced()
    await screen.findByRole('option', { name: 'Heston Stochastic Volatility' })
    expect(screen.getByRole('spinbutton', { name: 'Drift' })).toBeDisabled()
    expect(screen.getByRole('slider', { name: 'Volatility' })).toBeDisabled()
    // the hint shows under the Outlook presets and under the sliders
    expect(screen.getAllByText('Run once to fit the model').length).toBeGreaterThanOrEqual(1)
  })

  test('the fitted values show as annual percent (daily 0.0006 is 15.1 percent, daily 0.01 is 15.9 percent)', async () => {
    await runOnce()
    expect((screen.getByRole('spinbutton', { name: 'Drift' }) as HTMLInputElement).value).toBe('15.1')
    expect((screen.getByRole('spinbutton', { name: 'Volatility' }) as HTMLInputElement).value).toBe('15.9')
  })

  test('a drift commit at the fitted value writes no override', async () => {
    await runOnce()
    const drift = screen.getByRole('spinbutton', { name: 'Drift' })
    fireEvent.change(drift, { target: { value: '15.12' } }) // the same figure as shown, typed with more digits
    fireEvent.blur(drift)
    const vol = screen.getByRole('spinbutton', { name: 'Volatility' })
    fireEvent.change(vol, { target: { value: '15.9' } })
    fireEvent.blur(vol)
    expect(useSimStore.getState().overrides).toEqual({})
    expect(req().engine_params).toBeUndefined()
  })

  test('a drift commit that differs writes the DAILY value, and Reset to fitted deletes it', async () => {
    await runOnce()
    const drift = screen.getByRole('spinbutton', { name: 'Drift' })
    fireEvent.change(drift, { target: { value: '20' } })
    fireEvent.blur(drift)
    expect(useSimStore.getState().overrides.mu).toBeCloseTo(0.2 / 252, 12)
    expect(req().engine_params).toEqual({ mu: 0.2 / 252 })
    fireEvent.click(screen.getByRole('button', { name: 'Reset to fitted' }))
    expect(useSimStore.getState().overrides).toEqual({})
  })

  test('dragging does not write an override; only the commit does', async () => {
    await runOnce()
    const slider = screen.getByRole('slider', { name: 'Drift' })
    fireEvent.pointerDown(slider)
    fireEvent.change(slider, { target: { value: '30' } })
    expect(useSimStore.getState().overrides).toEqual({})
    fireEvent.pointerUp(slider)
    expect(useSimStore.getState().overrides.mu).toBeCloseTo(0.3 / 252, 12)
  })

  test('the paths slider maps back exactly: 10000 stays 10000', async () => {
    render(<App />)
    const slider = screen.getByRole('slider', { name: 'Number of paths' })
    fireEvent.change(slider, { target: { value: '500' } }) // position of 10000 on the log scale
    expect(useSimStore.getState().n_paths).toBe(10000)
  })
})
