import { describe, expect, it } from 'vitest'
import { freshness, logReturns, maxDrawdown, realisedVol, rollingVol, sampleStd, sparkPaths, summariseVol, trailingReturn } from '../../src/views/home/metrics'

describe('dashboard metrics: known answers', () => {
  it('log returns of a doubling series are ln 2', () => {
    const r = logReturns([1, 2, 4])!
    expect(r[0]).toBeCloseTo(Math.LN2, 12)
    expect(r[1]).toBeCloseTo(Math.LN2, 12)
  })

  it('sample std of [1,2,3,4] is sqrt(5/3)', () => {
    expect(sampleStd([1, 2, 3, 4])).toBeCloseTo(Math.sqrt(5 / 3), 12)
  })

  it('realised vol of alternating +10 and -10 percent closes matches the hand computation', () => {
    const close = [100, 110, 99, 108.9, 98.01]
    const r = logReturns(close)!
    const m = r.reduce((a, b) => a + b, 0) / r.length
    const sd = Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1))
    expect(realisedVol(close, 252)).toBeCloseTo(sd * Math.sqrt(252), 12)
    // a 365 day calendar annualises with a larger factor, same series
    expect(realisedVol(close, 365)! / realisedVol(close, 252)!).toBeCloseTo(Math.sqrt(365 / 252), 12)
  })

  it('realised vol over the last N bars uses only those returns', () => {
    const close = [1, 100, 100, 100, 100] // a huge first move, then flat
    expect(realisedVol(close, 252, 3)).toBeCloseTo(0, 12)
    expect(realisedVol(close, 252)!).toBeGreaterThan(1)
  })

  it('max drawdown: 100, 120, 60, 90 falls 50 percent from the 120 peak', () => {
    expect(maxDrawdown([100, 120, 60, 90])).toBeCloseTo(-0.5, 12)
  })

  it('trailing return: last over the close `bars` back', () => {
    expect(trailingReturn([100, 101, 102, 150], 3)).toBeCloseTo(0.5, 12)
    expect(trailingReturn([100, 101, 102, 150], 1)).toBeCloseTo(150 / 102 - 1, 12)
  })

  it('rolling vol has close.length - window values and a constant series of returns gives 0', () => {
    const close = Array.from({ length: 30 }, (_, i) => 100 * 1.01 ** i)
    const roll = rollingVol(close, 21, 252)
    expect(roll).toHaveLength(30 - 21)
    for (const v of roll) expect(v).toBeCloseTo(0, 10)
  })

  it('summary: current is the last value, peak the max, average the mean of the last ppy values', () => {
    const s = summariseVol([0.1, 0.4, 0.2, 0.3], 2)!
    expect(s.current).toBe(0.3)
    expect(s.peak).toBe(0.4)
    expect(s.peakIndex).toBe(1)
    expect(s.average).toBeCloseTo(0.25, 12)
  })
})

describe('dashboard metrics: edge cases', () => {
  it('short series give null or empty, never a number', () => {
    expect(logReturns([])).toBeNull()
    expect(logReturns([5])).toBeNull()
    expect(realisedVol([5, 6], 252)).toBeNull() // one return has no sample std
    expect(maxDrawdown([5])).toBeNull()
    expect(trailingReturn([1, 2], 252)).toBeNull()
    expect(rollingVol([1, 2, 3], 21, 252)).toEqual([])
    expect(summariseVol([], 252)).toBeNull()
    expect(sparkPaths([1], 100, 50)).toBeNull()
  })

  it('a flat series has zero volatility, zero drawdown and zero return', () => {
    const flat = Array.from({ length: 40 }, () => 50)
    expect(realisedVol(flat, 252)).toBe(0)
    expect(maxDrawdown(flat)).toBe(0)
    expect(trailingReturn(flat, 10)).toBe(0)
    expect(rollingVol(flat, 21, 252).every((v) => v === 0)).toBe(true)
  })

  it('NaN, zero or negative closes give null, not NaN', () => {
    expect(logReturns([1, NaN, 3])).toBeNull()
    expect(realisedVol([1, NaN, 3, 4], 252)).toBeNull()
    expect(maxDrawdown([1, 0, 2])).toBeNull()
    expect(trailingReturn([1, 2, NaN], 2)).toBeNull()
    expect(rollingVol([1, 2, NaN, 4], 2, 252)).toEqual([])
    expect(realisedVol([1, 2, 3], 0)).toBeNull()
  })

  it('sparkline of a flat series does not divide by zero and keeps points inside the box', () => {
    const s = sparkPaths([2, 2, 2], 100, 50)!
    expect(s.line).not.toMatch(/NaN|Infinity/)
    expect(s.peak.y).toBeGreaterThanOrEqual(0)
    expect(s.peak.y).toBeLessThanOrEqual(50)
    expect(sparkPaths([1, NaN, 2], 100, 50)).toBeNull()
  })

  it('freshness: current, stale, old, sample and unreadable', () => {
    const now = Date.parse('2026-12-08')
    expect(freshness('2026-12-07', now, false)).toBe('ok')
    expect(freshness('2026-12-01', now, false)).toBe('stale')
    expect(freshness('2026-10-01', now, false)).toBe('old')
    expect(freshness('2026-12-07', now, true)).toBe('sample')
    expect(freshness('garbage', now, false)).toBeNull()
  })
})
