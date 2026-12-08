import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('plotly.js-dist-min', () => {
  const api = { react: vi.fn(() => Promise.resolve()), restyle: vi.fn(() => Promise.resolve()), purge: vi.fn(), downloadImage: vi.fn(), Plots: { resize: vi.fn() } }
  return { default: api, ...api }
})

import App from '../../src/App'
import { setMotionInTest } from '../../src/components'
import { initialSimState, useSimStore } from '../../src/state/simStore'
import { useScenarioStore } from '../../src/state/scenarios'
import { buildCsv } from '../../src/views/simulate/exportCsv'
import { ENGINE_LIST, fixture, json } from '../sim/helpers'

let fetchMock: ReturnType<typeof vi.fn>
let runSeq = 0
const result = () => fixture({ run_id: `run-${++runSeq}`, params: { mu: 0.0006, sigma: 0.01 } })

beforeEach(() => {
  runSeq = 0
  window.location.hash = '#/simulate'
  useSimStore.setState({ ...initialSimState })
  fetchMock = vi.fn((url: string) => {
    if (url.startsWith('/api/engines')) return json(ENGINE_LIST)
    if (url.startsWith('/api/symbols')) return json([])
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
const press = () => fireEvent.submit(screen.getByRole('form', { name: 'Simulation settings' }))

describe('share links (C2, C3, bug a)', () => {
  test('run=1 starts exactly one run, also under StrictMode', async () => {
    window.location.hash = '#/simulate?h=21&run=1'
    render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
    await waitFor(() => expect(calls()).toHaveLength(1))
    await screen.findAllByTestId('stat-card')
    expect(calls()).toHaveLength(1)
    expect(window.location.hash).not.toContain('run=1')
  })

  test('run=1 does not start a run over the size limit', async () => {
    window.location.hash = '#/simulate?n=100000&h=2520&run=1'
    render(<App />)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50))
    })
    expect(calls()).toHaveLength(0)
  })

  test('a link pasted while the simulator is open is applied (hashchange)', async () => {
    render(<App />)
    await screen.findByRole('form', { name: 'Simulation settings' })
    act(() => {
      window.location.hash = '#/simulate?h=63'
    })
    await waitFor(() => expect(useSimStore.getState().horizon).toBe(63))
  })
})

describe('paths field (bug c)', () => {
  test('a typed count below 1,000 shows a message and blocks the run until it is fixed', async () => {
    render(<App />)
    const field = screen.getByTestId('slider-paths-field')
    fireEvent.focus(field)
    fireEvent.change(field, { target: { value: '5' } })
    expect(screen.getByTestId('slider-paths')).toHaveTextContent('At least 1,000 paths are needed.')
    expect(screen.getByRole('button', { name: 'Run' })).toBeDisabled()
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
    expect(calls()).toHaveLength(0)
    fireEvent.change(field, { target: { value: '2000' } })
    expect(screen.getByTestId('slider-paths')).not.toHaveTextContent('At least')
    expect(screen.getByRole('button', { name: 'Run' })).toBeEnabled()
  })
})

describe('histogram and export', () => {
  test('Ctrl+Enter with the histogram focused does not select a bar', async () => {
    render(<App />)
    press()
    await screen.findAllByTestId('stat-card')
    const hist = screen.getByTestId('outcome-histogram')
    hist.focus()
    fireEvent.keyDown(hist, { key: 'Enter', ctrlKey: true })
    expect(useSimStore.getState().selectedRange).toBeNull()
    fireEvent.keyDown(hist, { key: 'Enter' })
    expect(useSimStore.getState().selectedRange).not.toBeNull()
  })

  test('one fixed status line: Clear selection is a chip in it and there is no second Final prices card', async () => {
    render(<App />)
    press()
    await screen.findAllByTestId('stat-card')
    act(() => useSimStore.getState().setSelectedRange({ lo: 100, hi: 120, bin: 1, last: false }))
    const line = screen.getByTestId('selection-status').parentElement as HTMLElement
    expect(within(line).getByRole('button', { name: 'Clear selection' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Clear selection' })).toHaveLength(1)
    expect(screen.getAllByText('Final prices', { selector: 'h3' })).toHaveLength(1)
  })

  test('the export control is a disclosure with buttons, not a menu', async () => {
    render(<App />)
    press()
    await screen.findAllByTestId('stat-card')
    const trigger = within(screen.getByTestId('export-menu')).getByRole('button', { name: /Export/ })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.queryByRole('menuitem')).toBeNull()
  })

  test('CSV cells that start like a formula are written as plain text', () => {
    const base = fixture()
    const csv = buildCsv({ ...base, data: { ...base.data, symbol: '=HYPERLINK("x")' } })
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`)
  })
})

describe('scenarios (C14)', () => {
  test('a saved scenario keeps the real seed and the SAMPLE flag', () => {
    const r = fixture({ is_sample: true, extra: { seed: 123 } })
    const sc = useScenarioStore.getState().save(r, 'h=21')
    expect(sc.seed).toBe(123)
    expect(sc.isSample).toBe(true)
  })
})
