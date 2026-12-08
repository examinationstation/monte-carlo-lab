import { describe, expect, test } from 'vitest'
import {
  MINUS,
  MISSING,
  annualDrift,
  annualVol,
  dailyDrift,
  dailyVol,
  fmtSig,
  fmtCompact,
  fmtDays,
  fmtInt,
  fmtNumber,
  fmtPct,
  fmtPercentile,
  fmtPrice,
  fmtProb,
  fmtRatio,
  fmtSeed,
} from '../../src/lib/format'

describe('known answers (design-system section 6)', () => {
  test('prices', () => {
    expect(fmtPrice(1234.5)).toBe('$1,234.50')
    expect(fmtPrice(-12.3)).toBe(`${MINUS}$12.30`)
    expect(fmtPrice(2_480_000)).toBe('$2.48M')
    expect(fmtPrice(3_100_000_000)).toBe('$3.1B')
    expect(fmtPrice(0)).toBe('$0.00')
    expect(fmtPrice(5, { sign: 'always' })).toBe('+$5.00')
  })
  test('compact', () => {
    expect(fmtCompact(12_300, { currency: true })).toBe('$12.3k')
    expect(fmtCompact(4_500_000_000)).toBe('4.5B')
    expect(fmtCompact(999_960)).toBe('1M')
    expect(fmtCompact(950)).toBe('950')
    expect(fmtNumber(12_300, { compact: true })).toBe('12.3k')
  })
  test('percent', () => {
    expect(fmtPct(0.1234)).toBe('12.3%')
    expect(fmtPct(-0.031, { sign: 'always' })).toBe(`${MINUS}3.1%`)
    expect(fmtPct(0.082, { sign: 'always' })).toBe('+8.2%')
    expect(fmtPct(0.5, { dp: 0 })).toBe('50%')
    expect(fmtPct(-0.00001)).toBe('0.0%') // never a negative zero
  })
  test('probability', () => {
    expect(fmtProb(0.0004)).toBe('<0.1%')
    expect(fmtProb(0.4213)).toBe('42.1%')
    expect(fmtProb(0)).toBe('<0.1%')
    expect(fmtProb(0, { exact: true })).toBe('0.0%')
    expect(fmtProb(1)).toBe('>99.9%')
    expect(fmtProb(1, { exact: true })).toBe('100.0%')
    expect(fmtProb(0.9996, { exact: true })).toBe('>99.9%')
    expect(fmtProb(0.0004, { exact: true })).toBe('<0.1%')
  })
  test('numbers', () => {
    expect(fmtInt(100000)).toBe('100,000')
    expect(fmtInt(-1234.6)).toBe(`${MINUS}1,235`)
    expect(fmtNumber(1.23456, { dp: 3 })).toBe('1.235')
    expect(fmtNumber(-0.5, { dp: 2 })).toBe(`${MINUS}0.50`)
    expect(fmtNumber(0.5, { sign: 'always' })).toBe('+0.50')
    expect(fmtNumber(-0.5, { sign: 'never' })).toBe('0.50')
    expect(fmtRatio(1.2)).toBe('1.20')
    expect(fmtRatio(-0.4)).toBe(`${MINUS}0.40`)
  })
  test('horizon', () => {
    expect(fmtDays(504)).toBe('504 trading days (2.0 years)')
    expect(fmtDays(730, 365)).toBe('730 days (2.0 years)')
    expect(fmtDays(252)).toBe('252 trading days (1.0 year)')
    expect(fmtDays(365, 365)).toBe('365 days (1.0 year)')
    expect(fmtDays(1)).toBe('1 trading day (0.0 years)')
  })
  test('seeds and percentiles', () => {
    expect(fmtSeed(1234567)).toBe('1234567')
    expect(fmtPercentile(5)).toBe('5th percentile')
    expect(fmtPercentile(50)).toBe('median')
    expect(fmtPercentile(95)).toBe('95th percentile')
    expect(fmtPercentile(1)).toBe('1st percentile')
    expect(fmtPercentile(2)).toBe('2nd percentile')
    expect(fmtPercentile(3)).toBe('3rd percentile')
    expect(fmtPercentile(11)).toBe('11th percentile')
    expect(fmtPercentile(22)).toBe('22nd percentile')
    expect(fmtPercentile(99)).toBe('99th percentile')
  })
})

