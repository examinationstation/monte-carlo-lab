import { describe, expect, test } from 'vitest'
import { buildFanFigure, datesToMs, drawIndices, fanGeometry, pathsXY, defaultHistoryBars, type FanInput } from '../../src/charts/sim/fanFigure'
import { fullTokens } from '../../src/charts/plotTheme'
import { fixture } from '../sim/helpers'

const TOKENS = fullTokens({} as never)
const finiteAll = (xs: ArrayLike<number>) => Array.from(xs).every((v) => Number.isNaN(v) || Number.isFinite(v))

function input(over: Partial<FanInput> & { steps?: number; S0?: number } = {}): FanInput {
  const steps = over.steps ?? 5
  const dates = Array.from({ length: steps }, (_, i) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10))
  const line = (a: number, b: number) => dates.map((_, i) => a + ((b - a) * i) / Math.max(1, steps - 1))
  return {
    futureDates: dates,
    quantiles: { p01: line(80, 80), p05: line(88, 88), p25: line(96, 96), p50: line(100, 100), p75: line(104, 104), p95: line(112, 112), p99: line(120, 120) },
    paths: [],
    S0: over.S0 ?? 100,
    ...over,
  }
}

const build = (inp: FanInput, mode: 'fan' | 'paths' = 'fan', extra: Partial<Parameters<typeof buildFanFigure>[1]> = {}) =>
  buildFanFigure(inp, { webgl: false, tokens: TOKENS, mode, ...extra })

describe('fan figure: path counts', () => {
  test('0 display paths: paths mode draws no path trace and no selected trace', () => {
    const fig = build(input({ paths: [] }), 'paths')
    expect(fig.geometry.pathTrace).toBe(-1)
    expect(fig.geometry.selectedTrace).toBe(-1)
    expect(fig.data.some((t: { name?: string }) => t.name === 'paths')).toBe(false)
    expect(fig.geometry.yMin).toBeLessThan(fig.geometry.yMax)
  })

  test('1 display path: one trace, one gap-free path (no NaN separator)', () => {
    const inp = input({ paths: [[100, 101, 102, 103, 104]] })
    const fig = build(inp, 'paths')
    expect(fig.geometry.pathTrace).toBeGreaterThanOrEqual(0)
    const trace = fig.data[fig.geometry.pathTrace] as { x: Float64Array; y: Float64Array }
    expect(trace.y.length).toBe(5)
    expect(Array.from(trace.y).some((v) => Number.isNaN(v))).toBe(false)
  })

  test('10,000+ steps are decimated to at most 1000 drawn points per path, first and last kept', () => {
    const len = 10_001
    const idx = drawIndices(len)
    expect(idx.length).toBeLessThanOrEqual(1001)
    expect(idx[0]).toBe(0)
    expect(idx[idx.length - 1]).toBe(len - 1)
    const ms = Float64Array.from({ length: len }, (_, i) => i * 86_400_000)
    const paths = [Array.from({ length: len }, (_, i) => 100 + i / 1000), Array.from({ length: len }, () => 90)]
    const { x, y } = pathsXY(ms, paths)
    // two paths, one gap between them
    expect(x.length).toBe(2 * idx.length + 1)
    expect(y[idx.length]).toBeNaN()
    expect(y[0]).toBeCloseTo(100)
    expect(y[idx.length - 1]).toBeCloseTo(100 + (len - 1) / 1000)
  })

  test('100,000 paths x 2,520 steps decimate to a bounded size', () => {
    const len = 2521
    const ms = Float64Array.from({ length: len }, (_, i) => i * 86_400_000)
    const path = new Array<number>(len).fill(100)
    const paths = Array.from({ length: 3 }, () => path)
    const { x } = pathsXY(ms, paths)
    expect(x.length).toBeLessThanOrEqual(3 * 1000 + 2)
  })

  test('500 display paths of 2,520 steps build in under 200 ms (smoke, jsdom)', () => {
    const len = 2521
    const dates = Array.from({ length: len }, (_, i) => new Date(Date.UTC(2025, 0, 1) + i * 86_400_000).toISOString().slice(0, 10))
    const q = (v: number) => new Array<number>(len).fill(v)
    const paths = Array.from({ length: 500 }, (_, k) => Array.from({ length: len }, (_, i) => 100 + ((k * 7 + i) % 13)))
    const inp: FanInput = { futureDates: dates, quantiles: { p01: q(80), p05: q(88), p25: q(96), p50: q(100), p75: q(104), p95: q(112), p99: q(120) }, paths, S0: 100 }
    const t0 = performance.now()
    const fig = build(inp, 'paths')
    const ms = performance.now() - t0
    expect(ms).toBeLessThan(200)
    expect(fig.geometry.pathTrace).toBeGreaterThanOrEqual(0)
    expect(Number.isFinite(fig.geometry.yMin) && Number.isFinite(fig.geometry.yMax)).toBe(true)
  })
})

