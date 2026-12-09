import { describe, expect, test } from 'vitest'
import { buildFanFigure, datesToMs, drawIndices, fanGeometry, nearestStep, pathsXY, GL_PATH_THRESHOLD, PATHS_BAND_SCALE } from '../../src/charts/sim'
import { buildHistFigure, binAt } from '../../src/charts/sim/histFigure'
import { asHist, percentilePrice, probAtOrBelowStart, probBelow } from '../../src/charts/sim'
import { readThemeTokens, withAlpha } from '../../src/charts/plotTheme'
import { DATES, fixture } from './helpers'

const tokens = readThemeTokens()
const input = (o: Parameters<typeof fixture>[0] = {}) => {
  const r = fixture(o)
  return { futureDates: r.future_dates, quantiles: r.quantiles, paths: r.display_paths, S0: r.S0, target: r.request.target ?? null, stop: r.request.stop ?? null }
}
const numbers = (v: unknown): number[] => Array.from(v as ArrayLike<number>)
const noNaN = (xs: unknown[]) => xs.every((x) => !(typeof x === 'number' && Number.isNaN(x)))

describe('Fan and Paths trace sets', () => {
  test('Fan: three band pairs, the median and the start line; no path trace', () => {
    const fig = buildFanFigure(input(), { webgl: true, tokens, mode: 'fan' })
    const names = fig.data.map((t) => t.name)
    expect(names).toEqual(['p99', 'p01', 'p95', 'p05', 'p75', 'p25', 'p50', 'Start'])
    expect(fig.data.filter((t) => t.fill === 'tonexty')).toHaveLength(3)
    expect(fig.data.some((t) => t.type === 'scattergl')).toBe(false)
    expect(fig.geometry.pathTrace).toBe(-1)
    expect(fig.layout.hovermode).toBe(false) // the tooltip is HTML, Plotly's hover is off
    expect(fig.data.every((t) => t.hoverinfo === 'none')).toBe(true)
  })

  test('Paths: adds ONE path trace (scattergl above 50 paths), bands fade to 40 percent, the median stays', () => {
    const many = Array.from({ length: GL_PATH_THRESHOLD + 1 }, (_, i) => DATES.map((_, t) => 100 + i + t))
    const fan = buildFanFigure(input(), { webgl: true, tokens, mode: 'fan' })
    const paths = buildFanFigure(input({ paths: many }), { webgl: true, tokens, mode: 'paths' })
    const glTraces = paths.data.filter((t) => t.type === 'scattergl')
    expect(glTraces).toHaveLength(1)
    expect(paths.data[paths.geometry.pathTrace]).toBe(glTraces[0])
    expect(paths.data.map((t) => t.name)).toContain('p50')
    const outer = (f: typeof fan) => f.data.find((t) => t.name === 'p05').fillcolor
    expect(outer(paths)).toBe(withAlpha(tokens.accent, tokens.bandAlpha.outer * PATHS_BAND_SCALE))
    expect(outer(fan)).toBe(withAlpha(tokens.accent, tokens.bandAlpha.outer))
    // 51 paths x 5 steps, one gap between paths
    expect(glTraces[0].x).toHaveLength(51 * 5 + 50)
    expect(numbers(glTraces[0].x).filter(Number.isNaN)).toHaveLength(50)
  })

  test('50 paths or fewer, or no WebGL, draw as plain scatter', () => {
    expect(buildFanFigure(input(), { webgl: true, tokens, mode: 'paths' }).data.find((t) => t.name === 'paths').type).toBe('scatter')
    const many = Array.from({ length: 60 }, () => DATES.map(() => 100))
    expect(buildFanFigure(input({ paths: many }), { webgl: false, tokens, mode: 'paths' }).data.find((t) => t.name === 'paths').type).toBe('scatter')
  })

  test('target and stop add dashed level lines with labels', () => {
    const fig = buildFanFigure({ ...input(), target: 130, stop: 85 }, { webgl: true, tokens, mode: 'fan' })
    expect(fig.data.map((t) => t.name)).toEqual(expect.arrayContaining(['Target', 'Stop']))
    const texts = fig.layout.annotations.map((a: { text: string }) => a.text)
    expect(texts.slice(0, 3)).toEqual(['Start $100.00', 'Target $130.00', 'Stop $85.00'])
    expect(texts.slice(3)).toEqual(['95th $120', '75th $110', 'Median $104', '25th $96', '5th $88']) // band labels at the right margin
  })

  test('the y range covers the start, target and stop even outside the fan', () => {
    const g = fanGeometry({ ...input(), target: 500, stop: 10 }, { mode: 'fan' })
    expect(g.yMin).toBeLessThan(10)
    expect(g.yMax).toBeGreaterThan(500)
  })
})

