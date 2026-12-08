import { beforeEach, describe, expect, test } from 'vitest'
import { initialSimState, useSimStore } from '../../src/state/simStore'
import { applySimQuery, decodeSimQuery, encodeSimQuery, replaceSimQuery, shareUrl, simQueryFromHash } from '../../src/state/urlState'

beforeEach(() => {
  useSimStore.setState({ ...initialSimState })
  window.location.hash = '#/simulate'
})

const ENG = ['gbm', 'merton', 'heston', 'garch', 'gjr_garch', 'egarch', 'bootstrap_iid', 'bootstrap_block', 'fhs', 'hmm', 'copula', 'vg', 'nig'] as const
const SRC = ['auto', 'yfinance', 'twelvedata', 'ccxt', 'sample'] as const
const SYMS = ['SPY', 'QQQ', 'AAPL', 'BRK.B', '^GSPC', 'EURUSD=X', 'BTC-USD', 'BTC/USD', 'IWM', 'TLT', 'GLD']

/** Small seeded generator (mulberry32). */
function rng(seed: number) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('encode and decode', () => {
  test('default state is the empty query', () => {
    expect(encodeSimQuery(useSimStore.getState())).toBe('')
  })

  test('fixed key order, only non default values', () => {
    const st = useSimStore.getState()
    st.setSymbol('QQQ')
    st.setEngine('heston')
    st.setHorizon(504)
    st.setNPaths(25000)
    st.setSeed(7)
    st.setSource('yfinance')
    st.setStart('2016-01-01')
    st.setEnd('2026-01-01')
    st.setTarget(450.5)
    st.setStop(380)
    st.setAntithetic(true)
    st.setOverride('kappa', 3.5)
    st.setViewMode('hist')
    st.setPercentile(95)
    expect(encodeSimQuery(useSimStore.getState())).toBe(
      's=QQQ&e=heston&h=504&n=25000&seed=7&src=yfinance&from=2016-01-01&to=2026-01-01&tgt=450.5&stp=380&anti=1&p.kappa=3.5&v=hist&pct=95',
    )
  })

  test('copula settings only with the copula engine', () => {
    const st = useSimStore.getState()
    st.setEngine('copula')
    st.addCopulaSymbol('qqq')
    st.addCopulaSymbol('IWM')
    st.setCopulaFamily('student_t')
    expect(encodeSimQuery(useSimStore.getState())).toBe('e=copula&cs=QQQ,IWM&cf=student_t')
    st.setEngine('gbm')
    expect(encodeSimQuery(useSimStore.getState())).toBe('')
  })

  test('symbols with special characters are encoded and decoded', () => {
    useSimStore.getState().setSymbol('^GSPC')
    const q = encodeSimQuery(useSimStore.getState())
    expect(decodeSimQuery(q).patch.symbol).toBe('^GSPC')
    expect(decodeSimQuery('s=eurusd%3Dx').patch.symbol).toBe('EURUSD=X')
  })

  test('decode is pure and ignores unknown keys', () => {
    const before = JSON.stringify(useSimStore.getState().toRequest())
    expect(decodeSimQuery('zzz=1&foo=bar&h=10')).toEqual({ patch: { horizon: 10 }, run: false, rejected: [] })
    expect(JSON.stringify(useSimStore.getState().toRequest())).toBe(before)
  })

  test('run flag', () => {
    expect(decodeSimQuery('run=1').run).toBe(true)
    expect(decodeSimQuery('run=2')).toMatchObject({ run: false, rejected: ['run'] })
  })
})

