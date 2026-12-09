import { beforeEach, describe, expect, test, vi } from 'vitest'
import { fixture } from '../sim/helpers'
import { compareOverlay, MAX_SCENARIOS, SCENARIO_KEY, useScenarioStore } from '../../src/state/scenarios'

const st = () => useScenarioStore.getState()
beforeEach(() => {
  vi.restoreAllMocks()
  window.localStorage.removeItem(SCENARIO_KEY)
  useScenarioStore.setState({ items: [], compareId: null, persisted: true })
})

describe('scenario store', () => {
  test('save copies data from the result only', () => {
    const r = fixture({ S0: 100, run_id: 'r1' })
    const sc = st().save(r, 'h=21')
    expect(sc).toMatchObject({ runId: 'r1', symbol: 'SPY', engine: 'gbm', S0: 100, horizon: r.horizon_days, nPaths: r.n_paths, query: 'h=21', label: 'Scenario 1' })
    expect(sc.quantiles.p50).toEqual(r.quantiles.p50)
    expect(sc.quantiles.p50).not.toBe(r.quantiles.p50)
    expect(sc.stats).toEqual({ p_up: r.stats.p_up, var95: r.stats.var95, median_terminal: r.stats.median_terminal })
    expect(Object.keys(sc.quantiles).sort()).toEqual(['p05', 'p25', 'p50', 'p75', 'p95'])
    expect(sc.futureDates).toEqual(r.future_dates)
    expect(sc.futureDates).not.toBe(r.future_dates)
  })

  test('persists v1 to localStorage', () => {
    st().save(fixture({ run_id: 'a' }), '', 'First')
    const raw = JSON.parse(window.localStorage.getItem(SCENARIO_KEY) as string)
    expect(raw.v).toBe(1)
    expect(raw.items).toHaveLength(1)
    expect(raw.items[0].label).toBe('First')
    expect(st().persisted).toBe(true)
  })

  test('the oldest goes when full', () => {
    const ids: string[] = []
    for (let i = 0; i < MAX_SCENARIOS + 2; i++) ids.push(st().save(fixture({ run_id: `r${i}` }), '').id)
    expect(st().items).toHaveLength(MAX_SCENARIOS)
    expect(st().items.map((x) => x.id)).toEqual(ids.slice(-MAX_SCENARIOS))
    expect(st().items.map((x) => x.label)).toEqual(['Scenario 3', 'Scenario 4', 'Scenario 5'])
  })

  test('evicting the compared scenario clears compareId', () => {
    const first = st().save(fixture(), '')
    st().setCompareId(first.id)
    for (let i = 0; i < MAX_SCENARIOS; i++) st().save(fixture(), '')
    expect(st().compareId).toBeNull()
  })

  test('remove, rename, setCompareId, clear', () => {
    const a = st().save(fixture(), '')
    const b = st().save(fixture(), '')
    st().setCompareId(b.id)
    expect(st().compareId).toBe(b.id)
    st().setCompareId('missing')
    expect(st().compareId).toBeNull()
    st().rename(a.id, '  Renamed ')
    expect(st().items[0].label).toBe('Renamed')
    st().rename(a.id, '   ')
    expect(st().items[0].label).toBe('Renamed')
    st().setCompareId(b.id)
    st().remove(b.id)
    expect(st().items).toHaveLength(1)
    expect(st().compareId).toBeNull()
    st().clear()
    expect(st().items).toEqual([])
    expect(JSON.parse(window.localStorage.getItem(SCENARIO_KEY) as string).items).toEqual([])
  })

  test('a storage quota error keeps the item in memory and sets persisted false', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    const sc = st().save(fixture(), '')
    expect(st().items).toEqual([sc])
    expect(st().persisted).toBe(false)
    spy.mockRestore()
    st().save(fixture(), '')
    expect(st().persisted).toBe(true)
  })
})

describe('compareOverlay', () => {
  const sc = () => st().save(fixture({ S0: 100 }), '', 'Base')

  test('same symbol and start price: as saved', () => {
    const s = sc()
    const o = compareOverlay(s, { S0: 100, symbol: 'spy' })
    expect(o).toMatchObject({ label: 'Base', scaled: false })
    expect(o?.p50).toEqual(s.quantiles.p50)
  })

  test('different start price scales every value and flags it', () => {
    const s = sc()
    const o = compareOverlay(s, { S0: 150, symbol: 'SPY' })
    expect(o?.scaled).toBe(true)
    expect(o?.p05).toEqual(s.quantiles.p05.map((v) => v * 1.5))
    expect(o?.p95).toEqual(s.quantiles.p95.map((v) => v * 1.5))
    expect(o?.futureDates).toEqual(s.futureDates)
  })

  test('a different symbol gives null', () => {
    expect(compareOverlay(sc(), { S0: 100, symbol: 'QQQ' })).toBeNull()
  })
})
