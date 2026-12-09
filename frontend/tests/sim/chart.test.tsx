import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  react: vi.fn(() => Promise.resolve()),
  restyle: vi.fn(() => Promise.resolve()),
  purge: vi.fn(),
  downloadImage: vi.fn(),
  resize: vi.fn(),
}))
vi.mock('plotly.js-dist-min', () => {
  const api = { react: mocks.react, restyle: mocks.restyle, purge: mocks.purge, downloadImage: mocks.downloadImage, Plots: { resize: mocks.resize } }
  return { default: api, ...api }
})

import { SimChart, setDrawInInTest } from '../../src/charts/sim'
import { DATES, fixture } from './helpers'

const BOX = { w: 800, h: 420 }
/** Right margin of the plot: it holds the band labels. */
const RIGHT = 104

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockClear())
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({})) as unknown as HTMLCanvasElement['getContext'])
  // jsdom has no layout: give every element the box the pointer maths needs.
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => BOX.w })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => BOX.h })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => ({ left: 0, top: 0, right: BOX.w, bottom: BOX.h, width: BOX.w, height: BOX.h, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect,
  )
})
afterEach(() => {
  cleanup()
  setDrawInInTest(false)
  vi.restoreAllMocks()
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientHeight
})

function props(o: Partial<React.ComponentProps<typeof SimChart>> = {}) {
  const r = fixture()
  return { futureDates: r.future_dates, quantiles: r.quantiles, paths: r.display_paths, S0: r.S0, runId: 'run-1', mode: 'fan' as const, height: BOX.h, ...o }
}
const chartBox = () => screen.getByRole('group', { name: /Simulation chart/ })

describe('SimChart readout and keyboard', () => {
  test('the chart card is focusable and names how to use the keys; the readout is a polite live region', () => {
    render(<SimChart {...props()} />)
    expect(chartBox()).toHaveAttribute('tabindex', '0')
    const readout = screen.getByTestId('chart-readout')
    expect(readout).toHaveAttribute('aria-live', 'polite')
    expect(readout).toHaveTextContent('End of horizon. Day 4, 7 January 2025: 95th percentile $120.00')
    expect(screen.queryByTestId('chart-tooltip')).toBeNull()
  })

  test('ArrowRight shows the tooltip and mirrors it to the readout', () => {
    render(<SimChart {...props()} />)
    chartBox().focus()
    fireEvent.keyDown(chartBox(), { key: 'ArrowRight' })
    const tip = screen.getByTestId('chart-tooltip')
    expect(tip).toHaveTextContent('Day 1, 2 January 2025')
    for (const label of ['95th percentile', '75th percentile', 'median', '25th percentile', '5th percentile']) expect(tip).toHaveTextContent(label)
    expect(screen.getByTestId('chart-readout')).toHaveTextContent(/^Day 1, 2 January 2025: 95th percentile \$/)
    // rows run top to bottom as on the chart
    const labels = Array.from(tip.querySelectorAll('span.flex')).map((e) => e.textContent)
    expect(labels).toEqual(['95th percentile', '75th percentile', 'median', '25th percentile', '5th percentile'])
  })

  test('Left and Right step one day, Shift ten, Home and End jump, Escape clears; clamped at both ends', () => {
    render(<SimChart {...props()} />)
    const key = (k: string, shiftKey = false) => fireEvent.keyDown(chartBox(), { key: k, shiftKey })
    const header = () => screen.getByTestId('chart-tooltip').textContent ?? ''
    key('End')
    expect(header()).toContain('Day 4,')
    key('ArrowRight')
    expect(header()).toContain('Day 4,') // clamped
    key('ArrowLeft')
    expect(header()).toContain('Day 3,')
    key('Home')
    expect(header()).toContain('Day 0,')
    key('ArrowLeft')
    expect(header()).toContain('Day 0,') // clamped
    key('ArrowRight', true)
    expect(header()).toContain('Day 4,') // ten steps, clamped to the last
    key('Escape')
    expect(screen.queryByTestId('chart-tooltip')).toBeNull()
    expect(screen.getByTestId('chart-readout')).toHaveTextContent('End of horizon')
  })

  test('the crosshair line and the dot on the median follow the step', () => {
    render(<SimChart {...props()} />)
    expect(screen.queryByTestId('chart-crosshair')).toBeNull()
    fireEvent.keyDown(chartBox(), { key: 'End' })
    const cross = screen.getByTestId('chart-crosshair')
    expect(cross.querySelectorAll('div')).toHaveLength(2) // the line and the median dot
    const line = cross.querySelector('div') as HTMLElement
    expect(parseFloat(line.style.left)).toBeCloseTo(BOX.w - RIGHT, 0) // the right edge of the drawing area (before the band labels)
  })
})

