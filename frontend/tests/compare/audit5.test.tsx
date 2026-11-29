import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('plotly.js-dist-min', () => {
  const api = { react: vi.fn(() => Promise.resolve()), purge: vi.fn(), downloadImage: vi.fn(() => Promise.resolve('')), Plots: { resize: vi.fn() } }
  return { default: api, ...api }
})

import { api, type SimRequest } from '../../src/api/client'
import { calOriginOf, runOriginOf, simulateAuto } from '../../src/views/compare'
import { annualisedVol } from '../../src/charts/compare/metrics'
import { makeForecast, makeSim } from './fixtures'

afterEach(() => vi.restoreAllMocks())

describe('A5-5 captions come from the run', () => {
  it('runOriginOf reads symbol, paths and horizon from the result, not the form', () => {
    const o = runOriginOf([makeSim({ n_paths: 1000, horizon_days: 2 }, 'gbm')], { symbol: 'BTC/USD', nPaths: 99, horizon: 7 })
    expect(o.symbol).toBe('SPY')
    expect(o.runLabel).toContain('1,000 paths')
    expect(o.runLabel).toContain('2 days')
  })
  it('calOriginOf reads symbol and engines from the forecast', () => {
    const fc = { ...makeForecast([{ model: 'random_walk' }]), request: { engines: ['gbm'] }, data: { symbol: 'SPY' } } as never
    const o = calOriginOf(fc, { symbol: 'BTC/USD', engines: ['garch'] })
    expect(o.symbol).toBe('SPY')
    expect(o.runLabel).not.toContain('GARCH')
  })
})

describe('A5-9 Compare uses the background path when the estimate says so', () => {
  it('big estimate goes to simulateBackground and polls the run', async () => {
    const req = { data: { symbol: 'SPY' }, engine: 'heston', horizon_days: 2520, n_paths: 19000, seed: 1 } as SimRequest
    vi.spyOn(api, 'simulateEstimate').mockResolvedValue({ est_seconds: 40, cells: 4.7e7 } as never)
    const sync = vi.spyOn(api, 'simulate').mockRejectedValue(new Error('no sync'))
    const bg = vi.spyOn(api, 'simulateBackground').mockResolvedValue({ run_id: 'b1' } as never)
    vi.spyOn(api, 'run').mockResolvedValue(makeSim({}, 'heston') as never)
    const r = await simulateAuto(req)
    expect(r.engine).toBe('heston')
    expect(bg).toHaveBeenCalledTimes(1)
    expect(sync).not.toHaveBeenCalled()
  }, 10000)
  it('small runs stay on the sync endpoint', async () => {
    const req = { data: { symbol: 'SPY' }, engine: 'gbm', horizon_days: 63, n_paths: 5000, seed: 1 } as SimRequest
    const sync = vi.spyOn(api, 'simulate').mockResolvedValue(makeSim({}, 'gbm'))
    await simulateAuto(req)
    expect(sync).toHaveBeenCalledWith(req, undefined)
  })
})

describe('A5-11 annualised volatility uses the run periods per year', () => {
  it('scales by the periods_per_year the run reports', () => {
    const paths = [[100, 110, 99, 105]]
    const a = annualisedVol(makeSim({ display_paths: paths, data: { symbol: 'X', asset_class: 'equity', periods_per_year: 100 } }))!
    const b = annualisedVol(makeSim({ display_paths: paths, data: { symbol: 'X', asset_class: 'equity', periods_per_year: 400 } }))!
    expect(b / a).toBeCloseTo(2, 6)
  })
})
