import { describe, expect, test } from 'vitest'
import { verdictText, fitWindowText, outOfHundred } from '../../src/views/simulate/verdict'
import { buildCsv, exportName } from '../../src/views/simulate/exportCsv'
import { fmtPct, fmtPrice } from '../../src/lib/format'
import { fixture } from '../sim/helpers'

const BAD = /NaN|Infinity|undefined|null/

describe('verdict', () => {
  test('p_up 0 reads "Fewer than 1 in 100" and no NaN or Infinity', () => {
    const t = verdictText(fixture({ extra: { stats: { ...fixture().stats, p_up: 0 } } }))
    expect(t).toContain('Fewer than 1 in 100 simulated paths end higher')
    expect(t).not.toMatch(BAD)
  })

  test('p_up 1 reads "More than 99 in 100"', () => {
    const t = verdictText(fixture({ extra: { stats: { ...fixture().stats, p_up: 1 } } }))
    expect(t).toContain('More than 99 in 100')
    expect(t).not.toMatch(BAD)
  })

  test('outOfHundred boundaries', () => {
    expect(outOfHundred(0.004).few).toBe(true)
    expect(outOfHundred(0.996).many).toBe(true)
    expect(outOfHundred(0.5).lead).toBe('In 50 of 100')
    // The thresholds follow the rounded count: never "In 100 of 100" or "In 0 of 100".
    expect(outOfHundred(0.995).many).toBe(true)
    expect(outOfHundred(0.9949).lead).toBe('In 99 of 100')
    expect(outOfHundred(0.005).lead).toBe('In 1 of 100')
    expect(outOfHundred(0.0049).few).toBe(true)
  })

  test('missing quantile keys and NaN stats still give a readable sentence with no NaN', () => {
    const r = fixture({ extra: { quantiles: {}, stats: { ...fixture().stats, p_up: NaN, median_terminal: NaN } } })
    const t = verdictText(r)
    expect(t).toContain('SPY after')
    expect(t).not.toMatch(BAD)
  })

  test('median falls back to stats.median_terminal when p50 is missing', () => {
    const base = fixture()
    const r = fixture({ extra: { quantiles: { p05: base.quantiles.p05, p95: base.quantiles.p95 }, stats: { ...base.stats, median_terminal: 104 } } })
    expect(verdictText(r)).toContain(`Median end price ${fmtPrice(104)}`)
  })

  test('sigma 0 (all quantiles equal) gives a sensible sentence with no NaN', () => {
    const base = fixture()
    const flat = Object.fromEntries(Object.entries(base.quantiles).map(([k, v]) => [k, (v as number[]).map(() => 100)]))
    const t = verdictText(fixture({ extra: { quantiles: flat, stats: { ...base.stats, p_up: 0.5 } } }))
    expect(t).toContain('Median end price $100.00')
    expect(t).not.toMatch(BAD)
  })

  test('negative drift and median use the true minus U+2212, never ASCII hyphen', () => {
    expect(fmtPct(-0.0523)).toContain('−')
    expect(fmtPct(-0.0523)).not.toContain('-')
    expect(fmtPrice(-12.3)).toBe('−$12.30')
    const t = fitWindowText(fixture({ params: { mu: -0.0004, sigma: 0.01 } }))
    expect(t).toContain('−')
    expect(t).not.toMatch(/Drift -/)
    expect(t).not.toMatch(BAD)
  })

  test('fitWindowText leaves out drift and volatility the engine does not have', () => {
    const t = fitWindowText(fixture({ params: {} }))
    expect(t).not.toMatch(/Drift|Volatility/)
    expect(t).toMatch(/^Fitted on /)
  })
})

describe('exportCsv', () => {
  test('header facts, blank line, date header row, then one row per date', () => {
    const r = fixture()
    const lines = buildCsv(r).split('\n')
    expect(lines[0]).toBe('symbol,SPY')
    expect(lines).toContain('')
    const i = lines.indexOf('')
    expect(lines[i + 1]).toBe('date,p05,p25,p50,p75,p95')
    expect(lines.slice(i + 2, i + 2 + r.future_dates.length)).toHaveLength(r.future_dates.length)
    expect(buildCsv(r).endsWith('\n')).toBe(true)
  })

  test('cells with commas, quotes or newlines are quoted and quotes doubled', () => {
    const r = fixture()
    r.data.symbol = 'A,"B"'
    const csv = buildCsv(r)
    expect(csv.split('\n')[0]).toBe('symbol,"A,""B"""')
  })

  test('empty future dates: header only, no data rows, no throw', () => {
    const r = fixture({ extra: { future_dates: [] } })
    const csv = buildCsv(r)
    expect(csv.split('\n')).toEqual(expect.arrayContaining(['date,p05,p25,p50,p75,p95']))
    expect(csv).not.toMatch(BAD)
  })

  test('a missing quantile column writes empty cells, not undefined', () => {
    const r = fixture()
    delete (r.quantiles as Record<string, unknown>).p25
    const csv = buildCsv(r)
    expect(csv).not.toMatch(/undefined|null/)
    const row = csv.split('\n').find((l) => l.startsWith(r.future_dates[0] + ','))!
    expect(row.split(',')[2]).toBe('')
  })

  test('exportName keeps a clean file name', () => {
    const r = fixture()
    r.data.symbol = 'BRK.B/../x y'
    expect(exportName(r, 'csv')).toBe('BRK.B-..-x-y-simulation.csv')
    expect(exportName(r, 'csv')).not.toMatch(/[\/\\ ]/)
  })
})
