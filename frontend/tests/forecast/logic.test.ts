import { describe, it, expect } from 'vitest'
import {
  analyseSignificance, conformalStatus, expectedOrigins, formWarnings, parseOrigins, validateForm,
  leaderboardRows, modelsVsActualCsv, allWarnings, pitCsv, crpsHorizonCsv,
} from '../../src/charts/forecast/helpers'
import { modelsVsActualFigure, pitFigure, crpsHorizonFigure, originLossFigure } from '../../src/charts/forecast/ForecastCharts'
import { readThemeTokens } from '../../src/charts/plotTheme'
import { ARIMA, DRIFT, LGBM, RW, makeForecast, originsResponse, score } from './fixture'

describe('estimate warnings', () => {
  const base = { models: ['random_walk', 'drift'], horizon: 20, holdout: 250, step: 20, conformal: true, maxOrigins: 60 }
  it('counts origins like the backend', () => {
    expect(expectedOrigins(20, 250, 20, 60)).toBe(12)
    expect(expectedOrigins(20, 250, 5, 60)).toBe(47)
    expect(expectedOrigins(20, 250, 1, 60)).toBe(60) // capped
    expect(expectedOrigins(20, 20, 1, 60)).toBe(0)
  })
  it('warns under 20 origins with conformal on, quoting the advice', () => {
    const w = formWarnings(base)
    expect(w).toHaveLength(1)
    expect(w[0]).toContain('conformal will rarely engage; use step ≤ 5 or a longer holdout')
  })
  it('boundary: 19 warns, 20 does not', () => {
    expect(expectedOrigins(20, 210, 10, 60)).toBe(20)
    expect(formWarnings({ ...base, holdout: 210, step: 10 })).toHaveLength(0)
    expect(expectedOrigins(20, 200, 10, 60)).toBe(19)
    expect(formWarnings({ ...base, holdout: 200, step: 10 })).toHaveLength(1)
  })
  it('does not warn when conformal is off, and respects max_origins', () => {
    expect(formWarnings({ ...base, conformal: false })).toHaveLength(0)
    expect(formWarnings({ ...base, step: 5, maxOrigins: 10 })).toHaveLength(1)
  })
  it('warns about the ensemble being slow', () => {
    const w = formWarnings({ ...base, step: 5, models: ['random_walk', 'ensemble'] })
    expect(w).toHaveLength(1)
    expect(w[0]).toMatch(/ensemble.*slow/i)
  })
  it('validates like the backend', () => {
    const n = { horizon: 20, holdout: 250, step: 20, nSamples: 1000, maxOrigins: 60 }
    expect(validateForm('SPY', '', '', n)).toEqual([])
    expect(validateForm(' ', '', '', n)).toContain('Enter a symbol.')
    expect(validateForm('SPY', '2024-02-01', '2024-01-01', n)).toContain('Start must be before end.')
    expect(validateForm('SPY', '', '', { ...n, horizon: 300 }).join()).toMatch(/Horizon/)
    expect(validateForm('SPY', '', '', { ...n, step: 240 }).join()).toMatch(/Step is too large/)
    expect(validateForm('SPY', '', '', { ...n, holdout: null }).join()).toMatch(/Holdout/)
  })
})

describe('significance wording', () => {
  it('better only when p < 0.05 AND CRPS lower', () => {
    const r = analyseSignificance([DRIFT, RW])
    expect(r.byModel.drift.label).toBe('significantly better than random walk')
    expect(r.byModel.random_walk.kind).toBe('baseline')
  })
  it('significant but higher CRPS is never labelled better', () => {
    const worse = score('arima', { crps: 0.05, dm_pvalue: 0.001 })
    const r = analyseSignificance([worse, RW])
    expect(r.byModel.arima.kind).toBe('worse')
    expect(r.byModel.arima.label).not.toMatch(/better/)
  })
  it('lower CRPS with p >= 0.05 is "no significant difference"', () => {
    const r = analyseSignificance([score('drift', { crps: 0.01, dm_pvalue: 0.2 }), RW])
    expect(r.byModel.drift.label).toBe('no significant difference')
    expect(r.summary).toMatch(/No significant difference/)
  })
  it('p exactly 0.05 is not significant', () => {
    expect(analyseSignificance([score('drift', { crps: 0.01, dm_pvalue: 0.05 }), RW]).byModel.drift.kind).toBe('none')
  })
  it('Bonferroni across m models', () => {
    const r = analyseSignificance([DRIFT, ARIMA, LGBM, RW])
    expect(r.m).toBe(3)
    expect(r.threshold).toBeCloseTo(0.05 / 3, 10)
    expect(r.byModel.drift.survivesBonferroni).toBe(true) // 0.012 < 0.0167
    expect(r.byModel.arima.kind).toBe('better') // 0.03 < 0.05
    expect(r.byModel.arima.survivesBonferroni).toBe(false) // 0.03 > 0.0167
    expect(r.survivors).toEqual(['drift'])
    expect(r.summary).toContain('0.05/3 = 0.0167')
    expect(r.summary).toContain('Surviving: Drift')
    const rows = leaderboardRows([DRIFT, ARIMA, LGBM, RW], r)
    expect(rows.find((x) => x[0] === 'ARIMA')![12]).toContain('fails Bonferroni')
  })
  it('says when nothing survives, and has no Bonferroni text for one model', () => {
    const a = analyseSignificance([score('drift', { crps: 0.01, dm_pvalue: 0.03 }), score('arima', { crps: 0.011, dm_pvalue: 0.04 }), RW])
    expect(a.summary).toContain('No model survives')
    expect(analyseSignificance([DRIFT, RW]).summary).not.toMatch(/Bonferroni/)
  })
  it('handles a run without a DM test', () => {
    const r = analyseSignificance([RW])
    expect(r.m).toBe(0)
    expect(r.summary).toMatch(/No Diebold Mariano/)
  })
})

