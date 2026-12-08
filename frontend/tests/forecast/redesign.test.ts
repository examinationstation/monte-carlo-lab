import { describe, it, expect } from 'vitest'
import { analyseSignificance, countBeating, crpsImprovement, dmPhrase, pitMaxGap, sortScores } from '../../src/charts/forecast/helpers'
import { FAN_LEVELS, bandWidths, fanSummary, quantileFan2dFigure, quantileFanGrid } from '../../src/charts/forecast/fan'
import { DEEP_MODELS, groupModels, groupOf, isDeepModel, modelIcon } from '../../src/charts/forecast/models'
import { fanColors, readThemeTokens } from '../../src/charts/plotTheme'
import { ARIMA, DRIFT, LGBM, RW, makeForecast, score } from './fixture'

const SERIES = {
  model: 'drift', train_end: '2024-12-31', dates: ['2025-01-01', '2025-01-02', '2025-01-03'],
  point: [100, 101, 102], lo90: [95, 94, 93], hi90: [105, 108, 111], lo50: [98, 98.5, 99], hi50: [102, 103.5, 105],
}

describe('quantile fan grid (known answers)', () => {
  it('reshapes the API series into level x horizon rows in ascending quantile order', () => {
    const g = quantileFanGrid(SERIES)!
    expect(g.steps).toEqual([1, 2, 3])
    expect(g.levels).toEqual([0.05, 0.25, 0.5, 0.75, 0.95])
    expect(g.labels[2]).toBe('50% (point)')
    expect(g.z[0]).toEqual([95, 94, 93]) // lo90 = 5%
    expect(g.z[1]).toEqual([98, 98.5, 99]) // lo50 = 25%
    expect(g.z[2]).toEqual([100, 101, 102]) // point
    expect(g.z[3]).toEqual([102, 103.5, 105]) // hi50 = 75%
    expect(g.z[4]).toEqual([105, 108, 111]) // hi90 = 95%
    expect(FAN_LEVELS).toHaveLength(5)
  })

  it('90% band width is hi90 - lo90 per step', () => {
    expect(bandWidths(quantileFanGrid(SERIES)!)).toEqual([10, 14, 18])
  })

  it('missing or non-finite values become NaN, never zero; an empty series gives null', () => {
    const g = quantileFanGrid({ ...SERIES, lo50: [98, Number.NaN] as unknown as number[] })!
    expect(g.z[1][0]).toBe(98)
    expect(Number.isNaN(g.z[1][1])).toBe(true)
    expect(Number.isNaN(g.z[1][2])).toBe(true)
    expect(quantileFanGrid(undefined)).toBeNull()
    expect(quantileFanGrid({ ...SERIES, dates: [], point: [], lo90: [], hi90: [], lo50: [], hi50: [] })).toBeNull()
  })

  it('summary quotes real numbers from the grid', () => {
    const txt = fanSummary('drift', quantileFanGrid(SERIES))
    expect(txt).toContain('3 trading days')
    expect(txt).toContain('93.00 to 111.00')
    expect(txt).toContain('point forecast 102.00')
    expect(txt).toContain('widens from 10.00 on day 1 to 18.00')
    expect(fanSummary('x', null)).toContain('no data')
  })

  it('2D figure has four band lines plus the point forecast, no 3D traces, and the grid rows as y', () => {
    const t = readThemeTokens()
    const g = quantileFanGrid(SERIES)!
    const f2 = quantileFan2dFigure('drift', g, t)!
    expect(f2.data).toHaveLength(5)
    expect(f2.data.map((d) => d.type)).toEqual(['scatter', 'scatter', 'scatter', 'scatter', 'scatter'])
    expect(f2.data[0].y).toEqual(g.z[4])
    expect(f2.data[1].y).toEqual(g.z[0])
    expect(f2.data[1].fill).toBe('tonexty')
    expect(f2.data[1].fillcolor).toBe(fanColors(t).outer)
    expect(f2.data[3].fillcolor).toBe(fanColors(t).inner)
    expect(f2.data[4].y).toEqual([100, 101, 102])
    expect(f2.data[4].x).toEqual(g.dates)
    expect(f2.layout.xaxis.showspikes).toBe(true)
    expect(JSON.stringify(f2)).not.toMatch(/scatter3d|surface/)
    expect(quantileFan2dFigure('x', null)).toBeNull()
  })
})

