import { describe, expect, test } from 'vitest'
import { cubicBezier, tweenQuantiles } from '../../src/charts/sim/morph'
import { pathPercentile, pathPercentileText } from '../../src/charts/sim/readout'
import { fitWindow, zoomAround } from '../../src/charts/sim/useZoom'

describe('tweenQuantiles', () => {
  const from = { p05: [90, 80], p50: [100, 100] }
  const to = { p05: [100, 60], p50: [100, 120] }
  test('t 0 gives from, t 1 gives to, t 0.5 the midpoint', () => {
    expect(tweenQuantiles(from, to, 0)).toEqual(from)
    expect(tweenQuantiles(from, to, 1)).toEqual(to)
    expect(tweenQuantiles(from, to, 0.5)).toEqual({ p05: [95, 70], p50: [100, 110] })
  })
  test('t is clamped and keys with another length or no counterpart come from to', () => {
    expect(tweenQuantiles(from, to, 7)).toEqual(to)
    expect(tweenQuantiles(from, to, -1)).toEqual(from)
    expect(tweenQuantiles({ p05: [1] }, { p05: [5, 6], p95: [9, 9] }, 0.5)).toEqual({ p05: [5, 6], p95: [9, 9] })
  })
  test('a non finite value takes the new one; the inputs are not changed', () => {
    const a = { p50: [Number.NaN, 10] }
    const out = tweenQuantiles(a, { p50: [4, 20] }, 0.5)
    expect(out.p50).toEqual([4, 15])
    expect(a.p50[1]).toBe(10)
  })
})

describe('cubicBezier', () => {
  test('starts at 0, ends at 1, is monotonic for the token curves', () => {
    for (const c of [[0.22, 1, 0.36, 1], [0.65, 0, 0.35, 1]] as const) {
      const f = cubicBezier(c)
      expect(f(0)).toBe(0)
      expect(f(1)).toBe(1)
      let prev = 0
      for (let p = 0.05; p < 1; p += 0.05) {
        const v = f(p)
        expect(v).toBeGreaterThanOrEqual(prev - 1e-6)
        prev = v
      }
      expect(f(0.5)).toBeGreaterThan(0.3)
    }
    // the in-out curve is symmetric around the middle
    expect(cubicBezier([0.65, 0, 0.35, 1])(0.5)).toBeCloseTo(0.5, 2)
  })
})

describe('pathPercentile', () => {
  const q = { p01: [80], p05: [88], p25: [96], p50: [104], p75: [110], p95: [120], p99: [130] }
  test('piecewise linear between the stored columns', () => {
    expect(pathPercentile(q, 0, 104)).toBe(50)
    expect(pathPercentile(q, 0, 100)).toBeCloseTo(37.5, 6)
    expect(pathPercentile(q, 0, 80)).toBe(1)
    expect(pathPercentile(q, 0, 130)).toBe(99)
  })
  test('below p01 and above p99 are clamped', () => {
    expect(pathPercentile(q, 0, 70)).toBe('<1')
    expect(pathPercentile(q, 0, 140)).toBe('>99')
    expect(pathPercentileText(q, 0, 70)).toBe('Below the 1st percentile at this date')
    expect(pathPercentileText(q, 0, 140)).toBe('Above the 99th percentile at this date')
  })
  test('text uses the right ordinal; missing columns or values give null', () => {
    expect(pathPercentileText(q, 0, 104)).toBe('About the 50th percentile at this date')
    expect(pathPercentileText(q, 0, 100.64)).toBe('About the 40th percentile at this date')
    expect(pathPercentile({ p50: [1] }, 0, 1)).toBeNull()
    expect(pathPercentile(q, 0, Number.NaN)).toBeNull()
  })
})

describe('zoom windows', () => {
  const day = 86_400_000
  const ms = Array.from({ length: 30 }, (_, i) => i * day)
  const full: [number, number] = [-10 * day, 29 * day]
  test('a window under three steps is refused; the whole extent means no zoom', () => {
    expect(fitWindow(ms, full, 5 * day, 6.5 * day)).toBeUndefined()
    expect(fitWindow(ms, full, 5 * day, 8 * day)).toEqual([5 * day, 8 * day])
    expect(fitWindow(ms, full, -20 * day, 40 * day)).toBeNull()
  })
  test('the window is shifted, not shrunk, to stay inside the extent', () => {
    expect(fitWindow(ms, full, 25 * day, 33 * day)).toEqual([21 * day, 29 * day])
  })
  test('zoom in halves the span around the centre, zoom out doubles it and ends at null', () => {
    const inn = zoomAround(ms, full, null, 0.5, 20 * day) as [number, number]
    expect(inn[1] - inn[0]).toBeCloseTo(19.5 * day, 3)
    const out = zoomAround(ms, full, [10 * day, 20 * day], 2, 15 * day) as [number, number]
    expect(out[1] - out[0]).toBeCloseTo(20 * day, 3)
    expect(zoomAround(ms, full, inn, 2, 20 * day)).toBeNull()
    expect(zoomAround(ms, full, [10 * day, 12 * day], 0.5, 11 * day)).toBeUndefined()
  })
})
