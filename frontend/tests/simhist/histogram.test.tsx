import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  react: vi.fn((..._args: unknown[]) => Promise.resolve()),
  restyle: vi.fn((..._args: unknown[]) => Promise.resolve()),
  purge: vi.fn(),
  downloadImage: vi.fn(),
  resize: vi.fn(),
}))
vi.mock('plotly.js-dist-min', () => {
  const api = { react: mocks.react, restyle: mocks.restyle, purge: mocks.purge, downloadImage: mocks.downloadImage, Plots: { resize: mocks.resize } }
  return { default: api, ...api }
})

import { CompactOutcome, OutcomePanel } from '../../src/views/simulate/OutcomePanel'
import { initialSimState, useSimStore } from '../../src/state/simStore'
import { fixture } from '../sim/helpers'
import type { SimResult } from '../../src/api/client'

/** The plot box as the browser would report it: 400 px wide, 280 px tall. */
const RECT = { left: 0, top: 0, right: 400, bottom: 280, width: 400, height: 280, x: 0, y: 0, toJSON: () => ({}) }
/** Plot x for the middle of the 328 px wide plot (margin 56 left, 16 right) is 220. */
const MIDDLE_X = 220
const PLOT_Y = 100

const histBox = (testId = 'outcome-histogram') => screen.getByTestId(testId)

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({})) as unknown as HTMLCanvasElement['getContext'])
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(RECT as DOMRect)
  mocks.react.mockClear()
  mocks.restyle.mockClear()
  useSimStore.setState({ ...initialSimState })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('histogram selection with the pointer', () => {
  test('a click on a bar selects that price range in the store', () => {
    render(<OutcomePanel r={fixture()} height={280} />)
    fireEvent.click(histBox(), { clientX: MIDDLE_X, clientY: PLOT_Y }) // the middle price falls in bin 1 (100 to 120)
    expect(useSimStore.getState().selectedRange).toEqual({ lo: 100, hi: 120, bin: 1, last: false })
    expect(screen.getByRole('button', { name: 'Clear selection' })).toBeInTheDocument()
  })

  test('a click outside the bars selects nothing', () => {
    render(<OutcomePanel r={fixture()} height={280} />)
    fireEvent.click(histBox(), { clientX: 10, clientY: PLOT_Y }) // left of the plot margin
    expect(useSimStore.getState().selectedRange).toBeNull()
    expect(screen.queryByRole('button', { name: 'Clear selection' })).toBeNull()
  })

  test('the Clear selection button clears the store', () => {
    render(<OutcomePanel r={fixture()} height={280} />)
    fireEvent.click(histBox(), { clientX: MIDDLE_X, clientY: PLOT_Y })
    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(useSimStore.getState().selectedRange).toBeNull()
  })

  test('a selection made in one histogram shows in the compact one too', () => {
    render(
      <>
        <OutcomePanel r={fixture()} height={280} />
        <CompactOutcome r={fixture()} height={160} />
      </>,
    )
    fireEvent.click(histBox(), { clientX: MIDDLE_X, clientY: PLOT_Y })
    expect(screen.getAllByRole('button', { name: 'Clear selection' })).toHaveLength(2)
    expect(within(screen.getByTestId('hist-compact')).getByRole('button', { name: 'Clear selection' })).toBeInTheDocument()
  })

  test('a selection survives a change of percentile', () => {
    render(<OutcomePanel r={fixture()} height={280} />)
    fireEvent.click(histBox(), { clientX: MIDDLE_X, clientY: PLOT_Y })
    fireEvent.change(screen.getByTestId('percentile-select'), { target: { value: '75' } })
    expect(useSimStore.getState().percentile).toBe(75)
    expect(useSimStore.getState().selectedRange).toEqual({ lo: 100, hi: 120, bin: 1, last: false })
    expect(screen.getByRole('button', { name: 'Clear selection' })).toBeInTheDocument()
  })

  test('a new run clears the selection', () => {
    const { rerender } = render(<OutcomePanel r={fixture({ run_id: 'run-1' })} height={280} />)
    fireEvent.click(histBox(), { clientX: MIDDLE_X, clientY: PLOT_Y })
    rerender(<OutcomePanel r={fixture({ run_id: 'run-2' })} height={280} />)
    expect(useSimStore.getState().selectedRange).toBeNull()
  })

  test('hovering never redraws the figure', async () => {
    render(<OutcomePanel r={fixture()} height={280} />)
    await waitFor(() => expect(mocks.react).toHaveBeenCalled())
    const before = mocks.react.mock.calls.length
    for (const x of [70, 120, 180, 220, 260, 300]) fireEvent.pointerMove(histBox(), { clientX: x, clientY: PLOT_Y })
    fireEvent.pointerLeave(histBox())
    expect(mocks.react.mock.calls.length).toBe(before)
  })

  test('a selection redraws the figure once, with the chosen bar in the accent and the others dimmed', async () => {
    render(<OutcomePanel r={fixture()} height={280} />)
    await waitFor(() => expect(mocks.react).toHaveBeenCalled())
    const before = mocks.react.mock.calls.length
    fireEvent.click(histBox(), { clientX: MIDDLE_X, clientY: PLOT_Y })
    await waitFor(() => expect(mocks.react.mock.calls.length).toBe(before + 1))
    const data = mocks.react.mock.calls.at(-1)?.[1] as { marker: { color: string[] } }[]
    const colors = data[0].marker.color
    expect(colors).toHaveLength(3)
    expect(colors[1]).not.toBe(colors[0]) // the accent bar differs from the dimmed loss tint
    expect(colors[1]).not.toBe(colors[2]) // and from the dimmed neutral bar
  })
})