describe('rejection', () => {
  const rej = (q: string) => decodeSimQuery(q).rejected
  test.each([
    ['s=', 's'], ['s=A%20B', 's'], ['s=ABCDEFGHIJKLMNOPQRSTU', 's'], ['s=AB%5CCD', 's'], ['s=%3Cscript%3E', 's'],
    ['e=nope', 'e'], ['e=GBM', 'e'],
    ['h=0', 'h'], ['h=2521', 'h'], ['h=1.5', 'h'], ['h=abc', 'h'], ['h=-3', 'h'], ['h=1e2', 'h'],
    ['n=999', 'n'], ['n=100001', 'n'], ['n=', 'n'],
    ['seed=-1', 'seed'], ['seed=9007199254740992', 'seed'], ['seed=1.5', 'seed'],
    ['src=bloomberg', 'src'],
    ['from=2024-13-01', 'from'], ['from=2024-02-30', 'from'], ['from=24-01-01', 'from'], ['to=2024/01/01', 'to'],
    ['tgt=0', 'tgt'], ['tgt=-5', 'tgt'], ['tgt=NaN', 'tgt'], ['tgt=Infinity', 'tgt'], ['stp=abc', 'stp'], ['stp=0x10', 'stp'],
    ['anti=0', 'anti'], ['qmc=true', 'qmc'],
    ['cs=QQQ', 'cs'], ['cf=gaussian', 'cf'], ['e=gbm&cs=QQQ', 'cs'], ['e=copula&cf=laplace', 'cf'],
    ['p.mu=abc', 'p.mu'], ['p.MU=1', 'p.MU'], ['p.mu1=1', 'p.mu1'], [`p.${'a'.repeat(25)}=1`, `p.${'a'.repeat(25)}`], ['p.mu=Infinity', 'p.mu'],
    ['v=3d', 'v'], ['pct=0', 'pct'], ['pct=100', 'pct'], ['pct=50.5', 'pct'],
  ])('%s rejects %s and leaves it out of the patch', (q, key) => {
    const d = decodeSimQuery(q)
    expect(d.rejected).toContain(key)
    expect(JSON.stringify(d.patch)).not.toContain('NaN')
    expect(d.patch.overrides).toBeUndefined()
    expect(d.patch.symbol ?? d.patch.horizon ?? d.patch.n_paths ?? d.patch.seed ?? d.patch.start ?? d.patch.end ?? d.patch.target ?? d.patch.stop ?? d.patch.viewMode ?? d.patch.percentile ?? d.patch.copulaSymbols ?? d.patch.copulaFamily ?? d.patch.source).toBeUndefined()
  })

  test('anti and qmc together: qmc wins and anti is rejected', () => {
    const d = decodeSimQuery('anti=1&qmc=1')
    expect(d.patch).toEqual({ qmc: true })
    expect(d.rejected).toEqual(['anti'])
    applySimQuery('anti=1&qmc=1')
    expect(useSimStore.getState()).toMatchObject({ qmc: true, antithetic: false })
  })

  test('copula rules: only with e=copula, at most 9, no duplicates, no primary', () => {
    expect(decodeSimQuery('e=copula&cs=QQQ,IWM').patch.copulaSymbols).toEqual(['QQQ', 'IWM'])
    expect(rej('e=copula&cs=QQQ,QQQ')).toEqual(['cs'])
    expect(rej('e=copula&cs=SPY')).toEqual(['cs'])
    expect(rej('e=copula&s=QQQ&cs=QQQ')).toEqual(['cs'])
    const ten = 'A,B,C,D,E,F,G,H,I,J'
    expect(rej(`e=copula&cs=${ten}`)).toEqual(['cs'])
    expect(decodeSimQuery(`e=copula&cs=${ten.split(',').slice(0, 9).join(',')}`).patch.copulaSymbols).toHaveLength(9)
    expect(rej('e=copula&cs=QQQ,%20,IWM')).toEqual(['cs'])
  })

  test('valid keys survive next to invalid ones', () => {
    const d = decodeSimQuery('h=99999&n=5000&seed=3')
    expect(d.patch).toEqual({ n_paths: 5000, seed: 3 })
    expect(d.rejected).toEqual(['h'])
  })

  test('bad values never change the store', () => {
    const before = JSON.stringify(useSimStore.getState().toRequest())
    const r = applySimQuery('h=0&n=1&e=zzz&s=%3Cb%3E&tgt=-1')
    expect(r.applied).toBe(false)
    expect(r.rejected).toHaveLength(5)
    expect(JSON.stringify(useSimStore.getState().toRequest())).toBe(before)
  })
})

