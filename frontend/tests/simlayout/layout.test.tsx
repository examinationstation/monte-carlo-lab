import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('plotly.js-dist-min', () => {
  const api = { react: vi.fn(() => Promise.resolve()), restyle: vi.fn(() => Promise.resolve()), purge: vi.fn(), downloadImage: vi.fn(), Plots: { resize: vi.fn() } }
  return { default: api, ...api }
})

import App from '../../src/App'
import { setMotionInTest } from '../../src/components'
import { initialSimState, useSimStore } from '../../src/state/simStore'
import { ENGINE_LIST, fixture, json, openAdvanced } from '../sim/helpers'

let fetchMock: ReturnType<typeof vi.fn>
let runSeq = 0
let delayMs = 0
const result = () => fixture({ run_id: `run-${++runSeq}`, params: { mu: 0.0006, sigma: 0.01 } })

beforeEach(() => {
  runSeq = 0
  delayMs = 0
  window.location.hash = '#/simulate'
  useSimStore.setState({ ...initialSimState })
  fetchMock = vi.fn((url: string) => {
    if (url.startsWith('/api/engines')) return json(ENGINE_LIST)
    if (url.startsWith('/api/symbols')) return json([])
    if (delayMs > 0) return new Promise<Response>((res) => setTimeout(() => res(new Response(JSON.stringify(result()), { status: 200 })), delayMs))
    return json(result())
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  setMotionInTest(false)
  vi.unstubAllGlobals()
  window.localStorage.removeItem('omega-scenarios')
})

const calls = () => fetchMock.mock.calls.filter((c) => String(c[0]) === '/api/simulate')
const body = (i: number) => JSON.parse(calls()[i][1].body)
// jsdom does not snap a range input's value to its step, so a click on Run can be blocked by form validation there; a real
// browser snaps it. Submitting the form is the same code path as pressing the button.
const press = () => fireEvent.submit(screen.getByRole('form', { name: 'Simulation settings' }))
const run = async () => {
  const before = calls().length
  press()
  await waitFor(() => expect(calls()).toHaveLength(before + 1))
  await screen.findAllByTestId('stat-card')
}

describe('answer first', () => {
  test('verdict, fit window, meaning lines and the risk context come from the result', async () => {
    render(<App />)
    await run()
    expect(screen.getByTestId('verdict')).toHaveTextContent(/^In 57 of 100 simulated paths SPY ends higher after 4 trading days \(0\.0 years\)\. Median end price \$104\.00; 9 in 10 paths end between \$88\.00 and \$120\.00\.$/)
    expect(screen.getByTestId('verdict')).toHaveAttribute('aria-live', 'polite')
    expect(screen.getByTestId('panel-fan')).toHaveTextContent('Fitted on 2,516 daily bars, 1 Jan 2015 to 1 Jan 2025. Drift 15.1% a year, volatility 15.9% a year.')
    const cards = screen.getAllByTestId('stat-card')
    expect(cards).toHaveLength(4)
    expect(cards[0]).toHaveTextContent('Half of the simulated paths end above this price and half below.')
    expect(cards[1]).toHaveTextContent('57 of 100 simulated paths end above the start price.')
    expect(cards[2]).toHaveTextContent('In 5 of 100 paths the loss is worse than this; $12.34 on a $100.00 start')
    expect(cards[3]).toHaveTextContent('In 5 of 100 paths the fall is worse than 40.0%')
  })

  test('the first run shows a skeleton fan and the real number of paths, a rerun keeps the old result dimmed', async () => {
    delayMs = 150
    render(<App />)
    press()
    expect(await screen.findByTestId('skeleton-fan')).toBeInTheDocument()
    expect(screen.getByTestId('sim-skeleton-label')).toHaveTextContent('Simulating 10,000 paths')
    await screen.findAllByTestId('stat-card')
    expect(screen.queryByTestId('skeleton-fan')).toBeNull()
    press()
    await waitFor(() => expect(screen.getByTestId('stale-progress')).toBeInTheDocument())
    expect(screen.queryByTestId('skeleton-fan')).toBeNull()
    expect(screen.getByTestId('panel-fan')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByTestId('stale-progress')).toBeNull())
  })

  test('the view toggle has Fan, Paths and Histogram; Histogram shows the main histogram without a new run', async () => {
    render(<App />)
    await run()
    const toggle = screen.getByTestId('view-toggle')
    expect(within(toggle).getAllByRole('radio').map((x) => x.textContent)).toEqual(['Fan', 'Paths', 'Histogram'])
    fireEvent.click(within(toggle).getByRole('radio', { name: 'Histogram' }))
    expect(useSimStore.getState().viewMode).toBe('hist')
    expect(await screen.findByTestId('outcome-histogram-main')).toBeInTheDocument()
    expect(calls()).toHaveLength(1)
  })

  test('with motion on the verdict fades in last; with reduced motion it is there at once', async () => {
    setMotionInTest(true)
    render(<App />)
    await run()
    const v = screen.getByTestId('verdict')
    expect(v.style.opacity).toBe('0')
    await waitFor(() => expect(screen.getByTestId('verdict').style.opacity).toBe('1'), { timeout: 2000 })
    cleanup()
    setMotionInTest(false)
    render(<App />)
    await run()
    expect(screen.getByTestId('verdict').style.opacity).toBe('1')
  })
})

describe('outlook presets', () => {
  test('disabled with the reason until a run has fitted the model', async () => {
    render(<App />)
    const row = screen.getByTestId('preset-row')
    expect(within(row).getAllByRole('radio')).toHaveLength(3)
    within(row).getAllByRole('radio').forEach((b) => expect(b).toBeDisabled())
    expect(within(row).getByText('Run once to fit the model')).toBeInTheDocument()
    await run()
    within(screen.getByTestId('preset-row')).getAllByRole('radio').forEach((b) => expect(b).toBeEnabled())
    expect(screen.getByTestId('preset-line')).toHaveTextContent('The fitted drift and volatility')
  })

  test('a model without drift and volatility says so', async () => {
    useSimStore.setState({ engine: 'heston' })
    render(<App />)
    await run()
    expect(screen.getByTestId('preset-row')).toHaveTextContent('This model has no drift or volatility setting')
    within(screen.getByTestId('preset-row')).getAllByRole('radio').forEach((b) => expect(b).toBeDisabled())
  })

  test('Conservative writes daily overrides, leaves Advanced closed and sends the documented body; Balanced removes them', async () => {
    useSimStore.getState().setAutoUpdate(false)
    render(<App />)
    await run()
    fireEvent.click(within(screen.getByTestId('preset-row')).getByRole('radio', { name: 'Conservative' }))
    expect(useSimStore.getState().overrides).toEqual({ mu: 0.0006 * 0.5, sigma: 0.01 * 1.25 })
    expect(JSON.stringify(useSimStore.getState().toRequest())).toBe(
      `{"data":{"symbol":"SPY","source":"auto"},"engine":"gbm","horizon_days":252,"n_paths":10000,"seed":42,"antithetic":false,"qmc":false,"display_paths":300,"engine_params":{"mu":${0.0006 * 0.5},"sigma":${0.01 * 1.25}}}`,
    )
    expect(screen.getByRole('button', { name: /^Advanced/ })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByTestId('slider-drift')).toBeInTheDocument()
    expect(within(screen.getByTestId('preset-row')).getByRole('radio', { name: 'Conservative' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(within(screen.getByTestId('preset-row')).getByRole('radio', { name: 'Balanced' }))
    expect(useSimStore.getState().overrides).toEqual({})
    expect(JSON.stringify(useSimStore.getState().toRequest())).toBe(
      '{"data":{"symbol":"SPY","source":"auto"},"engine":"gbm","horizon_days":252,"n_paths":10000,"seed":42,"antithetic":false,"qmc":false,"display_paths":300}',
    )
  })
})

describe('address', () => {
  test('a link with inputs and run=1 applies them, runs once, and the run flag leaves the address', async () => {
    window.location.hash = '#/simulate?s=QQQ&h=504&n=5000&seed=7&run=1'
    render(<App />)
    await waitFor(() => expect(calls()).toHaveLength(1))
    expect(body(0)).toEqual({ data: { symbol: 'QQQ', source: 'auto' }, engine: 'gbm', horizon_days: 504, n_paths: 5000, seed: 7, antithetic: false, qmc: false, display_paths: 300 })
    expect(window.location.hash).not.toContain('run=1')
    expect(window.location.hash).toContain('s=QQQ')
    await screen.findAllByTestId('stat-card')
    expect(calls()).toHaveLength(1)
    // the seed is an Advanced input, so the block opened by itself
    expect(screen.getByRole('button', { name: /^Advanced/ })).toHaveAttribute('aria-expanded', 'true')
  })

  test('a link with only run=1 runs the defaults once', async () => {
    window.location.hash = '#/simulate?run=1'
    render(<App />)
    await waitFor(() => expect(calls()).toHaveLength(1))
    expect(body(0)).toMatchObject({ data: { symbol: 'SPY' }, horizon_days: 252, n_paths: 10000, seed: 42 })
    expect(window.location.hash).toBe('#/simulate')
  })

  test('invalid values are ignored and named in a dismissible notice', async () => {
    window.location.hash = '#/simulate?h=99999&e=nope&n=2000'
    render(<App />)
    const note = await screen.findByTestId('url-rejected')
    expect(note).toHaveTextContent('engine, horizon')
    expect(useSimStore.getState().horizon).toBe(252)
    expect(useSimStore.getState().n_paths).toBe(2000)
    expect(calls()).toHaveLength(0)
    fireEvent.click(within(note).getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByTestId('url-rejected')).toBeNull()
  })

  test('changes write back to the address 300 ms later, without a hashchange', async () => {
    render(<App />)
    await new Promise((r) => setTimeout(r, 50)) // the hash set by the test setup fires its own event
    const onHash = vi.fn()
    window.addEventListener('hashchange', onHash)
    act(() => useSimStore.getState().setHorizon(504))
    await waitFor(() => expect(window.location.hash).toBe('#/simulate?h=504'), { timeout: 1500 })
    expect(onHash).not.toHaveBeenCalled()
    window.removeEventListener('hashchange', onHash)
  })
})

describe('shortcuts', () => {
  test('Ctrl+Enter runs once, R runs once, typing R in the symbol box does not run', async () => {
    useSimStore.getState().setAutoUpdate(false)
    render(<App />)
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(calls()).toHaveLength(1))
    await screen.findAllByTestId('stat-card')
    expect(calls()).toHaveLength(1)
    fireEvent.keyDown(window, { key: 'r' })
    await waitFor(() => expect(calls()).toHaveLength(2))
    await screen.findAllByTestId('stat-card')
    fireEvent.keyDown(screen.getByLabelText('Symbol'), { key: 'r' })
    await new Promise((r) => setTimeout(r, 50))
    expect(calls()).toHaveLength(2)
  })

  test('a press while a run is pending, or over the size limit, does nothing', async () => {
    delayMs = 200
    render(<App />)
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(calls()).toHaveLength(1))
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
    expect(calls()).toHaveLength(1)
    await screen.findAllByTestId('stat-card')
    act(() => useSimStore.setState({ n_paths: 100000, horizon: 2520 }))
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
    expect(calls()).toHaveLength(1)
  })

  test('Shift+R resets the inputs with a toast; V cycles Fan, Paths, Histogram', async () => {
    useSimStore.getState().setAutoUpdate(false)
    render(<App />)
    act(() => {
      useSimStore.getState().setHorizon(504)
      useSimStore.getState().setTarget(500)
      useSimStore.getState().setSeed(9)
    })
    fireEvent.keyDown(window, { key: 'R', shiftKey: true })
    expect(useSimStore.getState()).toMatchObject({ horizon: 252, target: null, seed: 9 })
    expect(await screen.findByText('Inputs reset')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'v' })
    expect(useSimStore.getState().viewMode).toBe('paths')
    fireEvent.keyDown(window, { key: 'v' })
    expect(useSimStore.getState().viewMode).toBe('hist')
    fireEvent.keyDown(window, { key: 'v' })
    expect(useSimStore.getState().viewMode).toBe('fan')
  })
})

describe('live update while a slider is dragged', () => {
  test('a small run follows the drag 250 ms after the last change', async () => {
    render(<App />)
    await run()
    const slider = screen.getByRole('slider', { name: 'Horizon' })
    fireEvent.pointerDown(slider)
    fireEvent.change(slider, { target: { value: '200' } })
    fireEvent.change(slider, { target: { value: '180' } })
    expect(calls()).toHaveLength(1)
    await waitFor(() => expect(calls()).toHaveLength(2), { timeout: 1500 })
    expect(body(1).horizon_days).toBe(180)
    fireEvent.pointerUp(slider)
    await screen.findAllByTestId('stat-card')
    await new Promise((r) => setTimeout(r, 700))
    expect(calls()).toHaveLength(2)
  })

  test('a drag that ends where it began sends nothing, and an oversized drag waits for the release', async () => {
    render(<App />)
    await run()
    const slider = screen.getByRole('slider', { name: 'Horizon' })
    fireEvent.pointerDown(slider)
    fireEvent.change(slider, { target: { value: '200' } })
    fireEvent.change(slider, { target: { value: '252' } })
    fireEvent.pointerUp(slider)
    await new Promise((r) => setTimeout(r, 900))
    expect(calls()).toHaveLength(1)
    // 10,000 paths by 400 days is over the live limit: nothing runs during the drag
    fireEvent.pointerDown(slider)
    fireEvent.change(slider, { target: { value: '400' } })
    await new Promise((r) => setTimeout(r, 500))
    expect(calls()).toHaveLength(1)
    fireEvent.pointerUp(slider)
  })

  test('typing in the horizon box is not a drag', async () => {
    render(<App />)
    await run()
    const box = screen.getByRole('spinbutton', { name: 'Horizon' })
    fireEvent.change(box, { target: { value: '200' } })
    await new Promise((r) => setTimeout(r, 350))
    expect(calls()).toHaveLength(1)
  })
})

describe('phone layout', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width: 767px'), media: q, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }))
  })

  test('Inputs and Results switch, results come first after a run, a sticky summary shows the answer', async () => {
    render(<App />)
    const sw = screen.getByTestId('mobile-switch')
    expect(within(sw).getAllByRole('radio').map((x) => x.textContent)).toEqual(['Inputs', 'Results'])
    expect(screen.queryByTestId('inputs-summary')).toBeNull()
    expect(screen.queryByRole('button', { name: /Edit inputs/ })).toBeNull()
    expect(screen.queryByTestId('result-summary')).toBeNull()
    expect(screen.getByTestId('sim-inputs').closest('[hidden]')).toBeNull()
    await run()
    expect(within(sw).getByRole('radio', { name: 'Results' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByTestId('sim-inputs').closest('[hidden]')).not.toBeNull()
    // The sticky summary only shows on the Inputs tab (on Results its button would do nothing).
    expect(screen.queryByTestId('result-summary')).toBeNull()
    fireEvent.click(within(sw).getByRole('radio', { name: 'Inputs' }))
    const summary = screen.getByTestId('result-summary')
    expect(summary).toHaveTextContent('$104.00')
    expect(summary).toHaveTextContent('56.8%')
    expect(summary).toHaveClass('sticky-summary')
    expect(within(summary).getByRole('button', { name: /show results/i })).toBeInTheDocument()
    expect(screen.getByTestId('sim-inputs').closest('[hidden]')).toBeNull()
    expect(screen.getByTestId('panel-fan').closest('[hidden]')).not.toBeNull()
    fireEvent.click(within(screen.getByTestId('result-summary')).getByRole('button'))
    expect(screen.getByTestId('panel-fan').closest('[hidden]')).toBeNull()
    expect(within(sw).getByRole('radio', { name: 'Results' })).toHaveAttribute('aria-checked', 'true')
  })
})