describe('histogram selection with the keyboard', () => {
  test('the group is focusable and labelled for keyboard use', () => {
    render(<OutcomePanel r={fixture()} height={280} />)
    const group = screen.getByRole('group', { name: 'Histogram of final prices. Use the arrow keys to pick a price range, Enter to select.' })
    expect(group).toHaveAttribute('tabindex', '0')
    expect(group).toBe(histBox())
  })

  test('focus starts on the most common bin, arrows move it, Enter selects it', () => {
    render(<OutcomePanel r={fixture()} height={280} />)
    const box = histBox()
    act(() => box.focus())
    expect(screen.getByText('Final price')).toBeInTheDocument() // the tooltip of the active bin
    fireEvent.keyDown(box, { key: 'ArrowRight' }) // bin 1 to bin 2
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(useSimStore.getState().selectedRange).toEqual({ lo: 120, hi: 140, bin: 2, last: true })
  })

  test('ArrowLeft stops at the first bin and Space selects', () => {
    render(<OutcomePanel r={fixture()} height={280} />)
    const box = histBox()
    act(() => box.focus())
    for (let i = 0; i < 5; i++) fireEvent.keyDown(box, { key: 'ArrowLeft' })
    fireEvent.keyDown(box, { key: ' ' })
    expect(useSimStore.getState().selectedRange).toEqual({ lo: 80, hi: 100, bin: 0, last: false })
  })

  test('Escape clears the selection', () => {
    render(<OutcomePanel r={fixture()} height={280} />)
    fireEvent.click(histBox(), { clientX: MIDDLE_X, clientY: PLOT_Y })
    fireEvent.keyDown(histBox(), { key: 'Escape' })
    expect(useSimStore.getState().selectedRange).toBeNull()
  })

  test('Enter on the Clear selection button does not pick a bin', () => {
    render(<OutcomePanel r={fixture()} height={280} />)
    fireEvent.click(histBox(), { clientX: MIDDLE_X, clientY: PLOT_Y })
    const clear = screen.getByRole('button', { name: 'Clear selection' })
    fireEvent.keyDown(clear, { key: 'Enter' })
    expect(useSimStore.getState().selectedRange).toEqual({ lo: 100, hi: 120, bin: 1, last: false })
  })

  test('the selection is announced in a polite live region', () => {
    render(<OutcomePanel r={fixture()} height={280} />)
    fireEvent.click(histBox(), { clientX: MIDDLE_X, clientY: PLOT_Y })
    const status = screen.getAllByRole('status').find((el) => el.textContent?.includes('Selected final prices'))
    expect(status).toBeDefined()
    expect(status).toHaveAttribute('aria-live', 'polite')
  })
})

describe('compact histogram', () => {
  test('shows four ticks, no line labels, and the 5th, median and 95th end prices', async () => {
    render(<CompactOutcome r={fixture()} height={160} />)
    expect(screen.getByTestId('hist-compact')).toBeInTheDocument()
    await waitFor(() => expect(mocks.react).toHaveBeenCalled())
    const layout = mocks.react.mock.calls.at(-1)?.[2] as { xaxis: { nticks?: number }; annotations: unknown[] }
    expect(layout.xaxis.nticks).toBe(4)
    expect(layout.annotations).toEqual([])
    expect(screen.getByText('5th percentile')).toBeInTheDocument()
    expect(screen.getByText('Median')).toBeInTheDocument()
    expect(screen.getByText('95th percentile')).toBeInTheDocument()
  })
})

describe('sigma 0: one price, one bin', () => {
  const flat = (): SimResult => {
    const r = fixture()
    return {
      ...r,
      terminal_hist: { bin_edges: [100, 100], counts: [1000] },
      quantiles: Object.fromEntries(Object.entries(r.quantiles).map(([k, v]) => [k, v.map(() => 100)])),
    } as SimResult
  }

  test('renders with no NaN or Infinity text and selects the single bin from the keyboard', () => {
    render(<OutcomePanel r={flat()} height={280} />)
    expect(document.body.textContent ?? '').not.toMatch(/NaN|Infinity/)
    const box = histBox()
    act(() => box.focus())
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(useSimStore.getState().selectedRange).toEqual({ lo: 100, hi: 100, bin: 0, last: true })
  })

  test('a click on the visible bar, one price unit wide, selects it', () => {
    render(<OutcomePanel r={flat()} height={280} />)
    // The figure spans 99.98 to 101.02 (the bar is drawn from 100 to 101), so the middle of the plot, 100.5, is on the bar.
    fireEvent.click(histBox(), { clientX: MIDDLE_X, clientY: PLOT_Y })
    expect(useSimStore.getState().selectedRange).toEqual({ lo: 100, hi: 100, bin: 0, last: true })
  })
})
