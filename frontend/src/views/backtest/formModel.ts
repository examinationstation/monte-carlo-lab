import type { BacktestRequest } from '../../api/client'
import { paramLabel } from './catalog'

/** Narrowed shapes of GET /backtest/strategies, /modes, /scenarios (the client returns `unknown`). */
export interface PropSchema {
  description?: string
  enum?: unknown[]
  minimum?: number
  maximum?: number
  exclusiveMinimum?: number
  exclusiveMaximum?: number
  type?: string
}
export interface StrategyInfo {
  name: string
  description: string
  defaults: Record<string, unknown>
  space: Record<string, unknown[]>
  uses_short: boolean
}
export interface ModeInfo {
  name: string
  description: string
  params: Record<string, unknown>
  props: Record<string, PropSchema>
}
export interface ScenarioInfo {
  name: string
  label: string
  start: string
  end: string
  asset_class: string
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const str = (x: unknown, d = '') => (typeof x === 'string' ? x : d)

export function parseStrategies(x: unknown): StrategyInfo[] {
  if (!Array.isArray(x)) return []
  return x.filter(isObj).filter((s) => typeof s.name === 'string').map((s) => ({
    name: s.name as string,
    description: str(s.description),
    defaults: isObj(s.defaults) ? s.defaults : {},
    space: isObj(s.space) ? (s.space as Record<string, unknown[]>) : {},
    uses_short: s.uses_short === true,
  }))
}

export function parseModes(x: unknown): ModeInfo[] {
  if (!Array.isArray(x)) return []
  return x.filter(isObj).filter((m) => typeof m.name === 'string').map((m) => {
    const schema = isObj(m.schema) ? m.schema : {}
    return {
      name: m.name as string,
      description: str(m.description),
      params: isObj(m.params) ? m.params : {},
      props: isObj(schema.properties) ? (schema.properties as Record<string, PropSchema>) : {},
    }
  })
}

export function parseScenarios(x: unknown): ScenarioInfo[] {
  if (!Array.isArray(x)) return []
  return x.filter(isObj).filter((s) => typeof s.name === 'string').map((s) => ({
    name: s.name as string,
    label: str(s.label, s.name as string),
    start: str(s.start),
    end: str(s.end),
    asset_class: str(s.asset_class, 'any'),
  }))
}

export type FieldKind = 'boolean' | 'number' | 'select' | 'json' | 'scenarios' | 'text'

/** Hints the catalogue does not carry (string params that only accept a few values). */
const STRING_OPTIONS: Record<string, string[]> = {
  'bollinger.mode': ['breakout', 'reversion'],
}

export function stringOptions(strategy: string | null, key: string, def: unknown, prop?: PropSchema, engines: string[] = []): string[] {
  const hinted = (strategy && STRING_OPTIONS[`${strategy}.${key}`]) || null
  const fromEnum = prop?.enum?.filter((v): v is string => typeof v === 'string')
  const base = hinted ?? (fromEnum && fromEnum.length > 0 ? fromEnum : key === 'engine' && engines.length > 0 ? engines : [])
  const d = typeof def === 'string' ? def : null
  return d && !base.includes(d) ? [d, ...base] : base.length > 0 ? base : d ? [d] : []
}

export function fieldKind(def: unknown, prop?: PropSchema, key?: string): FieldKind {
  if (typeof def === 'boolean') return 'boolean'
  if (typeof def === 'number') return 'number'
  if (typeof def === 'string') return 'select'
  if (Array.isArray(def)) return key === 'scenarios' || prop?.type === 'array' ? 'scenarios' : 'json'
  if (isObj(def)) return 'json'
  return 'text'
}

/** Initial editable state for a defaults object: objects become JSON text, everything else is kept. */
export function initParams(defaults: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(defaults)) {
    out[k] = isObj(v) ? JSON.stringify(v) : Array.isArray(v) && fieldKind(v, undefined, k) === 'json' ? JSON.stringify(v) : v
  }
  return out
}

/** Turn editable params back into a request object. Pushes human-readable problems into `errors`. */
export function paramsToRequest(state: Record<string, unknown>, defaults: Record<string, unknown>, where: string, errors: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, def] of Object.entries(defaults)) {
    const v = state[k]
    const kind = fieldKind(def, undefined, k)
    if (kind === 'number') {
      if (v == null || v === '' || !Number.isFinite(Number(v))) errors.push(`${where}: ${paramLabel(k)} needs a number.`)
      else out[k] = Number(v)
    } else if (kind === 'json') {
      try {
        out[k] = typeof v === 'string' && v.trim() !== '' ? JSON.parse(v) : def
      } catch {
        errors.push(`${where}: ${paramLabel(k)} is not valid JSON.`)
      }
    } else out[k] = v ?? def
  }
  return out
}

export const COST_FIELDS = [
  { key: 'commission_bps', label: 'Commission (basis points)', def: 1, step: 0.1, help: 'Broker fee per trade, in basis points of traded value.' },
  { key: 'slippage_bps', label: 'Slippage (basis points)', def: 2, step: 0.1, help: 'Price moved against you between signal and fill, in basis points of traded value.' },
  { key: 'spread_bps', label: 'Spread (basis points)', def: 1, step: 0.1, help: 'Half the gap between the buying and selling price, paid on each trade, in basis points.' },
  { key: 'impact_coef', label: 'Market impact coefficient', def: 0, step: 0.1, help: 'Square root impact coefficient. Impact depends on notional versus the asset’s average daily volume: a bigger notional moves the price more.' },
  { key: 'borrow_bps_annual', label: 'Borrow cost (basis points per year)', def: 0, step: 1, help: 'Annual cost of borrowing shares for short positions, in basis points.' },
  { key: 'funding_bps_daily', label: 'Funding cost (basis points per day)', def: 0, step: 0.1, help: 'Daily funding or financing charge on open positions (crypto perpetual contracts), in basis points.' },
  { key: 'notional', label: 'Notional (account size)', def: 100000, step: 1000, help: 'Account size in currency units. Used only for market impact: impact depends on notional versus average daily volume, so with a market impact coefficient of 0 it changes nothing.' },
] as const
export type CostKey = (typeof COST_FIELDS)[number]['key']