describe('missing and unsafe values', () => {
  const bad = [null, undefined, NaN, Infinity, -Infinity]
  test.each(bad)('every formatter returns MISSING for %s', (v) => {
    const x = v as number
    for (const out of [
      fmtNumber(x), fmtInt(x), fmtPrice(x), fmtCompact(x), fmtPct(x), fmtProb(x), fmtRatio(x), fmtDays(x), fmtSeed(x),
      fmtProb(x, { exact: true }),
    ]) expect(out).toBe(MISSING)
  })
  test('percentile of NaN is MISSING', () => {
    expect(fmtPercentile(NaN)).toBe(MISSING)
  })
  test('MISSING is the plain words text and never a dash', () => {
    expect(MISSING).toBe('Not available')
  })
})

describe('minus sign', () => {
  test('uses U+2212 and never a hyphen', () => {
    expect(MINUS).toBe('−')
    const outs = [
      fmtNumber(-3), fmtInt(-3), fmtPrice(-3), fmtCompact(-12_300), fmtPct(-0.2), fmtRatio(-1), fmtPrice(-4_000_000),
      fmtPct(-0.2, { sign: 'always' }), fmtNumber(-1e-9, { dp: 12 }),
    ]
    for (const s of outs) {
      expect(s, s).not.toContain('-')
      expect(s, s).toContain(MINUS)
    }
  })
  test('a value that rounds to zero carries no sign', () => {
    expect(fmtNumber(-0.0004)).toBe('0.00')
    expect(fmtNumber(-0.0004, { sign: 'always' })).toBe('0.00')
    expect(fmtPrice(-0.001)).toBe('$0.00')
  })
  test('no output contains a hyphen or dash over a grid of values', () => {
    for (const v of [-1e7, -1234.5, -1, -0.05, 0, 0.05, 1, 1234.5, 1e7]) {
      for (const s of [fmtNumber(v), fmtPrice(v), fmtPct(v), fmtProb(v), fmtCompact(v), fmtInt(v), fmtRatio(v)]) {
        expect(s, s).not.toMatch(/[-–—]/)
      }
    }
  })
})

describe('drift and volatility conversions', () => {
  test.each([252, 365])('round trip at %i periods per year', (ppy) => {
    for (const x of [-0.002, 0.0003, 0.00041, 0.12, 1.5]) {
      const back = dailyDrift(annualDrift(x, ppy), ppy)
      expect(Math.abs(back - x)).toBeLessThanOrEqual(Math.abs(x) * 1e-15)
    }
    for (const s of [0.0001, 0.012, 0.031, 0.5]) {
      const back = dailyVol(annualVol(s, ppy), ppy)
      expect(Math.abs(back - s)).toBeLessThanOrEqual(s * 1e-15)
    }
  })
  test('known answers', () => {
    expect(annualDrift(0.0004, 252)).toBeCloseTo(0.1008, 12)
    expect(annualVol(0.01, 252)).toBeCloseTo(0.01 * Math.sqrt(252), 12)
    expect(annualVol(0.01, 365)).toBeCloseTo(0.191, 3)
    expect(dailyVol(0.2, 252)).toBeCloseTo(0.2 / Math.sqrt(252), 14)
  })
})

describe('fmtSig', () => {
  test('significant figures with trailing zeros dropped', () => {
    expect(fmtSig(14.9000001, 4)).toBe('14.9')
    expect(fmtSig(0.123456789, 5)).toBe('0.12346')
    expect(fmtSig(100, 3)).toBe('100')
  })
  test('minus sign is U+2212 unless ascii is asked for', () => {
    expect(fmtSig(-0.5, 3)).toBe('−0.5')
    expect(fmtSig(-0.5, 3, { ascii: true })).toBe('-0.5')
  })
  test('missing values read Not available', () => {
    expect(fmtSig(NaN, 3)).toBe(MISSING)
    expect(fmtSig(null, 3)).toBe(MISSING)
  })
})