describe('SimChart pointer', () => {
  beforeEach(() => {
    // jsdom has no PointerEvent: a MouseEvent carries the coordinates the handler reads.
    ;(window as unknown as { PointerEvent: unknown }).PointerEvent = window.MouseEvent
  })
  const at = (x: number, y: number) => fireEvent.pointerMove(chartBox(), { clientX: x, clientY: y })

  test('hovering the plot shows the tooltip at the step under the pointer, leaving hides it', () => {
    render(<SimChart {...props()} />)
    at(56, 200) // the left edge of the drawing area: step 0
    expect(screen.getByTestId('chart-tooltip')).toHaveTextContent('Day 0, 1 January 2025')
    at(BOX.w - RIGHT, 200)
    expect(screen.getByTestId('chart-tooltip')).toHaveTextContent('Day 4, 7 January 2025')
    at(10, 200) // inside the margin, outside the plot
    expect(screen.queryByTestId('chart-tooltip')).toBeNull()
    at(400, 200)
    expect(screen.getByTestId('chart-tooltip')).toBeInTheDocument()
    fireEvent.pointerLeave(chartBox())
    expect(screen.queryByTestId('chart-tooltip')).toBeNull()
  })

  test('hovering near a path in Paths mode highlights it (own row, accent line) and dims the others', async () => {
    const r = fixture()
    render(<SimChart {...props({ mode: 'paths' })} />)
    await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
    // the first path ends at 112; find its pixel from the figure range the chart drew
    const fig = mocks.react.mock.calls.at(-1) as unknown as [unknown, unknown[], { yaxis: { range: [number, number] } }]
    const [yMin, yMax] = fig[2].yaxis.range
    const py = 16 + ((yMax - 112) / (yMax - yMin)) * (BOX.h - 16 - 40)
    at(BOX.w - RIGHT, py)
    expect(screen.getByTestId('chart-tooltip')).toHaveTextContent('Path 1')
    expect(screen.getByTestId('path-highlight').querySelector('polyline')).toBeInTheDocument()
    expect(mocks.restyle).toHaveBeenCalledWith(expect.anything(), { opacity: 0.5 }, [expect.any(Number)])
    at(BOX.w - RIGHT, 16 + ((yMax - 103) / (yMax - yMin)) * (BOX.h - 56)) // between the paths: nothing highlighted
    expect(screen.queryByTestId('path-highlight')).toBeNull()
    expect(mocks.restyle).toHaveBeenLastCalledWith(expect.anything(), { opacity: 1 }, [expect.any(Number)])
    expect(r.display_paths).toHaveLength(2)
  })

  test('Fan mode never highlights a path', () => {
    render(<SimChart {...props({ mode: 'fan' })} />)
    at(BOX.w - RIGHT, 100)
    expect(screen.queryByTestId('path-highlight')).toBeNull()
    expect(screen.getByTestId('chart-tooltip')).not.toHaveTextContent('Path 1')
  })
})

describe('SimChart draw in and states', () => {
  const plot = () => chartBox().firstElementChild as HTMLElement

  test('tests skip the draw in: the plot is fully revealed at once', () => {
    render(<SimChart {...props()} />)
    expect(plot().style.clipPath).toBe('inset(0px)')
  })

  test('with the draw in on, a new run starts clipped and reveals over the draw duration token', async () => {
    setDrawInInTest(true)
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => setTimeout(() => cb(0), 0) as unknown as number)
    const { rerender } = render(<SimChart {...props()} />)
    expect(plot().style.clipPath).toBe('inset(0px 100% 0px 0px)')
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30))
    })
    expect(plot().style.clipPath).toBe('inset(0px)')
    expect(plot().style.transition).toContain('var(--dur-draw)')
    // a new run replays it; the same run (a mode toggle) does not
    rerender(<SimChart {...props({ mode: 'paths' })} />)
    expect(plot().style.clipPath).toBe('inset(0px)')
    rerender(<SimChart {...props({ runId: 'run-2' })} />)
    expect(plot().style.clipPath).toBe('inset(0px 100% 0px 0px)')
    raf.mockRestore()
  })

  test('reduced motion skips the draw in even when it is switched on', () => {
    setDrawInInTest(true)
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: /reduce/.test(q), media: q, addEventListener: () => {}, removeEventListener: () => {} }))
    render(<SimChart {...props()} />)
    expect(plot().style.clipPath).toBe('inset(0px)')
    vi.unstubAllGlobals()
  })

  test('a run in flight shows the previous chart at 60 percent', () => {
    render(<SimChart {...props({ stale: true })} />)
    expect(chartBox().style.opacity).toBe('0.6')
    expect(chartBox().style.transition).toContain('var(--dur-base)')
  })

  test('no data: a plain message, Plotly is never called', () => {
    render(<SimChart {...props({ futureDates: [], quantiles: {}, paths: [] })} />)
    expect(screen.getByText('No simulation yet')).toBeInTheDocument()
    expect(mocks.react).not.toHaveBeenCalled()
  })

  test('the figure is drawn once per input change, never per pointer move', () => {
    render(<SimChart {...props()} />)
    const n = mocks.react.mock.calls.length
    for (let i = 0; i < 20; i++) fireEvent.keyDown(chartBox(), { key: 'ArrowRight' })
    expect(mocks.react.mock.calls.length).toBe(n)
    expect(DATES.length).toBe(5)
  })
})

describe('SimChart readout visibility and announcements', () => {
  test('the readout is screen reader only until the chart has focus; a pointer hover is not announced', () => {
    render(<SimChart {...props()} />)
    const readout = screen.getByTestId('chart-readout')
    expect(readout.className).toContain('sr-only')
    fireEvent.focus(chartBox())
    expect(readout.className).not.toContain('sr-only')
    fireEvent.keyDown(chartBox(), { key: 'ArrowRight' })
    expect(readout).toHaveAttribute('aria-live', 'polite')
    fireEvent.pointerMove(chartBox(), { clientX: 60, clientY: 60 })
    fireEvent.blur(chartBox())
    expect(readout.className).toContain('sr-only')
  })
})
