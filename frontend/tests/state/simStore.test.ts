import { beforeEach, describe, expect, test } from 'vitest'
import { initialSimState, useSimStore } from '../../src/state/simStore'

/** toRequest() of the default state, copied from ui.requests[0].request_body of docs/verify/wave13-baseline.json. */
const BASELINE = { antithetic: false, data: { source: 'auto', symbol: 'SPY' }, display_paths: 300, engine: 'gbm', horizon_days: 252, n_paths: 10000, qmc: false, seed: 42 }

beforeEach(() => useSimStore.setState({ ...initialSimState }))

describe('simStore Wave 14 UI fields', () => {
  test('toRequest of the initial state equals the Wave 13 baseline', () => {
    expect(useSimStore.getState().toRequest()).toEqual(BASELINE)
  })

  test('UI fields never reach the request', () => {
    const before = JSON.stringify(useSimStore.getState().toRequest())
    const st = useSimStore.getState()
    st.setSelectedRange({ lo: 1, hi: 2, bin: 0, last: false })
    st.setCompareOn(true)
    st.setViewMode('hist')
    expect(JSON.stringify(useSimStore.getState().toRequest())).toBe(before)
  })

  test('defaults and setters', () => {
    expect(useSimStore.getState().selectedRange).toBeNull()
    expect(useSimStore.getState().compareOn).toBe(false)
    useSimStore.getState().setSelectedRange({ lo: 1, hi: 2, bin: 3, last: true })
    expect(useSimStore.getState().selectedRange).toEqual({ lo: 1, hi: 2, bin: 3, last: true })
    useSimStore.getState().setSelectedRange(null)
    expect(useSimStore.getState().selectedRange).toBeNull()
    useSimStore.getState().setViewMode('hist')
    expect(useSimStore.getState().viewMode).toBe('hist')
  })

  test('reset restores the initial state including the new fields', () => {
    useSimStore.getState().setCompareOn(true)
    useSimStore.getState().setSelectedRange({ lo: 1, hi: 2, bin: 0, last: false })
    useSimStore.getState().reset()
    expect(useSimStore.getState().compareOn).toBe(false)
    expect(useSimStore.getState().selectedRange).toBeNull()
  })

  test('resetInputs keeps symbol, engine, source, dates, copula settings and seed', () => {
    const st = useSimStore.getState()
    st.setSymbol('QQQ')
    st.setEngine('copula')
    st.setSource('yfinance')
    st.setStart('2016-01-01')
    st.setEnd('2026-01-01')
    st.addCopulaSymbol('IWM')
    st.setCopulaFamily('student_t')
    st.setSeed(7)
    st.setOverride('mu', 0.001)
    st.setTarget(500)
    st.setStop(300)
    st.setHorizon(100)
    st.setNPaths(5000)
    st.setQmc(true)
    useSimStore.getState().resetInputs()
    const s = useSimStore.getState()
    expect(s).toMatchObject({
      symbol: 'QQQ', engine: 'copula', source: 'yfinance', start: '2016-01-01', end: '2026-01-01',
      copulaSymbols: ['IWM'], copulaFamily: 'student_t', seed: 7,
      overrides: {}, target: null, stop: null, horizon: 252, n_paths: 10000, antithetic: false, qmc: false,
    })
  })
})
