import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  react: vi.fn(() => Promise.resolve()),
  relayout: vi.fn(() => Promise.resolve()),
  purge: vi.fn(),
  downloadImage: vi.fn(() => Promise.resolve('')),
  resize: vi.fn(),
}))
vi.mock('plotly.js-dist-min', () => {
  const api = { relayout: mocks.relayout, react: mocks.react, purge: mocks.purge, downloadImage: mocks.downloadImage, Plots: { resize: mocks.resize } }
  return { default: api, ...api }
})

import CompareView from '../../src/views/compare'
import { api } from '../../src/api/client'
import {
  calibrationFigure, calibrationPoints, coverageError, has3d, modelFamily, relativeBandWidth, calibrationSummary,
} from '../../src/charts/compare/calibrationPoints'
import { makeForecast } from './fixtures'

const series = (model: string, point: number[], lo90: number[], hi90: number[]) => ({ model, train_end: '2024-01-01', dates: point.map((_, i) => `2024-02-0${i + 1}`), point, lo90, hi90, lo50: lo90, hi50: hi90 })

function forecastWithBands() {
  const fc = makeForecast([
    { model: 'mc:gbm', crps: 0.02, coverage90: 0.88, n_origins: 12, dm_pvalue: 0.01, beats_random_walk: true },
    { model: 'mc:garch', crps: 0.03, coverage90: 0.8, n_origins: 12 },
    { model: 'random_walk', crps: 0.04, coverage90: 0.95, n_origins: 12 },
  ]) as unknown as Record<string, unknown>
  fc.series = [
    series('mc:gbm', [100, 100], [90, 90], [110, 110]), // 0.2
    series('mc:garch', [100, 100], [80, 90], [120, 110]), // 0.4 and 0.2 -> 0.3
    series('random_walk', [100, 200], [95, 190], [105, 210]), // 0.1 and 0.1
  ]
  return fc as never
}

describe('calibration map maths', () => {
  it('modelFamily groups engines, strips the mc: prefix and falls back to Other', () => {
    expect(modelFamily('mc:gbm')).toBe('Diffusion and jumps')
    expect(modelFamily('heston')).toBe('Diffusion and jumps')
    expect(modelFamily('mc:egarch')).toBe('GARCH volatility')
    expect(modelFamily('mc:fhs')).toBe('Resampling')
    expect(modelFamily('mc:hmm')).toBe('Regime switching')
    expect(modelFamily('mc:nig')).toBe('Levy processes')
    expect(modelFamily('random_walk')).toBe('Baseline')
    expect(modelFamily('lightgbm')).toBe('Other')
  })
  it('coverageError is |coverage - 0.9|, null when missing', () => {
    expect(coverageError(0.88)).toBeCloseTo(0.02, 12)
    expect(coverageError(0.95)).toBeCloseTo(0.05, 12)
    expect(coverageError(0.9)).toBe(0)
    expect(coverageError(null)).toBeNull()
    expect(coverageError(NaN)).toBeNull()
  })
  it('relativeBandWidth is the mean of (hi - lo) / |point| over every point', () => {
    expect(relativeBandWidth([{ point: [100, 100], lo90: [90, 90], hi90: [110, 110] }])).toBeCloseTo(0.2, 12)
    expect(relativeBandWidth([{ point: [100, 100], lo90: [80, 90], hi90: [120, 110] }])).toBeCloseTo(0.3, 12)
    // two origins pooled: (0.2 + 0.2 + 0.4 + 0.2) / 4
    expect(relativeBandWidth([
      { point: [100, 100], lo90: [90, 90], hi90: [110, 110] },
      { point: [100, 100], lo90: [80, 90], hi90: [120, 110] },
    ])).toBeCloseTo(0.25, 12)
    expect(relativeBandWidth([])).toBeNull()
    expect(relativeBandWidth([{ point: [0], lo90: [-1], hi90: [1] }])).toBeNull() // a zero forecast has no relative width
  })
  it('calibrationPoints joins scores and series and drops models without CRPS or coverage', () => {
    const fc = forecastWithBands() as unknown as { scores: Record<string, unknown>[] }
    fc.scores.push({ model: 'broken', crps: null, coverage90: 0.9, n_origins: 1, pit_hist: [] })
    const pts = calibrationPoints(fc as never)
    expect(pts.map((p) => p.model)).toEqual(['mc:gbm', 'mc:garch', 'random_walk'])
    expect(pts[0]).toMatchObject({ family: 'Diffusion and jumps', crps: 0.02, coverage: 0.88, nOrigins: 12 })
    expect(pts[0].covErr).toBeCloseTo(0.02, 12)
    expect(pts[0].bandWidth).toBeCloseTo(0.2, 12)
    expect(pts[1].bandWidth).toBeCloseTo(0.3, 12)
    expect(pts[2].bandWidth).toBeCloseTo(0.1, 12)
    expect(has3d(pts)).toBe(true)
    expect(has3d(calibrationPoints(makeForecast([{ model: 'mc:gbm' }, { model: 'mc:garch' }]))) ).toBe(false) // no series
    expect(calibrationSummary(pts)).toContain('Lowest Continuous Ranked Probability Score 0.0200 (Monte Carlo Geometric Brownian Motion)')
  })
  it('3D figure: one labelled scatter3d trace per family with CRPS, coverage error and band width in percent', () => {
    const pts = calibrationPoints(forecastWithBands())
    const f = calibrationFigure(pts, { mode: '3d', webgl: true })!
    expect(f.data.every((d) => d.type === 'scatter3d')).toBe(true)
    expect(f.data.map((d) => d.name)).toEqual(['Baseline', 'Diffusion and jumps', 'GARCH volatility'])
    const gbm = f.data.find((d) => d.name === 'Diffusion and jumps')
    expect(gbm.text).toEqual(['Monte Carlo Geometric Brownian Motion'])
    expect(gbm.x[0]).toBe(0.02)
    expect(gbm.y[0]).toBeCloseTo(2, 9) // 0.02 -> 2 percentage points
    expect(gbm.z[0]).toBeCloseTo(20, 9) // 0.2 -> 20 %
    expect(new Set(f.data.map((d) => d.marker.color)).size).toBe(3) // one colour per family
    expect(f.layout.scene.xaxis.title.text).toMatch(/Probability Score/)
    expect(f.layout.scene.zaxis.title.text).toMatch(/band width/)
  })
  it('falls back to the 2D scatter without WebGL or without band widths, sizing markers by band width', () => {
    const pts = calibrationPoints(forecastWithBands())
    const f2 = calibrationFigure(pts, { mode: '3d', webgl: false })!
    expect(f2.data.every((d) => d.type === 'scatter')).toBe(true)
    const sizes = f2.data.flatMap((d) => d.marker.size as number[])
    expect(Math.max(...sizes)).toBeCloseTo(32, 9) // widest band (0.3) gets the biggest marker: 10 + 22
    expect(calibrationFigure(pts.map((p) => ({ ...p, bandWidth: null })), { mode: '3d', webgl: true })!.data.every((d) => d.type === 'scatter')).toBe(true)
    expect(calibrationFigure([], { mode: '2d', webgl: true })).toBeNull()
  })
})

