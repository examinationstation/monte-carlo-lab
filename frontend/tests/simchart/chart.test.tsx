import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  react: vi.fn(() => Promise.resolve()),
  restyle: vi.fn(() => Promise.resolve()),
  purge: vi.fn(),
  resize: vi.fn(),
}))
vi.mock('plotly.js-dist-min', () => {
  const api = { react: mocks.react, restyle: mocks.restyle, purge: mocks.purge, Plots: { resize: mocks.resize } }
  return { default: api, ...api }
})

import { setMotionInTest } from '../../src/components/motion'
import { SimChart } from '../../src/charts/sim'
import { MORPH_MIN_GAP_MS } from '../../src/charts/sim/SimChart'
import { fixture } from '../sim/helpers'

const BOX = { w: 800, h: 420 }
const LEFT = 56
const RIGHT = 104

const day = 86_400_000
const N = 40
const dates = Array.from({ length: N }, (_, i) => new Date(Date.UTC(2025, 0, 1) + i * day).toISOString().slice(0, 10))
const col = (a: number, b: number) => dates.map((_, i) => a + ((b - a) * i) / (N - 1))
const quantiles = (k = 1) => ({
  p01: col(100, 80 * k), p05: col(100, 88 * k), p25: col(100, 96 * k), p50: col(100, 104 * k),
  p75: col(100, 110 * k), p95: col(100, 120 * k), p99: col(100, 130 * k),
})

type P = React.ComponentProps<typeof SimChart>
const props = (o: Partial<P> = {}): P => ({
  futureDates: dates, quantiles: quantiles(), paths: [col(100, 112), col(100, 94)], S0: 100, runId: 'run-1', mode: 'fan', height: BOX.h, ...o,
})
const chartBox = () => screen.getByRole('group', { name: /Simulation chart/ })
/** The x pixel of step i of an unzoomed chart with no history. */
const xOfStep = (i: number) => LEFT + (i / (N - 1)) * (BOX.w - LEFT - RIGHT)
const flush = (ms = 15) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockClear())
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({})) as unknown as HTMLCanvasElement['getContext'])
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => BOX.w })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => BOX.h })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => ({ left: 0, top: 0, right: BOX.w, bottom: BOX.h, width: BOX.w, height: BOX.h, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect,
  )
  ;(window as unknown as { PointerEvent: unknown }).PointerEvent = window.MouseEvent
})
afterEach(() => {
  cleanup()
  setMotionInTest(false)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientHeight
})

const drag = (x0: number, x1: number) => {
  fireEvent.pointerDown(chartBox(), { clientX: x0, clientY: 200, button: 0 })
  fireEvent.pointerMove(chartBox(), { clientX: (x0 + x1) / 2, clientY: 200 })
  fireEvent.pointerMove(chartBox(), { clientX: x1, clientY: 200 })
  fireEvent.pointerUp(chartBox(), { clientX: x1, clientY: 200 })
}

describe('zoom', () => {
  test('dragging a range zooms, shows Reset zoom, announces it and reports it', () => {
    const onZoomChange = vi.fn()
    render(<SimChart {...props({ onZoomChange })} />)
    expect(screen.queryByTestId('reset-zoom')).toBeNull()
    drag(xOfStep(10), xOfStep(20))
    expect(screen.getByTestId('reset-zoom')).toBeInTheDocument()
    expect(onZoomChange).toHaveBeenLastCalledWith(true)
    expect(screen.getByTestId('zoom-announce')).toHaveTextContent(/^Zoomed to 11 January 2025 to 21 January 2025$/)
    const fig = mocks.react.mock.calls.at(-1) as unknown as [unknown, unknown[], { xaxis: { range: [number, number] } }]
    expect(fig[2].xaxis.range[0]).toBeGreaterThan(Date.UTC(2025, 0, 1))
  })

  test('a drag over fewer than 3 steps is ignored', () => {
    render(<SimChart {...props()} />)
    drag(xOfStep(10), xOfStep(10) + 18)
    expect(screen.queryByTestId('reset-zoom')).toBeNull()
  })

  test('hover still works while zoomed and does not redraw', () => {
    render(<SimChart {...props()} />)
    drag(xOfStep(10), xOfStep(20))
    const n = mocks.react.mock.calls.length
    fireEvent.pointerMove(chartBox(), { clientX: LEFT + 10, clientY: 200 })
    expect(screen.getByTestId('chart-tooltip')).toHaveTextContent('Day 10,')
    expect(mocks.react.mock.calls.length).toBe(n)
  })

  test('double click, the Reset zoom button and the 0 key each reset', () => {
    const onZoomChange = vi.fn()
    render(<SimChart {...props({ onZoomChange })} />)
    drag(xOfStep(10), xOfStep(20))
    fireEvent.doubleClick(chartBox())
    expect(screen.queryByTestId('reset-zoom')).toBeNull()
    expect(onZoomChange).toHaveBeenLastCalledWith(false)
    expect(screen.getByTestId('zoom-announce')).toHaveTextContent('Zoom reset')
    drag(xOfStep(10), xOfStep(20))
    fireEvent.click(screen.getByTestId('reset-zoom'))
    expect(screen.queryByTestId('reset-zoom')).toBeNull()
    drag(xOfStep(10), xOfStep(20))
    fireEvent.keyDown(chartBox(), { key: '0' })
    expect(screen.queryByTestId('reset-zoom')).toBeNull()
  })

  test('plus zooms in around the crosshair step, minus zooms out again', () => {
    render(<SimChart {...props()} />)
    fireEvent.keyDown(chartBox(), { key: 'End' })
    fireEvent.keyDown(chartBox(), { key: '+' })
    expect(screen.getByTestId('reset-zoom')).toBeInTheDocument()
    expect(screen.getByTestId('zoom-announce')).toHaveTextContent(/^Zoomed to .* to 9 February 2025$/)
    fireEvent.keyDown(chartBox(), { key: '−' })
    expect(screen.queryByTestId('reset-zoom')).toBeNull()
  })

  test('zoom is a figure redraw, never a hover redraw', () => {
    render(<SimChart {...props()} />)
    const n = mocks.react.mock.calls.length
    fireEvent.keyDown(chartBox(), { key: '+' })
    expect(mocks.react.mock.calls.length).toBe(n + 1)
  })
})

