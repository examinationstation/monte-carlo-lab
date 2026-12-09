import { describe, expect, it } from 'vitest'
import {
  buildDensitySurface, densitySurfaceRows, densitySurfaceSummary, gaussianKde, peakReturnBin, quantileSorted, returnsAtStep, rowMass, sampleSteps, silvermanBandwidth,
} from '../../src/charts/distribution/densitySurface'
import { densityHeatmapCsv, densityHeatmapFigure } from '../../src/charts/distribution/DensityHeatmapChart'

/** Inverse normal CDF by bisection on an erf approximation (Abramowitz-Stegun 7.1.26, |err| < 1.5e-7). */
function erf(x: number): number {
  const s = Math.sign(x)
  const a = Math.abs(x)
  const t = 1 / (1 + 0.3275911 * a)
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a)
  return s * y
}
const cdf = (x: number) => 0.5 * (1 + erf(x / Math.SQRT2))
function ppf(p: number): number {
  let lo = -9
  let hi = 9
  for (let i = 0; i < 60; i++) {
    const m = (lo + hi) / 2
    if (cdf(m) < p) lo = m
    else hi = m
  }
  return (lo + hi) / 2
}

/** Deterministic "normal" terminal returns (percent, std sigma) as single-step paths from S0 = 100. */
function normalPaths(n: number, sigma: number): number[][] {
  return Array.from({ length: n }, (_, i) => [100, 100 * (1 + (sigma * ppf((i + 0.5) / n)) / 100)])
}

describe('returnsAtStep', () => {
  it('turns prices into sorted percent returns and drops non-finite values', () => {
    const r = returnsAtStep([[100, 110], [100, 90], [100, Number.NaN], [100, 100]], 1, 100)
    const a = Array.from(r)
    expect(a).toHaveLength(3)
    ;[-10, 0, 10].forEach((v, i) => expect(a[i]).toBeCloseTo(v, 9))
  })
})

describe('gaussianKde', () => {
  it('a single point gives the normal pdf of the kernel', () => {
    // N(0, 2^2) pdf at 0 = 1 / (2 sqrt(2 pi))
    expect(gaussianKde([0], 2, 0)).toBeCloseTo(1 / (2 * Math.sqrt(2 * Math.PI)), 10)
    // one standard deviation away
    expect(gaussianKde([0], 2, 2)).toBeCloseTo(Math.exp(-0.5) / (2 * Math.sqrt(2 * Math.PI)), 10)
  })
  it('zero bandwidth or no data is 0, not NaN', () => {
    expect(gaussianKde([], 1, 0)).toBe(0)
    expect(gaussianKde([1, 2], 0, 1)).toBe(0)
  })
})

describe('buildDensitySurface', () => {
  it('returns null for no paths / one-column paths / non-positive S0', () => {
    expect(buildDensitySurface([])).toBeNull()
    expect(buildDensitySurface([[100]])).toBeNull()
    expect(buildDensitySurface([[0, 1], [0, 2]])).toBeNull()
  })

  it('known answer: a normal sample of sigma 5% peaks at 0 with 1/sqrt(2 pi (sigma^2 + h^2))', () => {
    const paths = normalPaths(1000, 5)
    const s = buildDensitySurface(paths, { horizons: 2, bins: 161, range: 'minmax' })!
    expect(s).not.toBeNull()
    expect(s.horizons).toEqual([1])
    const h = silvermanBandwidth(returnsAtStep(paths, 1, 100))
    // Silverman on a normal sample: about 0.9 * sigma * n^(-1/5)
    expect(h).toBeGreaterThan(1)
    expect(h).toBeLessThan(1.3)
    const expectedPeak = 1 / Math.sqrt(2 * Math.PI * (25 + h * h))
    const row = s.z[0]
    const pk = peakReturnBin(s, 0)
    expect(Math.abs(s.returns[pk])).toBeLessThan(s.binWidth) // peak sits at 0%
    expect(row[pk]).toBeCloseTo(expectedPeak, 3)
    // symmetric around 0
    expect(row[0]).toBeCloseTo(row[row.length - 1], 3)
  })

  it('each row integrates to the in-window share (about 1 with the full range)', () => {
    const paths = normalPaths(500, 8).map((p) => [p[0], p[1], p[1] * 1.02])
    const s = buildDensitySurface(paths, { horizons: 2, bins: 200, range: 'minmax' })!
    expect(s.horizons).toEqual([1, 2])
    for (let i = 0; i < s.horizons.length; i++) {
      expect(s.inWindow[i]).toBe(1)
      expect(rowMass(s, i)).toBeCloseTo(1, 2)
    }
  })

  it('trim window drops tails: in-window share is below 1 and rows never exceed it', () => {
    const paths = normalPaths(400, 5)
    const s = buildDensitySurface(paths, { horizons: 2, bins: 100, trim: 0.05 })!
    expect(s.inWindow[0]).toBeLessThan(1)
    expect(s.inWindow[0]).toBeGreaterThan(0.85)
    expect(rowMass(s, 0)).toBeLessThanOrEqual(1.0001)
  })

  it('a two-cluster sample (+10% / -10%) has two symmetric peaks and exact percentiles', () => {
    const paths = [...Array(50).fill(0).map(() => [100, 110]), ...Array(50).fill(0).map(() => [100, 90])]
    const s = buildDensitySurface(paths, { horizons: 2, bins: 100, range: 'minmax' })!
    expect(s.pUp[0]).toBeCloseTo(0.5, 12)
    expect(s.p05[0]).toBeCloseTo(-10, 9)
    expect(s.p95[0]).toBeCloseTo(10, 9)
    expect(s.p50[0]).toBeCloseTo(0, 9) // midpoint of -10 and +10
    const row = s.z[0]
    const mid = Math.floor(row.length / 2)
    // low density between the clusters, high at the clusters
    expect(row[mid]).toBeLessThan(row[peakReturnBin(s, 0)] / 4)
    expect(row[Math.round(row.length * 0.05)]).toBeGreaterThan(0)
    // mirror symmetry
    expect(row[10]).toBeCloseTo(row[row.length - 1 - 10], 6)
  })

  it('degenerate rows (every path identical) stay finite and integrate to about 1', () => {
    const paths = Array.from({ length: 20 }, () => [100, 105])
    const s = buildDensitySurface(paths, { horizons: 2, bins: 60, range: 'minmax' })!
    expect(s.zMax).toBeGreaterThan(0)
    expect(Number.isFinite(s.zMax)).toBe(true)
    expect(s.returns[peakReturnBin(s, 0)]).toBeCloseTo(5, 0)
    expect(rowMass(s, 0)).toBeGreaterThan(0.9)
  })

  it('spread widens with the horizon for a random-walk-like input', () => {
    const paths = Array.from({ length: 200 }, (_, i) => {
      const z = ppf((i + 0.5) / 200)
      return [0, 1, 2, 3, 4].map((t) => 100 * (1 + (z * 2 * Math.sqrt(t)) / 100))
    })
    const s = buildDensitySurface(paths, { horizons: 4, startStep: 1 })!
    expect(s.horizons.length).toBe(4)
    const width = (i: number) => s.p95[i] - s.p05[i]
    for (let i = 1; i < s.horizons.length; i++) expect(width(i)).toBeGreaterThan(width(i - 1))
    // peak density falls as the distribution spreads
    const peak = (i: number) => Math.max(...s.z[i])
    expect(peak(s.horizons.length - 1)).toBeLessThan(peak(0))
  })

  it('uses the supplied S0 and respects maxPaths', () => {
    const paths = [[200, 220], [200, 180], [200, 200]]
    const s = buildDensitySurface(paths, { S0: 200, maxPaths: 2, horizons: 2 })!
    expect(s.S0).toBe(200)
    expect(s.nPaths).toBe(2)
    expect(s.p50[0]).toBeCloseTo(0, 9)
  })
})