describe('conformal status', () => {
  it('applied to X of Y', () => expect(conformalStatus(ARIMA, true)).toBe('applied to 4 of 25 origins'))
  it('explains zero and off', () => {
    expect(conformalStatus(DRIFT, true)).toContain('applied to 0 of 13 origins')
    expect(conformalStatus(DRIFT, false)).toBe('conformal off')
  })
})

describe('exports and figures', () => {
  const f = makeForecast()
  it('merges actual and forecast dates in the CSV', () => {
    const lines = modelsVsActualCsv(f).trim().split('\n')
    expect(lines[0].startsWith('date,actual,drift_point')).toBe(true)
    expect(lines).toHaveLength(1 + 31 + 5)
  })
  it('collects every warning once, with model prefixes', () => {
    const w = allWarnings(f)
    expect(w).toContain('data: sample bars')
    expect(w).toContain('Gradient Boosted Trees: lightgbm: few training rows')
    expect(new Set(w).size).toBe(w.length)
  })
  it('models-vs-actual figure has bands, legend groups and distinct dashes', () => {
    const fig = modelsVsActualFigure({ actualDates: f.actual_dates, actual: f.actual, series: f.series, holdoutStart: f.holdout_start }, readThemeTokens())!
    expect(fig.data).toHaveLength(1 + 5 * f.series.length)
    expect(fig.data.filter((t) => t.showlegend === true && t.legendgroup)).toHaveLength(f.series.length)
    expect(fig.data.filter((t) => t.fill === 'tonexty')).toHaveLength(2 * f.series.length)
    const dashes = fig.data.filter((t) => t.showlegend === true && t.legendgroup).map((t) => t.line.dash)
    expect(new Set(dashes).size).toBe(f.series.length)
    expect(modelsVsActualFigure({ actualDates: [], actual: [], series: [] })).toBeNull()
  })
  it('PIT figure: 10 bins and a uniform reference at total/10', () => {
    const fig = pitFigure(DRIFT, ['drift'])!
    expect(fig.data[0].y).toEqual(DRIFT.pit_hist)
    expect(fig.layout.shapes[0].y0).toBeCloseTo(13 / 10)
    expect(pitFigure(score('x', { pit_hist: [] }), ['x'])).toBeNull()
    expect(pitCsv([DRIFT]).split('\n')[0]).toBe('bin_lo,bin_hi,drift')
  })
  it('CRPS-by-horizon: one line per model', () => {
    expect(crpsHorizonFigure([DRIFT, RW])!.data).toHaveLength(2)
    expect(crpsHorizonFigure([score('x', { crps_by_horizon: [] })])).toBeNull()
    expect(crpsHorizonCsv([DRIFT]).split('\n')).toHaveLength(1 + 5 + 1)
  })
  it('parses the origins payload, joining losses by origin', () => {
    const page = parseOrigins(originsResponse('drift', 30, 25, 25), 'drift')!
    expect(page.total).toBe(30)
    expect(page.offset).toBe(25)
    expect(page.rows).toHaveLength(5)
    expect(page.rows[0].crps).toBeCloseTo(0.01 + 25 / 1000)
    expect(page.losses.origin).toHaveLength(30)
    expect(originLossFigure(page.losses, 'drift')!.data[0].y).toHaveLength(30)
    expect(parseOrigins({}, 'drift')).toBeNull()
    expect(parseOrigins(originsResponse('drift', 3, 0, 25), 'arima')).toBeNull()
  })
})

import { zoomView } from '../../src/charts/forecast/ForecastCharts'
describe('zoomView', () => {
  const f = makeForecast()
  const p = { actualDates: f.actual_dates, actual: f.actual, series: f.series, holdoutStart: f.holdout_start, models: [] as string[] }
  it('zooms to the last 60 bars through the last forecast date, and full history turns it off', () => {
    const v = zoomView(p)!
    expect(v.x[0]).toBe(f.actual_dates[0]) // fixture has only 31 bars
    expect(v.x[1]).toBe('2025-01-05')
    expect(v.y[0]).toBeLessThan(100)
    expect(zoomView({ ...p, fullHistory: true })).toBeNull()
  })
})
