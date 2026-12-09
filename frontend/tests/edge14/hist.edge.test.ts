import { describe, expect, test } from 'vitest'
import { pathsEndingIn, rangeFromBin, rangeShare } from '../../src/charts/sim/selection'
import { binAt, buildHistFigure } from '../../src/charts/sim/histFigure'
import { fullTokens } from '../../src/charts/plotTheme'

const TOKENS = fullTokens({} as never)
const range = (lo: number, hi: number, bin = 0, last = false) => ({ lo, hi, bin, last })

describe('histogram selection', () => {
  test('no paths gives an empty selection', () => {
    expect(pathsEndingIn([], range(0, 100))).toEqual([])
  })

  test('a bin with no shown paths selects nothing while the share is still known', () => {
    const shown = [[100, 101], [100, 102]]
    const hist = { bin_edges: [50, 100, 150, 200], counts: [0, 300, 0] }
    expect(pathsEndingIn(shown, range(150, 200, 2, true))).toEqual([])
    expect(rangeShare(hist, range(100, 150, 1))).toBeCloseTo(1)
  })

  test('paths with no finite end value never match; NaN paths are skipped', () => {
    const paths = [[NaN, NaN], [100, NaN], [NaN, 120]]
    expect(pathsEndingIn(paths, range(0, 1000, 0, true))).toEqual([1, 2])
  })

  test('the last bin includes its upper edge, others do not', () => {
    const paths = [[150], [200]]
    expect(pathsEndingIn(paths, range(150, 200, 0, false))).toEqual([0])
    expect(pathsEndingIn(paths, range(150, 200, 1, true))).toEqual([0, 1])
  })

  test('rangeShare: zero paths or a bin that does not exist gives NaN, never an invented share', () => {
    expect(rangeShare({ bin_edges: [0, 1], counts: [0] }, range(0, 1))).toBeNaN()
    expect(rangeShare({ bin_edges: [0, 1, 2], counts: [1, 1] }, range(0, 1, 5))).toBeNaN()
    expect(rangeShare({ bin_edges: [0, 1, 2], counts: [1, 3] }, range(1, 2, 1))).toBeCloseTo(0.75)
  })

  test('rangeFromBin clamps out of range and NaN bins to the valid bins', () => {
    const h = { bin_edges: [0, 10, 20], counts: [1, 1] }
    expect(rangeFromBin(h, 99)).toMatchObject({ bin: 1, last: true, lo: 10, hi: 20 })
    expect(rangeFromBin(h, -4)).toMatchObject({ bin: 0, last: false })
    expect(rangeFromBin(h, NaN)).toMatchObject({ bin: 0 })
  })
})

describe('histogram figure edge cases', () => {
  test('single bin with selection 0 highlights it and keeps the rest of the colours', () => {
    const fig = buildHistFigure({ bin_edges: [90, 110], counts: [40] }, { tokens: TOKENS, S0: 100, target: null, percentile: 50, percentileValue: 100, selectedBin: 0 })
    expect(fig.barY).toEqual([1])
    expect((fig.data[0] as { marker: { color: string[] } }).marker.color).toHaveLength(1)
    expect(fig.geometry.xMax).toBeGreaterThan(fig.geometry.xMin)
  })

  test('selection out of range is ignored: no bar is singled out', () => {
    const h = { bin_edges: [0, 1, 2], counts: [1, 1] }
    const a = buildHistFigure(h, { tokens: TOKENS, S0: null, target: null, percentile: 50, percentileValue: null, selectedBin: 7 })
    const b = buildHistFigure(h, { tokens: TOKENS, S0: null, target: null, percentile: 50, percentileValue: null, selectedBin: null })
    expect((a.data[0] as { marker: { color: string[] } }).marker.color).toEqual((b.data[0] as { marker: { color: string[] } }).marker.color)
  })

  test('sigma 0 histogram (all paths at one price) has a visible bar and finite ranges', () => {
    const fig = buildHistFigure({ bin_edges: [100, 100], counts: [1000] }, { tokens: TOKENS, S0: 100, target: null, percentile: 50, percentileValue: 100 })
    expect(fig.barY).toEqual([1])
    expect(Number.isFinite(fig.geometry.xMin) && Number.isFinite(fig.geometry.xMax)).toBe(true)
    expect(fig.geometry.xMax).toBeGreaterThan(fig.geometry.xMin)
    expect(JSON.stringify(fig.layout)).not.toMatch(/NaN|Infinity/)
  })

  test('empty histogram (no bins, no counts) does not throw and has no NaN', () => {
    const fig = buildHistFigure({ bin_edges: [100], counts: [] }, { tokens: TOKENS, S0: null, target: null, percentile: 50, percentileValue: null })
    expect(fig.barY).toEqual([])
    expect(JSON.stringify(fig.layout)).not.toMatch(/NaN|Infinity/)
  })

  test('binAt: NaN and empty edges give -1, values clamp to the bins', () => {
    expect(binAt([0, 1, 2], NaN)).toBe(-1)
    expect(binAt([], 5)).toBe(-1)
    expect(binAt([0, 1, 2], -5)).toBe(0)
    expect(binAt([0, 1, 2], 9)).toBe(1)
  })
})