describe('Engine Compare calibration 3D toggle', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockClear())
    vi.spyOn(api, 'engines').mockResolvedValue([
      { name: 'gbm', available: true, multi_asset: false, description: 'x', param_keys: [], supports_antithetic: true, supports_qmc: true },
      { name: 'garch', available: true, multi_asset: false, description: 'x', param_keys: [], supports_antithetic: true, supports_qmc: false },
    ] as never)
    vi.spyOn(api, 'forecastEstimate').mockResolvedValue({ est_seconds: 1 })
    vi.spyOn(api, 'forecast').mockResolvedValue(forecastWithBands())
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('switches to a 3D scatter when WebGL exists, and shows the camera reset button', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({})) as unknown as HTMLCanvasElement['getContext'])
    render(<CompareView />)
    await screen.findByLabelText('Geometric Brownian Motion')
    fireEvent.click(screen.getByText('Run calibration'))
    await screen.findByTestId('calibration-map')
    const lastTypes = () => {
      const c = mocks.react.mock.calls as unknown as unknown[][]
      return ((c[c.length - 1]?.[1] ?? []) as { type: string }[]).map((d) => d.type)
    }
    await waitFor(() => expect(lastTypes()[0]).toBe('scatter'))
    expect(screen.queryByRole('button', { name: 'Reset camera' })).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: '3D scatter' }))
    await waitFor(() => expect(lastTypes()[0]).toBe('scatter3d'))
    expect(screen.getByRole('button', { name: 'Reset camera' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /3D scatter of models/ })).toBeInTheDocument()
  })

  it('disables 3D without WebGL and keeps the 2D map', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => null) as unknown as HTMLCanvasElement['getContext'])
    render(<CompareView />)
    await screen.findByLabelText('Geometric Brownian Motion')
    fireEvent.click(screen.getByText('Run calibration'))
    await screen.findByTestId('calibration-map')
    expect(screen.getByRole('radio', { name: '3D scatter' })).toBeDisabled()
    expect(screen.getByRole('img', { name: /2D scatter of models/ })).toBeInTheDocument()
  })
})