describe('selected price range', () => {
  test('the status line counts the shown paths and the share of all paths; Escape and a new run clear it', async () => {
    useSimStore.getState().setAutoUpdate(false)
    render(<App />)
    await run()
    expect(screen.queryByTestId('selection-status')).toBeNull()
    act(() => useSimStore.getState().setSelectedRange({ lo: 100, hi: 120, bin: 1, last: false }))
    const line = screen.getByTestId('selection-status')
    expect(line).toHaveTextContent('1 of 2 shown paths end between $100 and $120 (50.0% of all paths)')
    expect(line).toHaveAttribute('aria-live', 'polite')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(useSimStore.getState().selectedRange).toBeNull()
    expect(screen.queryByTestId('selection-status')).toBeNull()
    act(() => useSimStore.getState().setSelectedRange({ lo: 100, hi: 120, bin: 1, last: false }))
    await run()
    await waitFor(() => expect(useSimStore.getState().selectedRange).toBeNull())
  })
})

describe('request safety', () => {
  test('the default state and a rerun after edits send the recorded bodies', async () => {
    render(<App />)
    await run()
    expect(JSON.stringify(body(0))).toBe(
      '{"data":{"symbol":"SPY","source":"auto"},"engine":"gbm","horizon_days":252,"n_paths":10000,"seed":42,"antithetic":false,"qmc":false,"display_paths":300}',
    )
    openAdvanced()
    fireEvent.focus(screen.getByLabelText('Seed'))
    fireEvent.change(screen.getByLabelText('Seed'), { target: { value: '7' } })
    fireEvent.blur(screen.getByLabelText('Seed'))
    await waitFor(() => expect(calls()).toHaveLength(2), { timeout: 2000 })
    expect(JSON.stringify(body(1))).toBe(
      '{"data":{"symbol":"SPY","source":"auto"},"engine":"gbm","horizon_days":252,"n_paths":10000,"seed":7,"antithetic":false,"qmc":false,"display_paths":300}',
    )
  })
})
