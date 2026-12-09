import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('plotly.js-dist-min', () => {
  const api = { react: vi.fn(() => Promise.resolve()), restyle: vi.fn(() => Promise.resolve()), purge: vi.fn(), downloadImage: vi.fn(), Plots: { resize: vi.fn() } }
  return { default: api, ...api }
})

// The real chart is replaced by a probe that shows which compare and selection props the layout passes.
vi.mock('../../src/charts/sim', async (orig) => {
  const m = await orig<typeof import('../../src/charts/sim')>()
  return {
    ...m,
    SimChart: (p: { compare?: { label: string; scaled: boolean; p50: number[] } | null; selectedRange?: { lo: number } | null; mode: string; compact?: boolean }) => (
      <div
        data-testid="simchart-probe"
        data-mode={p.mode}
        data-compare={p.compare?.label ?? ''}
        data-scaled={String(p.compare?.scaled ?? '')}
        data-compare-end={p.compare ? String(p.compare.p50[p.compare.p50.length - 1]) : ''}
        data-selected={p.selectedRange ? String(p.selectedRange.lo) : ''}
        data-compact={String(!!p.compact)}
      />
    ),
  }
})

import App from '../../src/App'
import { SCENARIO_KEY, useScenarioStore } from '../../src/state/scenarios'
import { initialSimState, useSimStore } from '../../src/state/simStore'
import { ENGINE_LIST, fixture, json } from '../sim/helpers'

