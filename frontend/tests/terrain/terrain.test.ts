import { expect, test } from 'vitest'
import { autoStartStep, buildTerrain, columnMass, peakBin, quantileSorted, sampleSteps, silvermanBandwidth, terrainSummary } from '../../src/charts/terrain'
import { terrainFigure } from '../../src/charts/terrain/figure'

/** Inverse normal CDF (Acklam's rational approximation, |error| < 1.2e-9). */
function invNorm(p: number): number {
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239]
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1]
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783]
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416]
  const lo = 0.02425
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p))
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
  }
  if (p > 1 - lo) return -invNorm(1 - p)
  const q = p - 0.5
  const r = q * q
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
}

/** n paths whose price at step k is mean + sd[k] * z_i, z_i the exact standard-normal quantiles. */
function normalPaths(n: number, mean: number, sds: number[]): number[][] {
  return Array.from({ length: n }, (_, i) => {
    const z = invNorm((i + 0.5) / n)
    return [mean, ...sds.map((s) => mean + s * z)]
  })
}

const NORM_PEAK = 1 / Math.sqrt(2 * Math.PI)

test('sampleSteps: evenly spread, includes both ends, strictly increasing', () => {
  expect(sampleSteps(0, 10)).toEqual([0])
  expect(sampleSteps(4, 10)).toEqual([0, 1, 2, 3, 4])
  const s = sampleSteps(252, 90)
  expect(s[0]).toBe(0)
  expect(s[s.length - 1]).toBe(252)
  expect(s.length).toBe(90)
  expect(s.every((v, i) => i === 0 || v > s[i - 1])).toBe(true)
})

test('quantileSorted: known values and edge cases', () => {
  expect(quantileSorted([1, 2, 3, 4, 5], 0.5)).toBe(3)
  expect(quantileSorted([1, 2, 3, 4], 0.5)).toBe(2.5)
  expect(quantileSorted([10, 20], 0)).toBe(10)
  expect(quantileSorted([10, 20], 1)).toBe(20)
  expect(quantileSorted([7], 0.9)).toBe(7)
  expect(quantileSorted([], 0.5)).toBeNaN()
})

test('silvermanBandwidth: zero for no spread, 0.9 sd n^-1/5 for a normal sample', () => {
  expect(silvermanBandwidth([5, 5, 5, 5])).toBe(0)
  const n = 1000
  const v = Array.from({ length: n }, (_, i) => invNorm((i + 0.5) / n))
  expect(silvermanBandwidth(v)).toBeCloseTo(0.9 * Math.pow(n, -0.2), 1)
})

test('normal sample: density at the mean, mass, median and 5/95 percentiles match the analytic answer', () => {
  const sd = 10
  const t = buildTerrain(normalPaths(2000, 100, [sd]), { priceBins: 120, trim: 0.0005 })!
  expect(t).not.toBeNull()
  expect(t.steps).toEqual([1]) // step 0 (a single spike at S0) is skipped by default
  expect(t.nPaths).toBe(2000)
  const mid = t.prices.findIndex((p) => p >= 100)
  const peak = Math.max(t.z[mid][0], t.z[mid - 1][0])
  expect(peak).toBeGreaterThan((NORM_PEAK / sd) * 0.96)
  expect(peak).toBeLessThan((NORM_PEAK / sd) * 1.04)
  expect(columnMass(t, 0)).toBeGreaterThan(0.99)
  expect(columnMass(t, 0)).toBeLessThanOrEqual(1.0001)
  expect(columnMass(t, 0)).toBeCloseTo(t.inWindow[0], 2)
  expect(t.ridge.p50[0]).toBeCloseTo(100, 1)
  expect(t.ridge.p05[0]).toBeCloseTo(100 - 1.6449 * sd, 0)
  expect(t.ridge.p95[0]).toBeCloseTo(100 + 1.6449 * sd, 0)
  expect(t.ridge.z50[0]).toBeGreaterThan((NORM_PEAK / sd) * 0.95)
  expect(t.ridge.z50[0]).toBeLessThan((NORM_PEAK / sd) * 1.05)
  expect(t.zMax).toBeCloseTo(peak, 2)
})

test('wider column has a proportionally lower peak (density per price unit, not a share)', () => {
  const t = buildTerrain(normalPaths(2000, 100, [5, 10]), { priceBins: 160, trim: 0.0005, startStep: 1 })!
  expect(t.steps).toEqual([1, 2])
  const peakOf = (c: number) => Math.max(...t.z.map((row) => row[c]))
  expect(peakOf(0) / peakOf(1)).toBeGreaterThan(1.85)
  expect(peakOf(0) / peakOf(1)).toBeLessThan(2.15)
  // both columns integrate to ~1
  expect(columnMass(t, 0)).toBeGreaterThan(0.98)
  expect(columnMass(t, 1)).toBeGreaterThan(0.98)
})

