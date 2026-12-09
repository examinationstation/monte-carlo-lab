import { beforeEach, describe, expect, test, vi } from 'vitest'
import { decodeSimQuery, encodeSimQuery } from '../../src/state/urlState'
import { initialSimState, useSimStore } from '../../src/state/simStore'
import { activePreset, applyPreset, presetAvailable } from '../../src/state/presets'
import { compareOverlay, MAX_SCENARIOS, SCENARIO_KEY, useScenarioStore, type Scenario } from '../../src/state/scenarios'
import { fixture } from '../sim/helpers'

describe('url state', () => {
  test('garbage input is rejected per key and never throws', () => {
    const q = 'h=abc&n=1e9&s=%%%25&seed=-1&src=nope&tgt=-5&run=2&pct=0&v=map&anti=2&qmc=0'
    expect(() => decodeSimQuery(q)).not.toThrow()
    const { patch, rejected } = decodeSimQuery(q)
    expect(patch.horizon).toBeUndefined()
    expect(patch.n_paths).toBeUndefined()
    expect(rejected).toEqual(expect.arrayContaining(['h', 'n', 'seed', 'src', 'tgt', 'run', 'pct', 'v', 'anti', 'qmc']))
  })

  test('very long values are rejected, not truncated into a value', () => {
    const { patch, rejected } = decodeSimQuery(`s=${'A'.repeat(10_000)}&p.${'a'.repeat(100)}=1`)
    expect(patch.symbol).toBeUndefined()
    expect(rejected).toEqual(expect.arrayContaining(['s', `p.${'a'.repeat(100)}`]))
  })

  test('unicode symbols are rejected (only ASCII tickers pass)', () => {
    const { patch, rejected } = decodeSimQuery('s=%C3%84%C3%96')
    expect(patch.symbol).toBeUndefined()
    expect(rejected).toEqual(['s'])
  })

  test('duplicated keys: the first value wins', () => {
    expect(decodeSimQuery('h=21&h=50').patch.horizon).toBe(21)
    expect(decodeSimQuery('p.mu=0.1&p.mu=0.9').patch.overrides).toEqual({ mu: 0.1 })
  })

  test('seed beyond the safe integer range is rejected; unknown keys are ignored', () => {
    const { patch, rejected } = decodeSimQuery(`seed=${Number.MAX_SAFE_INTEGER + 1}&zzz=1`)
    expect(patch.seed).toBeUndefined()
    expect(rejected).toEqual(['seed'])
  })

  test('the default state encodes to an empty query and decodes back', () => {
    const s = { ...initialSimState }
    expect(encodeSimQuery(s as never)).toBe('')
    expect(decodeSimQuery('').patch).toEqual({})
  })

  test('copula symbols that equal the primary symbol are rejected', () => {
    const { rejected } = decodeSimQuery('e=copula&s=SPY&cs=SPY,QQQ')
    expect(rejected).toContain('cs')
  })
})

const st = () => useSimStore.getState()

describe('presets', () => {
  beforeEach(() => {
    st().resetOverride('mu')
    st().resetOverride('sigma')
    st().setHorizon(252)
  })

  test('no mu or sigma parameter in the engine: preset unavailable with a reason', () => {
    expect(presetAvailable(undefined, undefined).ok).toBe(false)
    expect(presetAvailable(['kappa'], { mu: 1, sigma: 1 }).ok).toBe(false)
  })

  test('fit missing or NaN gives the "Run once" reason', () => {
    expect(presetAvailable(['mu', 'sigma'], undefined)).toEqual({ ok: false, reason: 'Run once to fit the model' })
    expect(presetAvailable(['mu', 'sigma'], { mu: 0.001, sigma: NaN }).ok).toBe(false)
  })

  test('a zero fitted volatility is a valid fit: presets apply and become a flat-volatility override', () => {
    expect(presetAvailable(['mu', 'sigma'], { mu: 0.001, sigma: 0 }).ok).toBe(true)
    applyPreset('conservative', { mu: 0.001, sigma: 0 })
    expect(st().overrides.sigma).toBe(0)
    expect(st().overrides.mu).toBeCloseTo(0.0005)
    expect(activePreset(st(), { mu: 0.001, sigma: 0 })).toBe('conservative')
  })

  test('balanced with no fit is still recognised; other presets need a fit', () => {
    expect(activePreset(st(), undefined)).toBe('balanced')
    applyPreset('aggressive', { mu: 0.001, sigma: 0.01 })
    expect(activePreset(st(), undefined)).toBeNull()
  })

  test('applyPreset never touches seed or symbol', () => {
    const seed = st().seed
    const symbol = st().symbol
    applyPreset('aggressive', { mu: 0.001, sigma: 0.01 })
    expect(st().seed).toBe(seed)
    expect(st().symbol).toBe(symbol)
  })
})

describe('scenarios', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    window.localStorage.removeItem(SCENARIO_KEY)
    useScenarioStore.setState({ items: [], compareId: null, persisted: true })
  })

  test('corrupt localStorage loads as an empty list, not a crash', async () => {
    window.localStorage.setItem(SCENARIO_KEY, '{not json')
    vi.resetModules()
    const mod = await import('../../src/state/scenarios')
    expect(mod.useScenarioStore.getState().items).toEqual([])
  })

  test('wrong version or wrong shape is ignored', async () => {
    window.localStorage.setItem(SCENARIO_KEY, JSON.stringify({ v: 2, items: [] }))
    vi.resetModules()
    expect((await import('../../src/state/scenarios')).useScenarioStore.getState().items).toEqual([])
    window.localStorage.setItem(SCENARIO_KEY, JSON.stringify({ v: 1, items: [{ id: 'x' }, null, 3] }))
    vi.resetModules()
    expect((await import('../../src/state/scenarios')).useScenarioStore.getState().items).toEqual([])
  })

  test('more than three stored scenarios load only the newest three', async () => {
    const one = useScenarioStore.getState().save(fixture(), '', 'Base')
    const items = [0, 1, 2, 3, 4].map((i) => ({ ...one, id: `id${i}`, label: `S${i}` }))
    window.localStorage.setItem(SCENARIO_KEY, JSON.stringify({ v: 1, items }))
    vi.resetModules()
    const loaded = (await import('../../src/state/scenarios')).useScenarioStore.getState().items
    expect(loaded.map((x) => x.label)).toEqual(['S2', 'S3', 'S4'])
    expect(MAX_SCENARIOS).toBe(3)
  })

  test('a storage write failure keeps items in memory and flags persisted false', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    useScenarioStore.getState().save(fixture(), '')
    expect(useScenarioStore.getState().items).toHaveLength(1)
    expect(useScenarioStore.getState().persisted).toBe(false)
  })

  test('compareOverlay: a different symbol gives null; a zero start price gives null', () => {
    const sc = useScenarioStore.getState().save(fixture({ S0: 100 }), '')
    expect(compareOverlay(sc, { S0: 100, symbol: 'QQQ' })).toBeNull()
    expect(compareOverlay(sc, { S0: NaN, symbol: 'SPY' })).toBeNull()
    const zero = { ...sc, S0: 0 } as Scenario
    expect(compareOverlay(zero, { S0: 100, symbol: 'SPY' })).toBeNull()
  })

  test('compareOverlay scales a different start price of the same symbol and says so', () => {
    const sc = useScenarioStore.getState().save(fixture({ S0: 100 }), '')
    const o = compareOverlay(sc, { S0: 200, symbol: 'spy' })!
    expect(o.scaled).toBe(true)
    expect(o.p50[0]).toBeCloseTo(sc.quantiles.p50[0] * 2)
  })
})
