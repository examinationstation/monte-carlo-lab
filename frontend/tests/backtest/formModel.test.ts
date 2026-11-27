import { describe, expect, it } from 'vitest'
import { buildRequest, fieldKind, initialForm, parseModes, parseScenarios, parseStrategies, stringOptions } from '../../src/views/backtest/formModel'
import { MODES, SCENARIOS, STRATEGIES } from './fixtures'

const strategies = parseStrategies(STRATEGIES)
const modes = parseModes(MODES)

describe('catalogue parsing', () => {
  it('narrows the real JSON shape', () => {
    expect(strategies.map((s) => s.name)).toEqual(['buy_hold', 'sma_cross', 'rsi_mr', 'bollinger'])
    expect(strategies[1].defaults).toEqual({ fast: 50, slow: 200 })
    expect(modes[1].props.train_bars.minimum).toBe(20)
    expect(parseScenarios(SCENARIOS)).toHaveLength(2)
    expect(parseStrategies(null)).toEqual([])
  })
  it('field kinds', () => {
    expect(fieldKind(50)).toBe('number')
    expect(fieldKind('rolling')).toBe('select')
    expect(fieldKind(true)).toBe('boolean')
    expect(fieldKind({})).toBe('json')
    expect(fieldKind([], { type: 'array' }, 'scenarios')).toBe('scenarios')
  })
  it('string options', () => {
    expect(stringOptions('bollinger', 'mode', 'breakout')).toEqual(['breakout', 'reversion'])
    expect(stringOptions(null, 'scheme', 'rolling', { enum: ['anchored', 'rolling'] })).toEqual(['anchored', 'rolling'])
  })
})

describe('buildRequest', () => {
  it('builds a valid default request from the defaults', () => {
    const f = initialForm(strategies, modes)
    const b = buildRequest(f, strategies, modes)
    expect(b.errors).toEqual([])
    const req = b.req as unknown as Record<string, unknown>
    expect(req.strategy).toBe('sma_cross')
    expect(req.strategy_params).toEqual({ fast: 50, slow: 200 })
    expect((req.mode_params as Record<string, unknown>).train_bars).toBe(504)
    expect((req.mode_params as Record<string, unknown>).param_grid).toEqual({})
    expect(req.allow_short).toBe(false)
    expect((req.costs as Record<string, number>).notional).toBe(100000)
    expect(req.benchmark).toBe('auto')
  })
  it('blank benchmark is null; allow_short is forced off when the strategy cannot short', () => {
    const f = { ...initialForm(strategies, modes), benchmark: ' ', allowShort: true }
    const req = buildRequest(f, strategies, modes).req as unknown as Record<string, unknown>
    expect(req.benchmark).toBeNull()
    expect(req.allow_short).toBe(false)
    const g = { ...f, strategy: 'rsi_mr', strategyParams: { period: 14, lower: 30, upper: 70, exit: 50 }, allowShort: true }
    expect((buildRequest(g, strategies, modes).req as unknown as Record<string, unknown>).allow_short).toBe(true)
  })
  it('reports problems instead of building', () => {
    const f = { ...initialForm(strategies, modes), symbol: '', nTrials: 0, modeParams: { ...initialForm(strategies, modes).modeParams, param_grid: '{bad' } }
    const b = buildRequest(f, strategies, modes)
    expect(b.req).toBeNull()
    expect(b.errors.join(' ')).toMatch(/Symbol is required/)
    expect(b.errors.join(' ')).toMatch(/Parameter Grid is not valid JSON/)
    expect(b.errors.join(' ')).toMatch(/Number of trials/)
  })
})
