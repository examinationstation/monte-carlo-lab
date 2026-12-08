import { describe, expect, test } from 'vitest'
import { pathPercentile, pathPercentileText, stepRows } from '../../src/charts/sim/readout'
import { tweenQuantiles } from '../../src/charts/sim/morph'

const q = {
  p01: [80, 80], p05: [88, 88], p25: [96, 96], p50: [100, 100], p75: [104, 104], p95: [112, 112], p99: [120, 120],
}

describe('pathPercentile', () => {
  test('NaN and infinite values give null', () => {
    expect(pathPercentile(q, 0, NaN)).toBeNull()
    expect(pathPercentile(q, 0, Infinity)).toBeNull()
    expect(pathPercentileText(q, 0, NaN)).toBeNull()
  })

  test('the extremes: at p01 it is 1, at p99 it is 99, outside they are < 1 and > 99', () => {
    expect(pathPercentile(q, 0, 80)).toBeCloseTo(1)
    expect(pathPercentile(q, 0, 120)).toBeCloseTo(99)
    expect(pathPercentile(q, 0, 10)).toBe('<1')
    expect(pathPercentile(q, 0, 500)).toBe('>99')
    expect(pathPercentileText(q, 0, 10)).toBe('Below the 1st percentile at this date')
    expect(pathPercentileText(q, 0, 500)).toBe('Above the 99th percentile at this date')
  })

  test('fewer than two usable columns gives null; NaN columns are skipped', () => {
    expect(pathPercentile({ p50: [100] }, 0, 100)).toBeNull()
    expect(pathPercentile({ p01: [NaN], p99: [120] }, 0, 100)).toBeNull()
    expect(pathPercentile({ p01: [NaN], p05: [88], p99: [120] }, 0, 100)).not.toBeNull()
  })

  test('a flat quantile set (sigma 0) returns a value, never NaN', () => {
    const flat = { p01: [100], p05: [100], p25: [100], p50: [100], p75: [100], p95: [100], p99: [100] }
    const r = pathPercentile(flat, 0, 100)
    expect(r === null || typeof r === 'number' || r === '<1' || r === '>99').toBe(true)
    expect(Number.isNaN(r as number)).toBe(false)
  })

  test('ordinals: 11th, 12th, 13th are not 1st/2nd/3rd', () => {
    const lin = { p01: [0], p99: [100] }
    expect(pathPercentileText(lin, 0, 10)).toBe('About the 11th percentile at this date')
    expect(pathPercentileText(lin, 0, 12)).toBe('About the 13th percentile at this date')
    expect(pathPercentileText(lin, 0, 1.5)).toBe('About the 2nd percentile at this date')
  })

  test('stepRows does not emit NaN prices for a NaN path value', () => {
    const rows = stepRows(q, [[NaN, NaN]], 0, 0)
    expect(JSON.stringify(rows)).not.toMatch(/NaN/)
  })
})

describe('tweenQuantiles', () => {
  test('equal lengths blend linearly; t 0 is from, t 1 is to', () => {
    const from = { p50: [0, 10] }
    const to = { p50: [10, 30] }
    expect(tweenQuantiles(from, to, 0).p50).toEqual([0, 10])
    expect(tweenQuantiles(from, to, 1).p50).toEqual([10, 30])
    expect(tweenQuantiles(from, to, 0.5).p50).toEqual([5, 20])
  })

  test('mismatched lengths take the target values unchanged', () => {
    const out = tweenQuantiles({ p50: [0, 10, 20] }, { p50: [100, 200] }, 0.5)
    expect(out.p50).toEqual([100, 200])
  })

  test('keys missing from the origin take the target; NaN on either side takes the target', () => {
    const out = tweenQuantiles({ p50: [NaN, 10] }, { p50: [5, 20], p95: [1, 2] }, 0.5)
    expect(out.p50).toEqual([5, 15])
    expect(out.p95).toEqual([1, 2])
    expect(tweenQuantiles({ p50: [0] }, { p50: [NaN] }, 0.5).p50).toEqual([NaN])
  })

  test('t outside 0..1 is clamped; NaN t means the target', () => {
    const from = { p50: [0] }
    const to = { p50: [10] }
    expect(tweenQuantiles(from, to, 3).p50).toEqual([10])
    expect(tweenQuantiles(from, to, -3).p50).toEqual([0])
    expect(tweenQuantiles(from, to, NaN).p50).toEqual([10])
  })
})