describe('apply', () => {
  test('order: engine change before overrides, symbol before copula', () => {
    const r = applySimQuery('p.mu=0.0004&e=gbm&s=QQQ&p.sigma=0.01&anti=1&run=1')
    expect(r).toEqual({ applied: true, run: true, rejected: [] })
    expect(useSimStore.getState().toRequest()).toMatchObject({ data: { symbol: 'QQQ' }, antithetic: true, engine_params: { mu: 0.0004, sigma: 0.01 } })
  })

  test('copula and view', () => {
    applySimQuery('e=copula&cs=QQQ,IWM&cf=student_t&v=hist&pct=95&h=21&n=1000&seed=0')
    expect(useSimStore.getState().toRequest()).toMatchObject({ engine: 'copula', copula_symbols: ['QQQ', 'IWM'], copula_family: 'student_t', horizon_days: 21, n_paths: 1000, seed: 0 })
    expect(useSimStore.getState()).toMatchObject({ viewMode: 'hist', percentile: 95 })
  })

  test('empty query applies nothing', () => {
    expect(applySimQuery('')).toEqual({ applied: false, run: false, rejected: [] })
  })

  test('round trip: 250 random valid states', () => {
    const rand = rng(14)
    const pick = <T,>(a: readonly T[]): T => a[Math.floor(rand() * a.length)]
    const maybe = <T,>(f: () => T): T | null => (rand() < 0.5 ? f() : null)
    const date = () => `20${10 + Math.floor(rand() * 15)}-${String(1 + Math.floor(rand() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rand() * 28)).padStart(2, '0')}`
    for (let i = 0; i < 250; i++) {
      useSimStore.setState({ ...initialSimState })
      const st = useSimStore.getState()
      const engine = pick(ENG)
      const symbol = pick(SYMS)
      st.setSymbol(symbol)
      st.setEngine(engine)
      st.setSource(pick(SRC))
      st.setStart(maybe(date))
      st.setEnd(maybe(date))
      st.setHorizon(1 + Math.floor(rand() * 2520))
      st.setNPaths(1000 + Math.floor(rand() * 99000))
      st.setSeed(Math.floor(rand() * 1e9))
      const v = rand()
      if (v < 0.25) st.setAntithetic(true)
      else if (v < 0.5) st.setQmc(true)
      st.setTarget(maybe(() => Math.round(rand() * 1e5) / 100 + 0.01))
      st.setStop(maybe(() => rand() * 500 + 1e-6))
      if (engine === 'copula') {
        const extra = SYMS.filter((x) => x !== symbol)
        for (let k = Math.floor(rand() * 5); k > 0; k--) st.addCopulaSymbol(pick(extra))
        st.setCopulaFamily(pick(['gaussian', 'student_t'] as const))
      }
      for (let k = Math.floor(rand() * 3); k > 0; k--) st.setOverride(pick(['mu', 'sigma', 'kappa', 'jump_lambda']), (rand() - 0.5) * 0.1)
      st.setViewMode(pick(['fan', 'paths', 'hist'] as const))
      st.setPercentile(1 + Math.floor(rand() * 99))
      const s = useSimStore.getState()
      const want = { req: s.toRequest(), ui: [s.viewMode, s.percentile] }
      const q = encodeSimQuery(s)
      useSimStore.setState({ ...initialSimState })
      const r = applySimQuery(q)
      expect(r.rejected).toEqual([])
      const n = useSimStore.getState()
      expect(n.toRequest(), q).toEqual(want.req)
      expect([n.viewMode, n.percentile]).toEqual(want.ui)
      expect(encodeSimQuery(n)).toBe(q)
    }
  })
})

describe('hash helpers', () => {
  test('simQueryFromHash', () => {
    expect(simQueryFromHash('#/simulate?h=10&n=2000')).toBe('h=10&n=2000')
    expect(simQueryFromHash('#/simulate')).toBe('')
    expect(simQueryFromHash('#/simulate?a=b?c')).toBe('a=b?c')
  })

  test('shareUrl', () => {
    expect(shareUrl()).toBe(`${window.location.origin}${window.location.pathname}#/simulate`)
    useSimStore.getState().setHorizon(21)
    expect(shareUrl()).toBe(`${window.location.origin}${window.location.pathname}#/simulate?h=21`)
  })

  test('replaceSimQuery writes the hash without hashchange, drops run, keeps palette', async () => {
    window.location.hash = '#/simulate?run=1&palette=linen'
    await new Promise((r) => setTimeout(r, 30))
    let fired = 0
    const h = () => fired++
    window.addEventListener('hashchange', h)
    useSimStore.getState().setHorizon(21)
    replaceSimQuery()
    await new Promise((r) => setTimeout(r, 30))
    expect(window.location.hash).toBe('#/simulate?h=21&palette=linen')
    useSimStore.getState().reset()
    replaceSimQuery()
    await new Promise((r) => setTimeout(r, 30))
    expect(window.location.hash).toBe('#/simulate?palette=linen')
    expect(fired).toBe(0)
    window.removeEventListener('hashchange', h)
  })

  test('replaceSimQuery is a no op off the simulator', async () => {
    window.location.hash = '#/home'
    await new Promise((r) => setTimeout(r, 30))
    useSimStore.getState().setHorizon(21)
    replaceSimQuery()
    expect(window.location.hash).toBe('#/home')
  })
})