export type Sizing = 'fixed' | 'kelly' | 'half_kelly' | 'vol_target'
export const SIZING_PARAMS: Record<Sizing, { key: string; label: string; def: number; help: string }[]> = {
  fixed: [],
  kelly: [
    { key: 'lookback', label: 'Lookback (bars)', def: 252, help: 'Bars of history used to estimate the Kelly fraction.' },
    { key: 'cap', label: 'Leverage cap', def: 1, help: 'Maximum position size as a multiple of equity.' },
  ],
  half_kelly: [
    { key: 'lookback', label: 'Lookback (bars)', def: 252, help: 'Bars of history used to estimate the Kelly fraction (then halved).' },
    { key: 'cap', label: 'Leverage cap', def: 1, help: 'Maximum position size as a multiple of equity.' },
  ],
  vol_target: [
    { key: 'target_vol', label: 'Target volatility (annual)', def: 0.15, help: 'Annual volatility the position size aims for (0.15 = 15%).' },
    { key: 'lookback', label: 'Lookback (bars)', def: 63, help: 'Bars used to measure realised volatility.' },
  ],
}

export interface FormState {
  symbol: string
  start: string
  end: string
  strategy: string
  strategyParams: Record<string, unknown>
  sizing: Sizing
  sizingParams: Record<string, number | null>
  allowShort: boolean
  mode: string
  modeParams: Record<string, unknown>
  costs: Record<CostKey, number | null>
  benchmark: string
  riskFree: number | null
  nTrials: number | null
  seed: number | null
}

export function initialForm(strategies: StrategyInfo[], modes: ModeInfo[]): FormState {
  const strat = strategies.find((s) => s.name === 'sma_cross') ?? strategies[0]
  const mode = modes.find((m) => m.name === 'walk_forward') ?? modes[0]
  return {
    symbol: 'SPY',
    start: '',
    end: '',
    strategy: strat?.name ?? '',
    strategyParams: initParams(strat?.defaults ?? {}),
    sizing: 'fixed',
    sizingParams: {},
    allowShort: false,
    mode: mode?.name ?? '',
    modeParams: initParams(mode?.params ?? {}),
    costs: Object.fromEntries(COST_FIELDS.map((c) => [c.key, c.def])) as Record<CostKey, number | null>,
    benchmark: 'auto',
    riskFree: 0,
    nTrials: 1,
    seed: 42,
  }
}

export function buildRequest(
  f: FormState, strategies: StrategyInfo[], modes: ModeInfo[],
): { req: BacktestRequest; errors: [] } | { req: null; errors: string[] } {
  const errors: string[] = []
  const strat = strategies.find((s) => s.name === f.strategy)
  const mode = modes.find((m) => m.name === f.mode)
  if (!f.symbol.trim()) errors.push('Symbol is required.')
  if (!strat) errors.push('Pick a strategy.')
  if (!mode) errors.push('Pick a mode.')
  if (f.start && f.end && f.start >= f.end) errors.push('Start must be before end.')
  const strategy_params = strat ? paramsToRequest(f.strategyParams, strat.defaults, 'Strategy', errors) : {}
  const mode_params = mode ? paramsToRequest(f.modeParams, mode.params, 'Mode', errors) : {}
  const sizing_params: Record<string, number> = {}
  for (const [k, v] of Object.entries(f.sizingParams)) {
    if (v != null && SIZING_PARAMS[f.sizing].some((p) => p.key === k)) sizing_params[k] = v
  }
  const costs: Record<string, number> = {}
  for (const c of COST_FIELDS) {
    const v = f.costs[c.key]
    if (v == null || !Number.isFinite(v)) errors.push(`${c.label} needs a number.`)
    else costs[c.key] = v
  }
  if (f.riskFree == null) errors.push('Risk free rate needs a number.')
  if (f.nTrials == null || !Number.isInteger(f.nTrials) || f.nTrials < 1) errors.push('Number of trials must be a whole number of at least 1.')
  if (f.seed == null || !Number.isInteger(f.seed) || f.seed < 0) errors.push('Seed must be a whole number of at least 0.')
  if (errors.length > 0) return { req: null, errors }
  const bm = f.benchmark.trim()
  const req = {
    data: { symbol: f.symbol.trim(), ...(f.start ? { start: f.start } : {}), ...(f.end ? { end: f.end } : {}), interval: '1d', source: 'auto' },
    strategy: f.strategy,
    strategy_params,
    sizing: f.sizing,
    sizing_params,
    mode: f.mode,
    mode_params,
    costs,
    allow_short: !!strat?.uses_short && f.allowShort,
    benchmark: bm === '' ? null : bm,
    risk_free_annual: f.riskFree,
    seed: f.seed,
    n_trials: f.nTrials,
  } as unknown as BacktestRequest
  return { req, errors: [] }
}
