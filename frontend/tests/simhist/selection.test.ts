import { describe, expect, test } from 'vitest'
import { pathsEndingIn, rangeFromBin, rangeShare } from '../../src/charts/sim/selection'
import type { Hist } from '../../src/charts/distribution/histMath'
import type { SelectedRange } from '../../src/state/simStore'

const hist: Hist = { bin_edges: [80, 100, 120, 140], counts: [300, 500, 200] }
const r = (lo: number, hi: number, bin: number, last = false): SelectedRange => ({ lo, hi, bin, last })

describe('rangeFromBin', () => {
  test('an inner bin is [lo, hi) and not last', () => {
    expect(rangeFromBin(hist, 1)).toEqual({ lo: 100, hi: 120, bin: 1, last: false })
  })

  test('the last bin is flagged last so its upper edge is included', () => {
    expect(rangeFromBin(hist, 2)).toEqual({ lo: 120, hi: 140, bin: 2, last: true })
  })

  test('a single bin (sigma 0) is also last', () => {
    expect(rangeFromBin({ bin_edges: [100, 100], counts: [1000] }, 0)).toEqual({ lo: 100, hi: 100, bin: 0, last: true })
  })

  test('out of range bins clamp to the edges', () => {
    expect(rangeFromBin(hist, -3).bin).toBe(0)
    expect(rangeFromBin(hist, 9).bin).toBe(2)
    expect(rangeFromBin(hist, Number.NaN).bin).toBe(0)
  })
})

describe('pathsEndingIn', () => {
  test('a path belongs to a half open bin by its last finite value', () => {
    const paths = [
      [100, 110, 100], // ends at 100: in [100, 120)
      [100, 110, 119.99], // ends just below 120: in
      [100, 110, 120], // ends at 120: out of bin 1, in bin 2
      [100, 90, 85], // ends at 85: out
    ]
    expect(pathsEndingIn(paths, r(100, 120, 1))).toEqual([0, 1])
    expect(pathsEndingIn(paths, r(120, 140, 2, true))).toEqual([2])
  })

  test('the last bin includes its upper edge', () => {
    expect(pathsEndingIn([[100, 140]], r(120, 140, 2, false))).toEqual([])
    expect(pathsEndingIn([[100, 140]], r(120, 140, 2, true))).toEqual([0])
  })

  test('NaN tails use the last finite value, and all NaN paths never match', () => {
    const paths = [
      [100, 110, Number.NaN], // last finite is 110: in
      [Number.NaN, Number.NaN], // no finite value: never
      [100, Number.POSITIVE_INFINITY], // infinity is not finite: last finite is 100
    ]
    expect(pathsEndingIn(paths, r(100, 120, 1))).toEqual([0, 2]) // path 2 ends at its last finite value, 100
    expect(pathsEndingIn(paths, r(100, 120, 1, true))).toEqual([0, 2])
    expect(pathsEndingIn(paths, r(80, 100, 0))).toEqual([])
  })

  test('empty paths give an empty result', () => {
    expect(pathsEndingIn([], r(100, 120, 1))).toEqual([])
    expect(pathsEndingIn([[]], r(100, 120, 1))).toEqual([])
  })

  test('a single bin with sigma 0 selects the paths at that exact price', () => {
    expect(pathsEndingIn([[100, 100], [100, 101]], r(100, 100, 0, true))).toEqual([0])
  })
})

describe('rangeShare', () => {
  test('share of all paths in the bin, counts over the total', () => {
    expect(rangeShare(hist, r(100, 120, 1))).toBeCloseTo(0.5, 12)
    expect(rangeShare(hist, rangeFromBin(hist, 0))).toBeCloseTo(0.3, 12)
  })

  test('the shares of all bins add to one', () => {
    const total = [0, 1, 2].reduce((s, b) => s + rangeShare(hist, rangeFromBin(hist, b)), 0)
    expect(total).toBeCloseTo(1, 12)
  })

  test('an empty histogram or a missing bin gives NaN, never an invented share', () => {
    expect(rangeShare({ bin_edges: [1, 2], counts: [0] }, rangeFromBin({ bin_edges: [1, 2], counts: [0] }, 0))).toBeNaN()
    expect(rangeShare(hist, r(0, 1, 7))).toBeNaN()
  })
})