describe('edge cases never produce NaN or a crash', () => {
  test('0 display paths: Paths mode has no path trace and a sane geometry', () => {
    const fig = buildFanFigure(input({ paths: [] }), { webgl: true, tokens, mode: 'paths' })
    expect(fig.data.some((t) => t.name === 'paths')).toBe(false)
    expect(fig.geometry.pathTrace).toBe(-1)
    expect(Number.isFinite(fig.geometry.yMin) && Number.isFinite(fig.geometry.yMax)).toBe(true)
  })

  test('1 path: one trace, no separators', () => {
    const fig = buildFanFigure(input({ paths: [[100, 101, 102, 103, 104]] }), { webgl: true, tokens, mode: 'paths' })
    const t = fig.data.find((d) => d.name === 'paths')
    expect(t.x).toHaveLength(5)
    expect(numbers(t.y)).toEqual([100, 101, 102, 103, 104])
  })

  test('sigma 0: every quantile equal, a flat range still has a visible span', () => {
    const flat = DATES.map(() => 100)
    const r = fixture({ paths: [flat], extra: { quantiles: Object.fromEntries(['p01', 'p05', 'p25', 'p50', 'p75', 'p95', 'p99'].map((k) => [k, flat])), terminal_hist: { bin_edges: [100, 100], counts: [10000] } } })
    const fig = buildFanFigure({ futureDates: r.future_dates, quantiles: r.quantiles, paths: r.display_paths, S0: 100 }, { webgl: true, tokens, mode: 'paths' })
    expect(fig.geometry.yMax - fig.geometry.yMin).toBeGreaterThan(0)
    expect(noNaN([fig.geometry.yMin, fig.geometry.yMax, fig.geometry.xMin, fig.geometry.xMax])).toBe(true)
    expect(noNaN(fig.layout.yaxis.range)).toBe(true)
    // single bin histogram of a single price
    const hist = asHist(r.terminal_hist)!
    expect(hist.counts).toHaveLength(1)
    const h = buildHistFigure(hist, { tokens, S0: 100, target: null, percentile: 50, percentileValue: percentilePrice(r.quantiles, hist, 50) })
    expect(h.data[0].x).toHaveLength(1)
    expect(noNaN([...h.data[0].x, ...h.data[0].y, ...h.data[0].width, ...h.layout.xaxis.range, ...h.layout.yaxis.range])).toBe(true)
    expect(h.data[0].width[0]).toBeGreaterThan(0)
    expect(probAtOrBelowStart(r.stats)).toBeCloseTo(1 - 0.5678, 12)
  })

  test('negative drift: a fan that falls below the start is drawn with the start inside the range', () => {
    const down = (a: number) => DATES.map((_, i) => a - i * 5)
    const q = { p05: down(95), p25: down(98), p50: down(100), p75: down(102), p95: down(105) }
    const g = fanGeometry({ futureDates: DATES, quantiles: q, paths: [], S0: 100 }, { mode: 'fan' })
    expect(g.yMin).toBeLessThan(75)
    expect(g.yMax).toBeGreaterThan(105)
  })

  test('missing quantile columns are skipped, not drawn as NaN', () => {
    const fig = buildFanFigure({ futureDates: DATES, quantiles: { p50: [100, 101, 102, 103, 104] }, paths: [], S0: 100 }, { webgl: true, tokens, mode: 'fan' })
    expect(fig.data.map((t) => t.name)).toEqual(['p50', 'Start'])
  })
})

