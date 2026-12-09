import { describe, expect, it } from 'vitest'
import { bandsFigure, bandsGrid, bandsSummary, sampleColumns } from '../../src/charts/backtest/figures'
import { fanColors, readThemeTokens } from '../../src/charts/plotTheme'
import { mcResult } from './fixtures'

describe('sampleColumns', () => {
  it('keeps everything when under the cap', () => {
    expect(sampleColumns(4, 10)).toEqual([0, 1, 2, 3])
  })
  it('keeps first and last, evenly spaced, strictly increasing', () => {
    // 11 columns capped to 3: indices 0, 5, 10 (known answer: i*(n-1)/(max-1))
    expect(sampleColumns(11, 3)).toEqual([0, 5, 10])
    const many = sampleColumns(1000, 120)
    expect(many[0]).toBe(0)
    expect(many[many.length - 1]).toBe(999)
    expect(many.length).toBeLessThanOrEqual(120)
    expect(many.every((v, i) => i === 0 || v > many[i - 1])).toBe(true)
  })
  it('handles empty input', () => {
    expect(sampleColumns(0, 10)).toEqual([])
  })
})

describe('bandsGrid', () => {
  const r = mcResult()
  it('reshapes the API quantiles into a (level x bar) grid without changing any value', () => {
    const b = bandsGrid(r.equity_bands, r.equity_band_x)!
    expect(b.levels).toEqual([5, 25, 50, 75, 95])
    expect(b.keys).toEqual(['p05', 'p25', 'p50', 'p75', 'p95'])
    expect(b.x).toEqual([0, 1, 2, 3])
    // row = quantile, column = bar: p05 at the last bar is 0.8, p95 at bar 2 is 1.2
    expect(b.z[0][3]).toBe(0.8)
    expect(b.z[4][2]).toBe(1.2)
    expect(b.z[2]).toEqual([1, 1, 1.02, 1.05])
  })
  it('sorts levels numerically (p5 < p25 < p100 style keys), not alphabetically', () => {
    const b = bandsGrid({ p95: [1, 2], p5: [1, 1], p50: [1, 1.5] }, [0, 1])!
    expect(b.keys).toEqual(['p5', 'p50', 'p95'])
    expect(b.levels).toEqual([5, 50, 95])
  })
  it('downsamples long series but keeps the last bar exactly', () => {
    const n = 1000
    const x = Array.from({ length: n }, (_, i) => i)
    const bands = { p05: x.map((i) => 1 - i / 5000), p95: x.map((i) => 1 + i / 2000) }
    const b = bandsGrid(bands, x, 100)!
    expect(b.x.length).toBeLessThanOrEqual(100)
    expect(b.x[b.x.length - 1]).toBe(999)
    expect(b.z[1][b.z[1].length - 1]).toBeCloseTo(1 + 999 / 2000, 12)
  })
  it('maps non-finite values to null and skips quantiles whose length mismatches the x axis', () => {
    const b = bandsGrid({ p05: [1, NaN, 0.8], p50: [1, 1, 1], p95: [1, 2] }, [0, 1, 2])!
    expect(b.keys).toEqual(['p05', 'p50'])
    expect(b.z[0][1]).toBeNull()
  })
  it('returns null when there is nothing honest to draw', () => {
    expect(bandsGrid({}, [])).toBeNull()
    expect(bandsGrid({ p50: [1, 1] }, [0, 1])).toBeNull() // one quantile is a line, not a fan
    expect(bandsGrid({ p05: [1], p95: [2] }, [0])).toBeNull()
  })
  it('builds a 2D equity fan (two filled bands and the median line) and a summary with the real final values', () => {
    const t = readThemeTokens()
    const fig = bandsFigure(r.equity_bands, r.equity_band_x, t)!
    expect(fig.data.map((d) => d.type)).toEqual(['scatter', 'scatter', 'scatter', 'scatter', 'scatter'])
    expect(fig.data[1].fill).toBe('tonexty')
    expect(fig.data[1].fillcolor).toBe(fanColors(t).outer)
    expect(fig.data[3].fillcolor).toBe(fanColors(t).inner)
    expect(fig.data[4].y).toEqual([1, 1, 1.02, 1.05])
    expect(fig.layout.xaxis.showspikes).toBe(true)
    expect(JSON.stringify(fig)).not.toMatch(/scatter3d|surface/)
    expect(bandsFigure({}, [], t)).toBeNull()
    const b = bandsGrid(r.equity_bands, r.equity_band_x)!
    expect(bandsSummary(b)).toBe('Equity fan over 3 bars. At the last bar, equity at the 5th percentile is 0.80, at the 50th percentile 1.05 and at the 95th percentile 1.30.')
  })
})