test('uniform sample: flat density 1/width in the interior', () => {
  const n = 2000
  const paths = Array.from({ length: n }, (_, i) => [50, (100 * (i + 0.5)) / n])
  const t = buildTerrain(paths, { priceBins: 50, range: 'minmax' })!
  const interior = t.z.slice(8, 42).map((r) => r[0])
  for (const v of interior) expect(Math.abs(v - 0.01) / 0.01).toBeLessThan(0.03)
  expect(t.inWindow[0]).toBe(1)
})

test('a tight cluster peaks in the right bin and the median ridge sits on it', () => {
  const paths = Array.from({ length: 300 }, (_, i) => [100, 130 + (i % 3) * 0.01])
  const wide = [[100, 90], [100, 170]] // stretch the window so the cluster is one narrow feature
  const t = buildTerrain([...paths, ...wide], { priceBins: 80, range: 'minmax' })!
  const b = peakBin(t, 0)
  expect(Math.abs(t.prices[b] - 130)).toBeLessThanOrEqual(t.binWidth)
  expect(t.ridge.p50[0]).toBeCloseTo(130, 1)
})

test('constant paths do not break the terrain (degenerate window is widened)', () => {
  const t = buildTerrain(Array.from({ length: 50 }, () => [10, 10, 10, 10]))!
  expect(t).not.toBeNull()
  expect(Number.isFinite(t.zMax)).toBe(true)
  expect(t.z.flat().every(Number.isFinite)).toBe(true)
  expect(columnMass(t, 0)).toBeGreaterThan(0.95)
})

test('empty, too-short and non-finite input give null; NaN cells are ignored', () => {
  expect(buildTerrain([])).toBeNull()
  expect(buildTerrain([[1]])).toBeNull()
  expect(buildTerrain([[Number.NaN, Number.NaN]])).toBeNull()
  const t = buildTerrain([[1, 2], [1, Number.NaN], [1, 4], [1, 3]], { priceBins: 8, range: 'minmax' })!
  expect(t.ridge.p50[0]).toBe(3)
  expect(t.z.flat().every(Number.isFinite)).toBe(true)
})

test('steps: ascending, start after step 0 by default, always end on the last step', () => {
  const paths = normalPaths(100, 100, Array.from({ length: 251 }, (_, i) => Math.sqrt(i + 1)))
  const t = buildTerrain(paths, { maxTimeBins: 40 })!
  expect(t.steps[0]).toBe(1)
  expect(t.steps[t.steps.length - 1]).toBe(251)
  expect(t.steps.length).toBe(40)
  expect(t.z.length).toBe(90)
  expect(t.z[0].length).toBe(40)
  const t0 = buildTerrain(paths, { startStep: 0, maxTimeBins: 10 })!
  expect(t0.steps[0]).toBe(0)
})

test('terrainSummary quotes numbers that come from the terrain', () => {
  const t = buildTerrain(normalPaths(500, 100, [10]), { trim: 0.001 })!
  const s = terrainSummary(t, 'SPY terrain')
  expect(s).toContain('SPY terrain')
  expect(s).toContain('500 simulated paths')
  expect(s).toContain('$100.0')
})

test('terrainFigure: a surface with the grid shape and real quantile lines; WebGL off gives a heatmap', () => {
  const t = buildTerrain(normalPaths(300, 100, [4, 8, 12]), { priceBins: 30, maxTimeBins: 3 })!
  const f = terrainFigure(t)
  const surface = f.data.find((d) => d.type === 'surface')
  expect(surface.z.length).toBe(30)
  expect(surface.z[0].length).toBe(3)
  expect(surface.x).toEqual(t.steps)
  const lines = f.data.filter((d) => d.type === 'scatter3d')
  expect(lines.map((d) => d.name)).toEqual(['median', '5th percentile (floor)', '95th percentile (floor)'])
  expect(lines[0].y).toEqual(t.ridge.p50)
  expect(f.layout.scene.zaxis.title.text).toBe('Probability density')
  const flat = terrainFigure(t, undefined, { webgl: false })
  expect(flat.data.some((d) => d.type === 'surface' || d.type === 'scatter3d')).toBe(false)
  expect(flat.data[0].type).toBe('heatmap')
  expect(terrainFigure(t, undefined, { ridge: false }).data).toHaveLength(1)
})

test("startStep 'auto' skips the early-day needle (about last/12, at least 1); numbers still work", () => {
  expect(autoStartStep(126)).toBe(11)
  expect(autoStartStep(252)).toBe(21)
  expect(autoStartStep(5)).toBe(1)
  expect(autoStartStep(0)).toBe(1)
  const paths = normalPaths(100, 100, Array.from({ length: 126 }, (_, i) => Math.sqrt(i + 1)))
  expect(buildTerrain(paths, { startStep: 'auto' })!.steps[0]).toBe(11)
  expect(buildTerrain(paths, { startStep: 5 })!.steps[0]).toBe(5)
  expect(buildTerrain(paths)!.steps[0]).toBe(1)
  const short = buildTerrain(normalPaths(50, 100, [1, 2, 3]), { startStep: 'auto' })!
  expect(short.steps[0]).toBe(1)
})
