import { describe, expect, test } from 'vitest'
import { fixture } from '../sim/helpers'
import { buildCsv, exportName } from '../../src/views/simulate/exportCsv'
import { fitWindowText, horizonWords, outOfHundred, verdictText } from '../../src/views/simulate/verdict'

const withUp = (p: number, extra: Record<string, unknown> = {}) => {
  const r = fixture({ extra })
  r.stats.p_up = p
  return r
}

describe('verdictText', () => {
  test('the contract sentence: rounded count, horizon in years, median and the 5th to 95th range', () => {
    const r = fixture({
      S0: 100,
      extra: { horizon_days: 252, future_dates: ['a', 'b', 'c'], quantiles: { p05: [100, 90, 600.12], p50: [100, 99, 824.99], p95: [100, 110, 1050.4] } },
    })
    r.stats.p_up = 0.77
    expect(verdictText(r)).toBe('In 77 of 100 simulated paths SPY ends higher after 1 year. Median end price $824.99; 9 in 10 paths end between $600.12 and $1,050.40.')
  })

  test('p_up 0, 0.004, 0.996 and 1 use the open ended wording; 0.005 is a count, and 0.995 rounds to 100 so it is open ended', () => {
    expect(verdictText(withUp(0))).toContain('Fewer than 1 in 100 simulated paths end higher for SPY')
    expect(verdictText(withUp(0.004))).toContain('Fewer than 1 in 100')
    expect(verdictText(withUp(0.996))).toContain('More than 99 in 100 simulated paths end higher for SPY')
    expect(verdictText(withUp(1))).toContain('More than 99 in 100')
    expect(verdictText(withUp(0.005))).toContain('In 1 of 100')
    expect(verdictText(withUp(0.995))).toContain('More than 99 in 100')
    expect(outOfHundred(0.5678).lead).toBe('In 57 of 100')
  })

  test('whole years read as years, anything else as trading days', () => {
    expect(horizonWords(252)).toBe('1 year')
    expect(horizonWords(756)).toBe('3 years')
    expect(horizonWords(100)).toBe('100 trading days (0.4 years)')
    expect(horizonWords(365, 365)).toBe('1 year')
  })

  test('no underscores, no dashes between words, and a missing quantile drops that clause', () => {
    const r = fixture({ extra: { quantiles: { p50: [100, 101, 102, 103, 104] } } })
    const text = verdictText(r)
    expect(text).not.toMatch(/_|\s[-–—]\s/)
    expect(text).not.toContain('9 in 10')
    expect(text).toContain('Median end price $104.00')
  })
})

describe('fitWindowText', () => {
  test('bars, dates, drift and volatility from the result (annualised)', () => {
    const r = fixture({ params: { mu: 0.0004, sigma: 0.01 } })
    r.data.n_bars = 2512
    r.data.first = '2017-01-03'
    r.data.last = '2026-12-05'
    expect(fitWindowText(r)).toBe('Fitted on 2,512 daily bars, 3 Jan 2017 to 5 Dec 2026. Drift 10.1% a year, volatility 15.9% a year.')
  })

  test('a result without mu and sigma only names the window', () => {
    const r = fixture({ params: { kappa: 2 } })
    expect(fitWindowText(r)).toMatch(/^Fitted on 2,516 daily bars, 1 Jan 2015 to 1 Jan 2025\.$/)
  })

  test('only the parameters the engine has are named; overrides say used in this run', () => {
    const r = fixture({ params: { sigma: 0.01 }, request: { engine_params: { sigma: 0.01 } } })
    expect(fitWindowText(r)).toMatch(/Volatility 15\.9% a year used in this run\.$/)
    expect(fitWindowText(r)).not.toContain('Drift')
  })
})

describe('export CSV', () => {
  test('header facts, a blank line, then one row per date with the five quantiles as plain String() numbers', () => {
    const r = fixture()
    const lines = buildCsv(r).split('\n')
    expect(lines[0]).toBe('symbol,SPY')
    expect(lines).toContain('seed,42')
    expect(lines).toContain('chance_of_gain,0.5678')
    const blank = lines.indexOf('')
    expect(lines[blank + 1]).toBe('date,p05,p25,p50,p75,p95')
    expect(lines[blank + 2]).toBe('2025-01-01,100,100,100,100,100')
    expect(lines.filter((l) => /^\d{4}-/.test(l))).toHaveLength(r.future_dates.length)
    const q = r.quantiles as unknown as Record<string, number[]>
    expect(lines[blank + 6]).toBe(['2025-01-07', ...['p05', 'p25', 'p50', 'p75', 'p95'].map((k) => String(q[k][4]))].join(','))
  })

  test('file names are safe', () => {
    const r = fixture()
    r.data.symbol = 'BTC/USD'
    expect(exportName(r, 'csv')).toBe('BTC-USD-simulation.csv')
  })
})