let fetchMock: ReturnType<typeof vi.fn>
let runSeq = 0
let S0 = 100
let symbol = 'SPY'
beforeEach(() => {
  runSeq = 0
  S0 = 100
  symbol = 'SPY'
  window.location.hash = '#/simulate'
  window.localStorage.removeItem(SCENARIO_KEY)
  useScenarioStore.getState().clear()
  useSimStore.setState({ ...initialSimState })
  useSimStore.getState().setAutoUpdate(false)
  fetchMock = vi.fn((url: string) => {
    if (url.startsWith('/api/engines')) return json(ENGINE_LIST)
    if (url.startsWith('/api/symbols')) return json([])
    if (url !== '/api/simulate') return json({ status: 'ok' })
    const r = fixture({ run_id: `run-${++runSeq}`, S0 })
    r.data.symbol = symbol
    return json(r)
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.localStorage.removeItem(SCENARIO_KEY)
})

const calls = () => fetchMock.mock.calls.filter((c) => String(c[0]) === '/api/simulate')
const press = () => fireEvent.submit(screen.getByRole('form', { name: 'Simulation settings' }))
const run = async () => {
  const before = calls().length
  press()
  await waitFor(() => expect(calls()).toHaveLength(before + 1))
  await waitFor(() => expect(screen.getAllByTestId('stat-card')).toHaveLength(4))
  await waitFor(() => expect(screen.getByTestId('verdict')).toBeInTheDocument())
}
const bar = () => within(screen.getByTestId('compare-bar'))

describe('compare bar', () => {
  test('Save scenario waits for a result, saves from the result only, and keeps at most three', async () => {
    render(<App />)
    expect(bar().getByRole('button', { name: 'Save scenario' })).toBeDisabled()
    expect(bar().getByTestId('compare-toggle')).toBeDisabled()
    await run()
    fireEvent.click(bar().getByRole('button', { name: 'Save scenario' }))
    const item = useScenarioStore.getState().items[0]
    expect(item).toMatchObject({ label: 'Scenario 1', symbol: 'SPY', horizon: 4, nPaths: 10000, S0: 100, runId: 'run-1' })
    expect(item.quantiles.p50).toEqual(fixture({ S0: 100 }).quantiles.p50)
    expect(item.query).toBe('')
    expect(bar().getByRole('button', { name: 'Scenario 1' })).toBeInTheDocument()
    expect(JSON.parse(window.localStorage.getItem(SCENARIO_KEY) ?? '{}').items).toHaveLength(1)
    for (let i = 0; i < 3; i++) fireEvent.click(bar().getByRole('button', { name: 'Save scenario' }))
    expect(useScenarioStore.getState().items.map((x) => x.label)).toEqual(['Scenario 2', 'Scenario 3', 'Scenario 4'])
    fireEvent.click(bar().getByRole('button', { name: 'Remove Scenario 3' }))
    expect(useScenarioStore.getState().items).toHaveLength(2)
  })

  test('the Compare switch passes the chosen scenario to the chart, scaled when the start price differs', async () => {
    render(<App />)
    await run()
    expect(screen.getByTestId('simchart-probe')).toHaveAttribute('data-compare', '')
    fireEvent.click(bar().getByRole('button', { name: 'Save scenario' }))
    fireEvent.click(bar().getByTestId('compare-toggle'))
    expect(useSimStore.getState().compareOn).toBe(true)
    let probe = screen.getByTestId('simchart-probe')
    expect(probe).toHaveAttribute('data-compare', 'Scenario 1')
    expect(probe).toHaveAttribute('data-scaled', 'false')
    // the same inputs with another start price: every value is scaled by today's start price over the saved one
    S0 = 150
    await run()
    probe = screen.getByTestId('simchart-probe')
    expect(probe).toHaveAttribute('data-scaled', 'true')
    expect(Number(probe.getAttribute('data-compare-end'))).toBeCloseTo(104 * 1.5, 9)
    fireEvent.click(bar().getByTestId('compare-toggle'))
    expect(screen.getByTestId('simchart-probe')).toHaveAttribute('data-compare', '')
  })

  test('another symbol cannot be overlaid and the page says why', async () => {
    render(<App />)
    await run()
    fireEvent.click(bar().getByRole('button', { name: 'Save scenario' }))
    fireEvent.click(bar().getByTestId('compare-toggle'))
    symbol = 'QQQ'
    await run()
    expect(screen.getByTestId('simchart-probe')).toHaveAttribute('data-compare', '')
    expect(screen.getByTestId('compare-note')).toHaveTextContent('Scenario 1 is for SPY, so it cannot be drawn on QQQ.')
  })

  test('the chart gets the chosen price range and the compact flag follows the screen', async () => {
    render(<App />)
    await run()
    expect(screen.getByTestId('simchart-probe')).toHaveAttribute('data-compact', 'false')
    expect(screen.getByTestId('simchart-probe')).toHaveAttribute('data-selected', '')
    fireEvent.click(screen.getByRole('radio', { name: 'Paths' }))
    expect(screen.getByTestId('simchart-probe')).toHaveAttribute('data-mode', 'paths')
  })
})

describe('share and export', () => {
  test('Copy link copies the address of the current inputs and says so', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    render(<App />)
    useSimStore.getState().setHorizon(504)
    fireEvent.click(bar().getByTestId('share-link'))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}${window.location.pathname}#/simulate?h=504`)
    expect(await screen.findByText('Link copied')).toBeInTheDocument()
  })

  test('the Export menu offers CSV and PNG; the CSV holds the dates and quantiles', async () => {
    const blobs: Blob[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    ;(URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = (b: Blob) => {
      blobs.push(b)
      return 'blob:test'
    }
    ;(URL as unknown as { revokeObjectURL: () => void }).revokeObjectURL = () => {}
    render(<App />)
    expect(within(screen.getByTestId('export-menu')).getByRole('button', { name: /Export/ })).toBeDisabled()
    await run()
    fireEvent.click(within(screen.getByTestId('export-menu')).getByRole('button', { name: /Export/ }))
    const items = within(screen.getByRole('group', { name: 'Export options' })).getAllByRole('button')
    expect(items.map((i) => i.textContent)).toEqual(['Table as CSV', 'Chart as PNG'])
    fireEvent.click(items[0])
    expect(click).toHaveBeenCalledTimes(1)
    const text = await new Promise<string>((res) => {
      const fr = new FileReader()
      fr.onload = () => res(String(fr.result))
      fr.readAsText(blobs[0])
    })
    expect(text.split('\n')[0]).toBe('symbol,SPY')
    expect(text).toContain('date,p05,p25,p50,p75,p95')
    expect(text).toContain('2025-01-07,')
    expect(screen.queryByRole('group', { name: 'Export options' })).toBeNull()
    click.mockRestore()
  })

  test('PNG without a drawn fan says to switch views instead of failing silently', async () => {
    render(<App />)
    await run()
    fireEvent.click(within(screen.getByTestId('export-menu')).getByRole('button', { name: /Export/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Chart as PNG' }))
    expect(await screen.findByText('Switch to Fan or Paths to save the chart as a picture')).toBeInTheDocument()
  })
})