describe('hover never redraws', () => {
  test('pointer moves and key steps call neither react nor purge', () => {
    render(<SimChart {...props({ mode: 'paths' })} />)
    const n = mocks.react.mock.calls.length
    for (let i = 0; i < 15; i++) fireEvent.pointerMove(chartBox(), { clientX: LEFT + i * 20, clientY: 150 + i })
    for (let i = 0; i < 5; i++) fireEvent.keyDown(chartBox(), { key: 'ArrowRight' })
    expect(mocks.react.mock.calls.length).toBe(n)
    expect(mocks.purge).not.toHaveBeenCalled()
  })
})

describe('path percentile in the tooltip', () => {
  const hoverEnd = (path: number[], p: Partial<P> = {}) => {
    render(<SimChart {...props({ mode: 'paths', paths: [path], ...p })} />)
    const fig = mocks.react.mock.calls.at(-1) as unknown as [unknown, unknown[], { yaxis: { range: [number, number] } }]
    const [yMin, yMax] = fig[2].yaxis.range
    const end = path[path.length - 1]
    fireEvent.pointerMove(chartBox(), { clientX: BOX.w - RIGHT, clientY: 16 + ((yMax - end) / (yMax - yMin)) * (BOX.h - 56) })
  }
  test('a path above p99 reads "Above the 99th percentile at this date"', async () => {
    hoverEnd(col(100, 140))
    await flush()
    expect(screen.getByTestId('chart-tooltip')).toHaveTextContent('Above the 99th percentile at this date')
  })
  test('a path below p01 reads "Below the 1st percentile at this date"', async () => {
    hoverEnd(col(100, 70))
    await flush()
    expect(screen.getByTestId('chart-tooltip')).toHaveTextContent('Below the 1st percentile at this date')
  })
  test('a path at the median reads "About the 50th percentile at this date"', async () => {
    hoverEnd(col(100, 104))
    await flush()
    expect(screen.getByTestId('chart-tooltip')).toHaveTextContent('About the 50th percentile at this date')
  })
})

describe('selection and compare reach the figure', () => {
  const traces = () => (mocks.react.mock.calls.at(-1) as unknown as [unknown, unknown[]])[1].length
  test('a selected range adds the highlight trace', () => {
    const { unmount } = render(<SimChart {...props()} />)
    const base = traces()
    unmount()
    render(<SimChart {...props({ selectedRange: { lo: 105, hi: 115, bin: 1, last: false } })} />)
    expect(traces()).toBeGreaterThan(base)
  })
  test('a compare overlay adds its traces', () => {
    const { unmount } = render(<SimChart {...props()} />)
    const base = traces()
    unmount()
    const compare = { label: 'Saved run', futureDates: dates, p05: col(100, 90), p50: col(100, 101), p95: col(100, 115), scaled: false }
    render(<SimChart {...props({ compare })} />)
    expect(traces()).toBeGreaterThan(base)
  })
})

describe('hint line', () => {
  test('the chart itself renders no hint (the card shows it)', () => {
    render(<SimChart {...props()} />)
    expect(screen.queryByTestId('chart-hint')).toBeNull()
  })
})