describe('summary, rows and figure', () => {
  const paths = normalPaths(300, 6)
  const s = buildDensitySurface(paths, { horizons: 3 })!

  it('summary quotes numbers computed from the paths', () => {
    const text = densitySurfaceSummary(s)
    expect(text).toContain('300 simulated paths')
    expect(text).toContain('50% finish above the starting price')
  })

  it('csv rows: header plus horizons x bins', () => {
    const rows = densitySurfaceRows(s)
    expect(rows[0]).toEqual(['horizon_steps', 'return_pct', 'density_per_pct'])
    expect(rows.length).toBe(1 + s.horizons.length * s.returns.length)
  })

  it('heatmap figure: price by horizon, sequential scale, median and 5th and 95th percentile lines, no 3D trace', () => {
    const f = densityHeatmapFigure(s)
    expect(f.data.map((d) => d.type)).toEqual(['heatmap', 'scatter', 'scatter', 'scatter'])
    expect(f.data.some((d) => /3d|surface|mesh/.test(String(d.type)))).toBe(false)
    const hm = f.data[0]
    expect(hm.y).toEqual(s.horizons)
    // x is the price at each return bin: S0 * (1 + r / 100)
    expect(hm.x).toHaveLength(s.returns.length)
    expect(hm.x[0]).toBeCloseTo(s.S0 * (1 + s.returns[0] / 100), 9)
    // z is the surface density per 1 of price: density per percentage point times 100 / S0
    expect(hm.z[0][3]).toBeCloseTo(s.z[0][3] * (100 / s.S0), 12)
    expect(hm.colorscale).toHaveLength(3)
    expect(hm.zmin).toBe(0)
    // the median line sits at the price of the median return of each horizon
    expect(f.data[1].name).toBe('Median')
    expect(f.data[1].x[0]).toBeCloseTo(s.S0 * (1 + s.p50[0] / 100), 9)
    expect(f.data[1].y).toEqual(s.horizons)
    expect(f.layout.xaxis.title.text).toBe('End price')
  })

  it('heatmap csv: header plus horizons x bins', () => {
    const lines = densityHeatmapCsv(s).trim().split(String.fromCharCode(10))
    expect(lines[0]).toBe('horizon_steps,price,density_per_dollar')
    expect(lines.length).toBe(1 + s.horizons.length * s.returns.length)
  })
})

describe('sample helpers', () => {
  it('quantileSorted interpolates linearly and is NaN for an empty array', () => {
    expect(quantileSorted([1, 2, 3, 4, 5], 0.5)).toBe(3)
    expect(quantileSorted([0, 10], 0.25)).toBe(2.5)
    expect(Number.isNaN(quantileSorted([], 0.5))).toBe(true)
  })
  it('sampleSteps spreads indices evenly, ends included', () => {
    expect(sampleSteps(10, 3)).toEqual([0, 5, 10])
    expect(sampleSteps(0, 5)).toEqual([0])
  })
})
