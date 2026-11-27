import { describe, expect, it } from 'vitest'
import {
  candleFigure, distributionTitle, equityFigure, headlineLabel, histogram, monthlyFigure, monthlyGrid, pboHistogramFigure,
  pboZone, sharpeDistributionFigure, bandsFigure,
} from '../../src/charts/backtest/figures'
import { readThemeTokens } from '../../src/charts/plotTheme'
import { makeResult, mcResult, permutationResult } from './fixtures'

const t = readThemeTokens()

describe('distribution titles', () => {
  it.each([
    ['cpcv_paths', 'Cross validation path Sharpes'],
    ['mc_paths', 'Synthetic path Sharpes'],
    ['bootstrap', 'Bootstrap Sharpes'],
    ['permutation_null', 'Null distribution (shuffled)'],
  ] as const)('%s', (kind, title) => {
    expect(distributionTitle(kind)).toBe(title)
    const fig = sharpeDistributionFigure([0.1, 0.2, 0.3], kind, t)!
    expect(fig.layout.title.text).toContain(title)
  })
  it('permutation marks observed Sharpe and shows p', () => {
    const r = permutationResult()
    const fig = sharpeDistributionFigure(r.sharpe_distribution, r.sharpe_distribution_kind, t, 0.85, 0.034)!
    expect(fig.layout.title.text).toContain('p = 0.034')
    expect(fig.layout.shapes[0].x0).toBe(0.85)
    expect(fig.layout.annotations[0].text).toContain('Observed 0.85')
  })
  it('n=5 draws a box with all points (not an empty violin); n>=20 uses a violin', () => {
    const small = sharpeDistributionFigure([0.1, 0.4, 0.5, 0.9, 1.2], 'cpcv_paths', t)!
    expect(small.data[0].type).toBe('box')
    expect(small.data[0].boxpoints).toBe('all')
    expect(small.data[0].x).toHaveLength(5)
    const big = sharpeDistributionFigure(Array.from({ length: 50 }, (_, i) => i / 10), 'mc_paths', t)!
    expect(big.data[0].type).toBe('violin')
    expect(big.data[0].points).toBe('all')
  })
  it('empty values give no figure', () => expect(sharpeDistributionFigure([], 'bootstrap', t)).toBeNull())
})

describe('PBO zones', () => {
  it.each([
    [0, 'low'], [0.19, 'low'], [0.2, 'moderate'], [0.5, 'moderate'], [0.51, 'overfit'], [1, 'overfit'],
  ])('%s -> %s', (v, key) => expect(pboZone(v)?.key).toBe(key))
  it('null is no zone', () => {
    expect(pboZone(null)).toBeNull()
    expect(pboZone(NaN)).toBeNull()
  })
  it('histogram marks logit <= 0 as the overfit side', () => {
    const fig = pboHistogramFigure([-2, -1, 1, 2], t)!
    const colors = fig.data[0].marker.color as string[]
    expect(colors[0]).toBe(t.c[5])
    expect(colors[colors.length - 1]).toBe(t.c[4])
    expect(histogram([1, 1, 1]).counts).toEqual([3])
  })
})

describe('headline label', () => {
  it('names the period per mode', () => {
    expect(headlineLabel('walk_forward')).toMatch(/Out of sample folds joined end to end/)
    expect(headlineLabel('purged_kfold')).toMatch(/Out of sample folds joined end to end/)
    expect(headlineLabel('cpcv', 5)).toBe('Path 0 of Combinatorial Purged Cross Validation (one of 5 paths)')
    expect(headlineLabel('split')).toMatch(/Test segment/)
    expect(headlineLabel('stress')).toBe('Full sample')
  })
})

describe('figures', () => {
  it('equity: drawdown is negative filled area, benchmark optional', () => {
    const r = makeResult()
    const fig = equityFigure(r, true, 'x', t)
    const dd = fig.data.find((d) => d.name === 'Drawdown')
    expect(dd.fill).toBe('tozeroy')
    expect(Math.max(...dd.y)).toBeLessThanOrEqual(0)
    expect(fig.data.some((d) => d.name === 'Benchmark')).toBe(true)
    expect(equityFigure(r, false, 'x', t).data.some((d) => d.name === 'Benchmark')).toBe(false)
  })
  it('candles: buy and sell markers differ by shape', () => {
    const r = makeResult()
    const fig = candleFigure(r.candles!, r.trades, t)
    expect(fig.data[1].marker.symbol).toBe('triangle-up')
    expect(fig.data[2].marker.symbol).toBe('triangle-down')
  })
  it('monthly heatmap: null cells, signed text, centred at 0', () => {
    const r = makeResult()
    const g = monthlyGrid(r.monthly_returns)
    expect(g.years).toEqual(['2023', '2024'])
    expect(g.z[1][1]).toBeNull()
    const fig = monthlyFigure(r.monthly_returns, t)!
    expect(fig.data[0].zmid).toBe(0)
    const texts = fig.layout.annotations.map((a: { text: string }) => a.text)
    expect(fig.layout.annotations.every((a: { x: unknown; y: unknown }) => Number.isInteger(a.x) && Number.isInteger(a.y))).toBe(true)
    expect(fig.layout.annotations[0]).toMatchObject({ x: 0, y: 0 })
    expect(texts).toContain('+2.0%')
    expect(texts).toContain('−1.5%')
    expect(monthlyFigure({}, t)).toBeNull()
  })
  it('bands use bars as x', () => {
    const r = mcResult()
    const fig = bandsFigure(r.equity_bands, r.equity_band_x, t)!
    expect(fig.layout.xaxis.title.text).toBe('bars from start')
    expect(fig.data[0].x).toEqual([0, 1, 2, 3])
  })
})