describe('helpers', () => {
  test('nearestStep finds the closest date', () => {
    const ms = datesToMs(DATES)
    expect(nearestStep(ms, ms[0] - 1e9)).toBe(0)
    expect(nearestStep(ms, ms[2] + 1000)).toBe(2)
    expect(nearestStep(ms, ms[4] + 1e9)).toBe(4)
    expect(nearestStep(new Float64Array(0), 1)).toBe(-1)
    expect(nearestStep(ms, NaN)).toBe(-1)
  })

  test('pathsXY: n*len + (n-1) points, gaps between paths', () => {
    const ms = datesToMs(DATES)
    const { x, y } = pathsXY(ms, [[1, 2, 3, 4, 5], [6, 7, 8, 9, 10]])
    expect(x).toHaveLength(11)
    expect(Number.isNaN(x[5]) && Number.isNaN(y[5])).toBe(true)
    expect(y[6]).toBe(6)
    expect(pathsXY(ms, []).x).toHaveLength(0)
  })

  test('pathsXY decimates long paths but keeps the first and the last point', () => {
    const len = 2521
    const idx = drawIndices(len)
    expect(idx.length).toBeLessThanOrEqual(1000)
    expect(idx[0]).toBe(0)
    expect(idx[idx.length - 1]).toBe(len - 1)
    const ms = new Float64Array(len).map((_, i) => i * 1000)
    const path = Array.from({ length: len }, (_, i) => 100 + i)
    const { x, y } = pathsXY(ms, [path, path])
    expect(x).toHaveLength(2 * idx.length + 1)
    expect(y[0]).toBe(100)
    expect(y[idx.length - 1]).toBe(100 + len - 1)
    expect(x[idx.length - 1]).toBe((len - 1) * 1000)
    expect(drawIndices(50)).toHaveLength(50)
  })
})

describe('outcome numbers', () => {
  const r = fixture()
  const hist = asHist(r.terminal_hist)!
  test('asHist rejects anything that is not a real histogram', () => {
    expect(asHist(undefined)).toBeNull()
    expect(asHist({ edges: [], counts: [] })).toBeNull()
    expect(asHist({ bin_edges: [1, 2], counts: [] })).toBeNull()
    expect(asHist({ bin_edges: [1, NaN, 3], counts: [1, 2] })).toBeNull()
    expect(hist.counts).toEqual([300, 500, 200])
  })

  test('percentiles: 5, 25, 50, 75, 95 from the last quantile column; other values from the histogram', () => {
    expect(percentilePrice(r.quantiles, hist, 5)).toBeCloseTo(88 * 1, 9)
    expect(percentilePrice(r.quantiles, hist, 50)).toBeCloseTo(104, 9)
    const p90 = percentilePrice(r.quantiles, hist, 90)!
    expect(p90).toBeGreaterThan(100)
    expect(p90).toBeLessThanOrEqual(140)
    expect(percentilePrice({}, null, 90)).toBeNull()
  })

  test('chance to end at or below start is exactly 1 minus p_up', () => {
    expect(probAtOrBelowStart(r.stats)).toBe(1 - 0.5678)
    expect(probAtOrBelowStart({ ...r.stats, p_up: 1 })).toBe(0)
    expect(probAtOrBelowStart({ ...r.stats, p_up: 0 })).toBe(1)
    expect(probAtOrBelowStart(undefined)).toBeNull()
  })

  test('chance below a target comes from the histogram CDF', () => {
    expect(probBelow(hist, 100)).toBeCloseTo(0.3, 12) // 300 of 1000 paths end in the first bin
    expect(probBelow(hist, 120)).toBeCloseTo(0.8, 12)
    expect(probBelow(hist, null)).toBeNull()
    expect(probBelow(null, 100)).toBeNull()
  })

  test('histogram bars: loss tint at or below start, gain tint at or above target, bar colour between', () => {
    const fig = buildHistFigure(hist, { tokens, S0: 100, target: 120, percentile: 50, percentileValue: 104 })
    const [c0, c1, c2] = fig.data[0].marker.color as string[]
    expect(new Set([c0, c1, c2]).size).toBe(3)
    expect(fig.layout.shapes).toHaveLength(3) // start, target, percentile
    expect(fig.layout.annotations.map((a: { text: string }) => a.text)).toEqual(['Start $100.00', 'Target $120.00', '50th percentile, $104.00'.replace('50th percentile', 'median')])
    expect(binAt(hist.bin_edges, 105)).toBe(1)
    expect(binAt(hist.bin_edges, 1e9)).toBe(2)
    expect(binAt([1], 1)).toBe(-1)
  })
})