describe('morph between runs', () => {
  const rafClock = () => {
    let t = 0
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb((t += 120)), 0) as unknown as number)
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
  }
  const yRestyles = () => mocks.restyle.mock.calls.filter((c) => (c as unknown[])[1] && 'y' in ((c as unknown[])[1] as object))

  test('a run that lands within MORPH_MIN_GAP_MS of the previous one (a live drag) swaps in without a morph', async () => {
    setMotionInTest(true)
    rafClock()
    const { rerender } = render(<SimChart {...props()} />)
    await flush()
    const reacts = mocks.react.mock.calls.length
    rerender(<SimChart {...props({ runId: 'run-2', quantiles: quantiles(1.1) })} />)
    await flush()
    await flush(400)
    await flush()
    expect(yRestyles()).toHaveLength(0)
    expect(mocks.react.mock.calls.length).toBe(reacts + 1)
  })

  test('a rerun with the same steps restyles the band traces (y only) and redraws once at the end', async () => {
    setMotionInTest(true)
    rafClock()
    const { rerender } = render(<SimChart {...props()} />)
    await flush()
    expect(yRestyles()).toHaveLength(0)
    const reacts = mocks.react.mock.calls.length
    // the next run lands well after the first (a run in quick succession swaps without a morph; see the next test)
    const now = performance.now()
    const clock = vi.spyOn(performance, 'now').mockReturnValue(now + MORPH_MIN_GAP_MS + 1)
    rerender(<SimChart {...props({ runId: 'run-2', quantiles: quantiles(1.1) })} />)
    clock.mockRestore()
    await flush() // the old bands draw, the tween arms at the end of this act
    await flush(400) // the frames run
    await flush() // the final redraw
    const calls = yRestyles()
    // one redraw with the old bands (the morph start) and one with the real data (its end)
    expect(mocks.react.mock.calls.length).toBe(reacts + 2)
    expect(calls.length).toBeGreaterThan(1)
    const [, change, idx] = calls[0] as unknown as [unknown, { y: number[][] }, number[]]
    expect(change.y).toHaveLength(idx.length)
    expect(idx.length).toBe(8) // seven band traces and the median
    // the last frame is the new run exactly
    const last = calls.at(-1) as unknown as [unknown, { y: number[][] }]
    expect(last[1].y.at(-1)).toEqual(quantiles(1.1).p50)
  })

  test('no morph under reduced motion, with motion off, or for another step count', async () => {
    rafClock()
    // motion off (the test default)
    let r = render(<SimChart {...props()} />)
    r.rerender(<SimChart {...props({ runId: 'run-2', quantiles: quantiles(1.1) })} />)
    await flush()
    expect(yRestyles()).toHaveLength(0)
    r.unmount()
    // reduced motion
    setMotionInTest(true)
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: /reduce/.test(q), media: q, addEventListener: () => {}, removeEventListener: () => {} }))
    r = render(<SimChart {...props()} />)
    r.rerender(<SimChart {...props({ runId: 'run-2', quantiles: quantiles(1.1) })} />)
    await flush()
    expect(yRestyles()).toHaveLength(0)
    r.unmount()
    vi.unstubAllGlobals()
    // another step count
    const shorter = dates.slice(0, 20)
    const cut = (q: Record<string, number[]>) => Object.fromEntries(Object.entries(q).map(([k, v]) => [k, v.slice(0, 20)]))
    r = render(<SimChart {...props()} />)
    await flush()
    r.rerender(<SimChart {...props({ runId: 'run-2', futureDates: shorter, quantiles: cut(quantiles(1.1)), paths: [] })} />)
    await flush()
    await flush()
    expect(yRestyles()).toHaveLength(0)
  })
})

describe('Fan to Paths cross fade', () => {
  test('the paths trace fades in with opacity restyles only; no y restyle, no extra redraw', async () => {
    setMotionInTest(true)
    let t = 0
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb((t += 120)), 0) as unknown as number)
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
    const { rerender } = render(<SimChart {...props()} />)
    await flush()
    mocks.restyle.mockClear()
    rerender(<SimChart {...props({ mode: 'paths' })} />)
    await flush()
    await flush(300)
    const calls = mocks.restyle.mock.calls as unknown as [unknown, Record<string, unknown>, number[]][]
    const fades = calls.filter((c) => 'opacity' in c[1] && typeof c[1].opacity === 'number' && c[1].opacity < 1)
    expect(fades.length).toBeGreaterThan(0)
    expect(calls.some((c) => 'y' in c[1])).toBe(false)
    expect(calls.at(-1)?.[1]).toEqual({ opacity: 1 })
  })
})

describe('edge cases', () => {
  test('no display paths and a single path render in Fan and Paths without errors', () => {
    for (const mode of ['fan', 'paths'] as const) {
      for (const paths of [[], [col(100, 105)]]) {
        const { unmount } = render(<SimChart {...props({ mode, paths })} />)
        expect(screen.getByTestId('sim-chart')).toBeInTheDocument()
        fireEvent.keyDown(chartBox(), { key: 'End' })
        expect(screen.getByTestId('chart-tooltip')).toBeInTheDocument()
        unmount()
      }
    }
  })
  test('the helper fixture still renders (5 steps)', () => {
    const r = fixture()
    render(<SimChart futureDates={r.future_dates} quantiles={r.quantiles} paths={r.display_paths} S0={r.S0} runId="x" mode="fan" height={BOX.h} />)
    expect(screen.queryByTestId('chart-hint')).toBeNull()
  })
})
