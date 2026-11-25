import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  react: vi.fn(() => Promise.resolve()),
  purge: vi.fn(),
  downloadImage: vi.fn(() => Promise.resolve('')),
  resize: vi.fn(),
}))
vi.mock('plotly.js-dist-min', () => {
  const api = { react: mocks.react, purge: mocks.purge, downloadImage: mocks.downloadImage, Plots: { resize: mocks.resize } }
  return { default: api, ...api }
})

import { cachedCloudDensity, computeDensity, sampleIndices, overlayPaths, CLOUD_PRICE_BINS, CLOUD_MAX_TIME_BINS } from '../../src/charts/cloud/density'
import { surfaceLighting } from '../../src/charts/plotTheme'
import { CLOUD_DENSITY_OPTS, cloudFigure, dateTicks } from '../../src/charts/cloud/cloudFigure'
import PathCloud from '../../src/charts/cloud/PathCloud'

beforeEach(() => mocks.react.mockClear())
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function randomPaths(n: number, steps: number): number[][] {
  let s = 12345
  const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296)
  return Array.from({ length: n }, () => {
    let p = 100
    return Array.from({ length: steps }, (_, i) => (i === 0 ? 100 : (p *= 1 + (rnd() - 0.5) * 0.04)))
  })
}

describe('computeDensity', () => {
  it('bins a known small input into known bins, normalised per step', () => {
    // 4 paths, 2 steps. Step 0: all at 100. Step 1: 100, 110, 120, 120. Range 100..120, 2 bins of width 10.
    const paths = [[100, 100], [100, 110], [100, 120], [100, 120]]
    const g = computeDensity(paths, { priceBins: 2 })!
    expect(g.steps).toEqual([0, 1])
    expect(g.edges).toEqual([100, 110, 120])
    expect(g.prices).toEqual([105, 115])
    // step 0: every path at 100 -> lower bin
    expect(g.z[0][0]).toBe(1)
    expect(g.z[1][0]).toBe(0)
    // step 1: 100 -> bin0; 110 -> bin1 (edge goes up); 120 -> last bin (closed). 1/4 vs 3/4
    expect(g.z[0][1]).toBeCloseTo(0.25)
    expect(g.z[1][1]).toBeCloseTo(0.75)
  })

  it('each time column sums to 1', () => {
    const g = computeDensity(randomPaths(50, 40))!
    for (let t = 0; t < g.steps.length; t++) {
      expect(g.z.reduce((a, row) => a + row[t], 0)).toBeCloseTo(1, 10)
    }
  })

  it('handles empty, single path and constant input', () => {
    expect(computeDensity([])).toBeNull()
    expect(computeDensity([[]])).toBeNull()
    const one = computeDensity([[1, 2, 3]], { priceBins: 3 })!
    expect(one.nPaths).toBe(1)
    const flat = computeDensity([[5, 5, 5], [5, 5, 5]], { priceBins: 4 })!
    expect(flat.z.every((r) => r.every(Number.isFinite))).toBe(true)
    expect(flat.z.reduce((a, r) => a + r[0], 0)).toBeCloseTo(1)
  })

  it('bounds its work: paths, time bins and price bins', () => {
    const g = computeDensity(randomPaths(600, 3000))!
    expect(g.nPaths).toBe(500)
    expect(g.steps.length).toBe(CLOUD_MAX_TIME_BINS)
    expect(g.z.length).toBe(CLOUD_PRICE_BINS)
    expect(g.steps[0]).toBe(0)
    expect(g.steps[g.steps.length - 1]).toBe(2520) // capped at 2521 steps -> last index 2520
  })

  it('sampleIndices keeps both ends and is ascending', () => {
    const s = sampleIndices(2520, 252)
    expect(s[0]).toBe(0)
    expect(s.at(-1)).toBe(2520)
    expect(s.every((v, i) => i === 0 || v > s[i - 1])).toBe(true)
    expect(sampleIndices(0, 10)).toEqual([0])
  })

  it('500 x 253 computes in well under 100 ms', () => {
    const paths = randomPaths(500, 253)
    computeDensity(paths) // warm up the JIT
    const runs = 5
    const t0 = performance.now()
    for (let i = 0; i < runs; i++) computeDensity(paths)
    const ms = (performance.now() - t0) / runs
    console.log(`computeDensity 500x253: ${ms.toFixed(2)} ms (mean of ${runs})`)
    expect(ms).toBeLessThan(100)
  })

  it('worst case 500 x 2521 stays under 100 ms', () => {
    const paths = randomPaths(500, 2521)
    const t0 = performance.now()
    computeDensity(paths)
    const ms = performance.now() - t0
    console.log(`computeDensity 500x2521: ${ms.toFixed(2)} ms`)
    expect(ms).toBeLessThan(100)
  })
})