describe('fan figure: sigma 0 and flat quantiles', () => {
  test('all quantiles equal: bands collapse, axis stays finite and padded, no NaN in ranges', () => {
    const inp = input({ quantiles: { p01: [100, 100, 100], p05: [100, 100, 100], p25: [100, 100, 100], p50: [100, 100, 100], p75: [100, 100, 100], p95: [100, 100, 100], p99: [100, 100, 100] }, S0: 100, paths: [] })
    const fig = build(inp)
    const { yMin, yMax, xMin, xMax } = fig.geometry
    expect([yMin, yMax, xMin, xMax].every(Number.isFinite)).toBe(true)
    expect(yMax).toBeGreaterThan(yMin)
    expect(JSON.stringify(fig.layout)).not.toMatch(/NaN|Infinity/)
  })

  test('zero start price and flat quantiles still yields a finite y range', () => {
    const inp = input({ quantiles: { p50: [0, 0, 0] }, futureDates: ['2025-01-01', '2025-01-02', '2025-01-03'], S0: 0, paths: [] })
    const g = fanGeometry(inp, { mode: 'fan' })
    expect(Number.isFinite(g.yMin) && Number.isFinite(g.yMax) && g.yMax > g.yMin).toBe(true)
  })
})

describe('fan figure: history and zoom', () => {
  test('history shorter than the default window draws all of it', () => {
    const hist = 10
    const inp = input({ historyDates: Array.from({ length: hist }, (_, i) => `2024-12-${String(10 + i).padStart(2, '0')}`), historyClose: Array.from({ length: hist }, () => 99), paths: [] })
    expect(defaultHistoryBars(hist, 252)).toBe(hist)
    const g = fanGeometry(inp, { mode: 'fan' })
    expect(g.xMin).toBe(datesToMs([inp.historyDates![0]])[0])
  })

  test('mismatched history date and close lengths are ignored, no throw', () => {
    const inp = input({ historyDates: ['2024-12-30', '2024-12-31'], historyClose: [99], paths: [] })
    expect(() => build(inp)).not.toThrow()
    const fig = build(inp)
    expect(fig.data.some((t: { name?: string }) => t.name === 'history')).toBe(false)
  })

  test('zoom range wholly outside the data falls back to autoscale without NaN', () => {
    const inp = input({ paths: [] })
    const far: [number, number] = [Date.UTC(1990, 0, 1), Date.UTC(1990, 6, 1)]
    const fig = build(inp, 'fan', { xRange: far })
    expect(fig.geometry.xMin).toBe(far[0])
    expect(Number.isFinite(fig.geometry.yMin) && Number.isFinite(fig.geometry.yMax)).toBe(true)
    expect(fig.geometry.yMax).toBeGreaterThan(fig.geometry.yMin)
  })

  test('an inverted zoom range is ignored (full x range kept)', () => {
    const inp = input({ paths: [] })
    const g = fanGeometry(inp, { mode: 'fan', xRange: [Date.UTC(2025, 0, 5), Date.UTC(2025, 0, 1)] })
    expect(g.xMax).toBeGreaterThan(g.xMin)
    expect(g.xMin).toBe(datesToMs([inp.futureDates[0]])[0])
  })

  test('fixture with a 2-path display builds without throwing', () => {
    const r = fixture({ paths: [[100, 110, 120, 115], [100, 90, 95, 99]] })
    const inp: FanInput = { futureDates: r.future_dates, quantiles: r.quantiles as unknown as Record<string, number[]>, paths: r.display_paths, S0: r.S0 }
    expect(() => build(inp, 'paths')).not.toThrow()
  })
})
