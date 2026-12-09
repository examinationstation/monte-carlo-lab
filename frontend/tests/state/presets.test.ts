import { beforeEach, describe, expect, test } from 'vitest'
import { activePreset, applyPreset, presetAvailable, PRESETS } from '../../src/state/presets'
import { initialSimState, useSimStore } from '../../src/state/simStore'

const FIT = { mu: 0.0004, sigma: 0.012 }
beforeEach(() => useSimStore.setState({ ...initialSimState }))
const st = () => useSimStore.getState()

describe('presets', () => {
  test('definitions', () => {
    expect(PRESETS.map((p) => p.id)).toEqual(['conservative', 'balanced', 'aggressive'])
  })

  test('presetAvailable reasons', () => {
    expect(presetAvailable(['mu', 'sigma'], { mu: 0.1, sigma: 0.2 })).toEqual({ ok: true })
    expect(presetAvailable(['mu', 'sigma'], undefined)).toEqual({ ok: false, reason: 'Run once to fit the model' })
    expect(presetAvailable(['mu', 'sigma'], { mu: NaN, sigma: 0.2 }).reason).toBe('Run once to fit the model')
    expect(presetAvailable(['kappa'], { mu: 0.1, sigma: 0.2 }).reason).toBe('This model has no drift or volatility setting')
    expect(presetAvailable(undefined, undefined).reason).toBe('This model has no drift or volatility setting')
    expect(presetAvailable(['mu'], { mu: 1, sigma: 1 }).ok).toBe(false)
  })

  test('conservative sets half drift and 1.25 x volatility in daily units', () => {
    applyPreset('conservative', FIT)
    expect(st().overrides.mu).toBeCloseTo(0.0002, 15)
    expect(st().overrides.sigma).toBeCloseTo(0.015, 15)
    expect(st().horizon).toBe(252)
  })

  test('aggressive sets 1.5 x drift and clears sigma', () => {
    st().setOverride('sigma', 0.5)
    applyPreset('aggressive', FIT)
    expect(st().overrides.mu).toBeCloseTo(0.0006, 15)
    expect('sigma' in st().overrides).toBe(false)
  })

  test('balanced clears mu and sigma but keeps other overrides, and sets the horizon', () => {
    st().setOverride('mu', 1)
    st().setOverride('sigma', 1)
    st().setOverride('kappa', 3)
    st().setHorizon(30)
    applyPreset('balanced', FIT)
    expect(st().overrides).toEqual({ kappa: 3 })
    expect(st().horizon).toBe(252)
  })

  test('never touches seed, paths, symbol', () => {
    st().setSeed(9)
    st().setNPaths(2000)
    st().setSymbol('QQQ')
    applyPreset('conservative', FIT)
    expect(st()).toMatchObject({ seed: 9, n_paths: 2000, symbol: 'QQQ' })
  })

  test('activePreset round trips and tolerates float noise', () => {
    expect(activePreset(st(), FIT)).toBe('balanced')
    for (const p of PRESETS) {
      applyPreset(p.id, FIT)
      expect(activePreset(st(), FIT)).toBe(p.id)
    }
    useSimStore.setState({ overrides: { mu: FIT.mu * 0.5 * (1 + 1e-14), sigma: FIT.sigma * 1.25 } })
    expect(activePreset(st(), FIT)).toBe('conservative')
  })

  test('activePreset is null for edited values, other horizons, or no fit', () => {
    useSimStore.setState({ overrides: { mu: FIT.mu * 0.5 * 1.001, sigma: FIT.sigma * 1.25 } })
    expect(activePreset(st(), FIT)).toBeNull()
    applyPreset('balanced', FIT)
    st().setHorizon(100)
    expect(activePreset(st(), FIT)).toBeNull()
    st().setHorizon(252)
    applyPreset('aggressive', FIT)
    expect(activePreset(st(), undefined)).toBeNull()
    useSimStore.setState({ overrides: {} })
    expect(activePreset(st(), undefined)).toBe('balanced')
  })

  test('presets leave the request shape intact', () => {
    applyPreset('aggressive', FIT)
    const req = st().toRequest()
    expect(req.engine_params?.mu).toBeCloseTo(0.0006, 12)
    expect(Object.keys(req).sort()).toEqual(['antithetic', 'data', 'display_paths', 'engine', 'engine_params', 'horizon_days', 'n_paths', 'qmc', 'seed'])
  })
})