describe('plain-English significance', () => {
  it('dmPhrase thresholds', () => {
    expect(dmPhrase(null)).toBe('no test available')
    expect(dmPhrase(null, 'baseline')).toBe('the baseline itself')
    expect(dmPhrase(0.004)).toBe('significant at 1%')
    expect(dmPhrase(0.012)).toBe('significant at 5%')
    expect(dmPhrase(0.012, 'worse')).toBe('significant at 5% (worse)')
    expect(dmPhrase(0.049999)).toBe('significant at 5%')
    expect(dmPhrase(0.05)).toBe('weak evidence only (p under 0.10)')
    expect(dmPhrase(0.27)).toBe('not significant')
  })

  it('counts models beating random walk and significant ones', () => {
    const scores = sortScores([DRIFT, ARIMA, RW, LGBM])
    const c = countBeating(scores, analyseSignificance(scores))
    expect(c).toEqual({ compared: 3, beating: 2, significant: 2 })
    expect(countBeating([RW], analyseSignificance([RW]))).toEqual({ compared: 0, beating: 0, significant: 0 })
  })

  it('crpsImprovement = (rw - best) / rw, negative when the best model loses, null without a baseline', () => {
    expect(crpsImprovement([DRIFT, ARIMA, RW, LGBM])!.model).toBe('drift')
    expect(crpsImprovement([DRIFT, RW])!.value).toBeCloseTo((0.032 - 0.03) / 0.032, 12)
    const worse = crpsImprovement([RW, score('lightgbm', { crps: 0.04 })])!
    expect(worse.value).toBeCloseTo((0.032 - 0.04) / 0.032, 12)
    expect(worse.value).toBeLessThan(0)
    expect(crpsImprovement([DRIFT])).toBeNull()
    expect(crpsImprovement([RW])).toBeNull()
  })

  it('pitMaxGap: flat = 0, all in one bin of four = 0.75, fixture histogram = 2/13 - 1/10', () => {
    expect(pitMaxGap([2, 2, 2, 2])).toBe(0)
    expect(pitMaxGap([4, 0, 0, 0])).toBeCloseTo(0.75, 12)
    expect(pitMaxGap(DRIFT.pit_hist)).toBeCloseTo(2 / 13 - 0.1, 12)
    expect(pitMaxGap([])).toBeNull()
    expect(pitMaxGap([0, 0])).toBeNull()
    expect(pitMaxGap(undefined)).toBeNull()
  })
})

describe('model groups', () => {
  it('groups the API list in display order and sends unknown names to Other', () => {
    const list = ['lstm', 'random_walk', 'arima', 'ensemble', 'lightgbm', 'drift', 'mystery'].map((name) => ({ name }))
    const g = groupModels(list)
    expect(g.map((x) => x.label)).toEqual(['Baselines', 'Statistical', 'Machine learning', 'Deep learning', 'Ensemble', 'Other'])
    expect(g[0].items.map((m) => m.name)).toEqual(['random_walk', 'drift'])
    expect(g[5].items.map((m) => m.name)).toEqual(['mystery'])
  })

  it('deep models are lstm, gru, tft_lite; every named model has its own icon', () => {
    expect([...DEEP_MODELS].sort()).toEqual(['gru', 'lstm', 'tft_lite'])
    expect(isDeepModel('lstm')).toBe(true)
    expect(isDeepModel('arima')).toBe(false)
    expect(groupOf('mc:gbm')).toBe('engines')
    expect(groupOf('garch_vol')).toBe('volatility')
    expect(modelIcon('lstm')).not.toBe(modelIcon('arima'))
  })

  it('score() fixture sanity for makeForecast series length', () => {
    expect(makeForecast().series[0].dates).toHaveLength(5)
  })
})

describe('model colours', () => {
  it('never use the outcome colours c3 (good), c4 (caution) or c6 (bad)', async () => {
    const { modelStyle } = await import('../../src/charts/forecast/ForecastCharts')
    const { readThemeTokens } = await import('../../src/charts/plotTheme')
    const t = readThemeTokens()
    const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
    const reserved = [t.c[2], t.c[3], t.c[5]]
    for (const n of names) expect(reserved).not.toContain(modelStyle(n, names, t).color)
  })
})
