/** Pure logic for the Optimiser search-space editor (no React). */

export type Method = 'grid' | 'random' | 'optuna'

export const MAX_GRID_CELLS = 5000
export const MAX_SPACE_PARAMS = 6

export interface ParamRow {
  name: string
  /** Searched (in `space`) or held at a base value (in `strategy_params`). */
  search: boolean
  /** grid: comma-separated list */
  list: string
  /** random / optuna range */
  lo: string
  hi: string
  /** base value text when not searched */
  base: string
}

/** Parse one token: number, true/false, else the raw string. */
export function parseToken(s: string): number | boolean | string {
  const t = s.trim()
  if (t !== '' && Number.isFinite(Number(t))) return Number(t)
  if (t === 'true') return true
  if (t === 'false') return false
  return t
}

export function parseList(s: string): (number | boolean | string)[] {
  return [...new Set(s
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x !== '')
    .map(parseToken))]
}

/** Integer parameters take whole numbers: a decimal bound on one makes every sample invalid. */
export const isIntDefault = (base: string): boolean => base.trim() !== '' && Number.isInteger(Number(base))

const fmt = (v: unknown): string => (typeof v === 'string' ? v : String(v))

/** Rows from a strategy's `defaults` and default `space` (as GET /backtest/strategies returns them). */
export function rowsFromStrategy(defaults: Record<string, unknown>, space: Record<string, unknown[]>): ParamRow[] {
  const names = [...new Set([...Object.keys(space), ...Object.keys(defaults)])]
  return names.map((name) => {
    const vals = space[name]
    const nums = (vals ?? []).filter((v): v is number => typeof v === 'number')
    const searched = Array.isArray(vals) && vals.length > 0
    return {
      name,
      search: searched,
      list: searched ? vals.map(fmt).join(', ') : '',
      lo: nums.length ? String(Math.min(...nums)) : '',
      hi: nums.length ? String(Math.max(...nums)) : '',
      base: name in defaults ? fmt(defaults[name]) : '',
    }
  })
}

export interface SpaceCheck {
  space: Record<string, unknown[]>
  strategy_params: Record<string, unknown>
  /** Error message per param name ('' key = whole-space error) */
  errors: Record<string, string>
  /** Grid cell count (product of list lengths); for random/optuna, 0 */
  cells: number
  ok: boolean
}

/** Validate the editor rows against the API's rules (OptimiseRequest._checks) and build the payload parts. */
export function checkSpace(rows: ParamRow[], method: Method): SpaceCheck {
  const errors: Record<string, string> = {}
  const space: Record<string, unknown[]> = {}
  const strategy_params: Record<string, unknown> = {}
  let cells = 1
  let nSearched = 0
  for (const r of rows) {
    if (!r.search) {
      if (r.base.trim() !== '') strategy_params[r.name] = parseToken(r.base)
      continue
    }
    nSearched++
    if (method === 'grid') {
      const vals = parseList(r.list)
      if (vals.length === 0) errors[r.name] = 'Enter at least one value.'
      else space[r.name] = vals
      cells *= Math.max(vals.length, 1)
    } else {
      const lo = Number(r.lo)
      const hi = Number(r.hi)
      if (r.lo.trim() === '' || r.hi.trim() === '' || !Number.isFinite(lo) || !Number.isFinite(hi)) {
        errors[r.name] = 'Enter numbers for the low and high values.'
      } else if (isIntDefault(r.base) && (!Number.isInteger(lo) || !Number.isInteger(hi))) {
        errors[r.name] = 'This parameter takes whole numbers: use whole number bounds.'
      } else if (lo >= hi) {
        errors[r.name] = 'The low value must be less than the high value.'
      } else {
        space[r.name] = [lo, hi]
      }
    }
  }
  if (nSearched === 0) errors[''] = 'Search at least one parameter.'
  if (nSearched > MAX_SPACE_PARAMS) errors[''] = `At most ${MAX_SPACE_PARAMS} parameters can be searched.`
  if (method === 'grid' && nSearched > 0 && cells > MAX_GRID_CELLS) {
    errors[''] = `The grid has ${cells} cells; the maximum is ${MAX_GRID_CELLS}.`
  }
  return {
    space,
    strategy_params,
    errors,
    cells: method === 'grid' && nSearched > 0 ? cells : 0,
    ok: Object.keys(errors).length === 0,
  }
}

/** Narrow the untyped GET /backtest/strategies answer. */
export interface StrategyInfo {
  name: string
  description: string
  defaults: Record<string, unknown>
  space: Record<string, unknown[]>
}

export function parseStrategies(raw: unknown): StrategyInfo[] {
  if (!Array.isArray(raw)) return []
  const out: StrategyInfo[] = []
  for (const s of raw) {
    if (!s || typeof s !== 'object') continue
    const o = s as Record<string, unknown>
    if (typeof o.name !== 'string') continue
    out.push({
      name: o.name,
      description: typeof o.description === 'string' ? o.description : '',
      defaults: o.defaults && typeof o.defaults === 'object' ? (o.defaults as Record<string, unknown>) : {},
      space: o.space && typeof o.space === 'object' ? (o.space as Record<string, unknown[]>) : {},
    })
  }
  return out
}