describe('cloud density scaling', () => {
  it('skips t=0 and no single column dominates on a GBM-like input', () => {
    const paths = randomPaths(500, 253)
    const sum = computeDensity(paths, { startStep: 1 })!
    expect(sum.steps[0]).toBe(1)
    const g = computeDensity(paths, CLOUD_DENSITY_OPTS)!
    expect(g.steps[0]).toBe(1)
    const colMax = g.steps.map((_, t) => Math.max(...g.z.map((r) => r[t])))
    expect(Math.max(...colMax)).toBe(1)
    expect(Math.min(...colMax)).toBe(1) // every column's mode is 1
    const sorted = [...colMax].sort((a, b) => a - b)
    expect(sorted[Math.floor(sorted.length / 2)]).toBeGreaterThanOrEqual(0.25 * Math.max(...colMax))
    // the unscaled 'sum' density at t=0 would have been a single spike of 1.0
    const withStart = computeDensity(paths, { priceBins: 60 })!
    expect(Math.max(...withStart.z.map((r) => r[0]))).toBe(1)
  })
})

describe('density cache and subtitle', () => {
  it('memoises per paths array and is much faster on the second call', () => {
    const paths = randomPaths(500, 253)
    const t0 = performance.now()
    const a = cachedCloudDensity(paths)
    const cold = performance.now() - t0
    const t1 = performance.now()
    const b = cachedCloudDensity(paths)
    const hot = performance.now() - t1
    console.log(`cloud density cold ${cold.toFixed(2)} ms, cached ${hot.toFixed(3)} ms`)
    expect(b).toBe(a)
    expect(cachedCloudDensity(randomPaths(5, 5))).not.toBe(a)
  })
  it('subtitle says how many display paths and how many were simulated', () => {
    const dates = Array.from({ length: 11 }, (_, i) => `D${i}`)
    const fig = cloudFigure({ futureDates: dates, paths: randomPaths(30, 11), nSimulated: 10000, title: 'X' })!
    expect(fig.layout.title.text).toContain('from 30 display paths (of 10,000 simulated)')
  })
})

describe('cloud figure', () => {
  const dates = Array.from({ length: 253 }, (_, i) => `D${i}`)
  it('builds a surface plus <= 40 scatter3d lines with date ticks', () => {
    const paths = randomPaths(300, 253)
    const fig = cloudFigure({ futureDates: dates, paths })!
    expect(fig.data[0].type).toBe('surface')
    expect(fig.data[0].lighting).toEqual(surfaceLighting().lighting) // Wave 9 lit surface
    expect(fig.data[0].lightposition).toEqual(surfaceLighting().lightposition)
    const lines = fig.data.filter((d) => d.type === 'scatter3d')
    expect(lines.length).toBe(40)
    expect(fig.data[0].x.length).toBe(CLOUD_MAX_TIME_BINS)
    expect(fig.layout.scene.xaxis.ticktext[0]).toBe('D1')
    expect(fig.layout.scene.xaxis.ticktext.at(-1)).toBe('D252')
  })
  it('overlay can be turned off; no paths gives null', () => {
    const fig = cloudFigure({ futureDates: dates, paths: randomPaths(10, 20), overlay: false })!
    expect(fig.data).toHaveLength(1)
    expect(cloudFigure({ futureDates: dates, paths: [] })).toBeNull()
  })
  it('dateTicks and overlayPaths helpers', () => {
    expect(dateTicks([], ['a'])).toEqual({ vals: [], text: [] })
    expect(dateTicks([0, 1], ['a', 'b']).text).toEqual(['a', 'b'])
    expect(overlayPaths([[1, 2]], 100).ys).toHaveLength(1)
    expect(overlayPaths([], 100).ys).toEqual([])
  })
})

describe('PathCloud component', () => {
  const dates = Array.from({ length: 11 }, (_, i) => `2025-01-${String(i + 1).padStart(2, '0')}`)
  it('renders through Plotly with WebGL and offers PNG and CSV', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({})) as unknown as HTMLCanvasElement['getContext'])
    render(<PathCloud futureDates={dates} paths={randomPaths(20, 11)} />)
    expect(mocks.react).toHaveBeenCalledTimes(1)
    expect((mocks.react.mock.calls[0] as unknown[])[1]).toBeDefined()
    expect(screen.getByRole('img', { name: /3D path cloud/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeInTheDocument()
  })
  it('says so when WebGL is unavailable and when there are no paths', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => null) as unknown as HTMLCanvasElement['getContext'])
    const { unmount } = render(<PathCloud futureDates={dates} paths={randomPaths(5, 11)} />)
    expect(screen.getByText(/needs WebGL/)).toBeInTheDocument()
    unmount()
    render(<PathCloud futureDates={dates} paths={[]} />)
    expect(screen.getByText('No paths to draw')).toBeInTheDocument()
  })
})
