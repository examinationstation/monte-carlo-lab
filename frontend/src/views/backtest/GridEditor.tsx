import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { Icon, InfoTip } from '../../components'
import { paramLabel } from './catalog'

export const MAX_GRID_CONFIGS = 2000

type Token = number | boolean | string

/** One typed value: a number, true or false, otherwise the text as typed. */
export function parseGridToken(s: string): Token {
  const t = s.trim()
  if (t !== '' && Number.isFinite(Number(t))) return Number(t)
  if (t === 'true') return true
  if (t === 'false') return false
  return t
}

/** Parameters that are a number of bars: they must be above zero. */
export const isWindowParam = (k: string) => /fast|slow|period|window|lookback|span|exit|lag|skip/i.test(k)

/** Distinct values, first occurrence kept (so `10, 10` is one value). */
export function distinct<T>(vals: readonly T[]): T[] {
  return [...new Set(vals)]
}

/**
 * Check the text typed into a row. Returns the values to add, or a message when something is not usable:
 * a non number (when the parameter takes numbers), a zero or negative window, or a decimal comma.
 */
export function checkGridInput(k: string, text: string, def?: readonly unknown[]): { tokens: Token[]; error: string | null } {
  const parts = text.split(',').map((x) => x.trim()).filter((x) => x !== '')
  const tokens = parts.map(parseGridToken)
  if (/(^|[\s,])0,\d/.test(text.trim())) {
    return { tokens: [], error: 'Use a dot for decimals (0.5, not 0,5). Commas separate values.' }
  }
  const textual = (def ?? []).some((v) => typeof v === 'string')
  for (const t of tokens) {
    if (typeof t === 'string' && !textual) return { tokens: [], error: `"${t}" is not a number.` }
    if (typeof t === 'number' && isWindowParam(k) && t <= 0) return { tokens: [], error: `${t} is not allowed: a window must be above zero.` }
  }
  return { tokens, error: null }
}

/** The editor's value is the JSON text of an object of lists. Anything that is not such an object reads as empty. */
export function parseGrid(text: unknown): Record<string, Token[]> {
  if (typeof text !== 'string' || text.trim() === '') return {}
  try {
    const v: unknown = JSON.parse(text)
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
    const out: Record<string, Token[]> = {}
    for (const [k, list] of Object.entries(v as Record<string, unknown>)) if (Array.isArray(list)) out[k] = list as Token[]
    return out
  } catch {
    return {}
  }
}

/** JSON text for the request: parameters in the order of `order`, then any others, and no empty lists. */
export function serialiseGrid(grid: Record<string, Token[]>, order: readonly string[]): string {
  const out: Record<string, Token[]> = {}
  for (const k of [...order, ...Object.keys(grid)]) if (!(k in out) && (grid[k]?.length ?? 0) > 0) out[k] = grid[k]
  return JSON.stringify(out)
}

/**
 * The parameter grid for the tuned modes: one row per strategy parameter, each holding a list of values shown as chips.
 * Add a value with the box (commas add several at once), remove it with the cross on its chip. Empty rows are left out,
 * and a grid with no rows means "use the strategy's own default values". The value it edits is the same JSON text the
 * old text box held, so the request that is sent is the same for the same values.
 */
export function GridEditor({
  value, onChange, params, defaults,
}: {
  /** JSON text of the grid ("{}" for none). */
  value: unknown
  onChange: (json: string) => void
  /** The strategy's parameter ids, in display order. */
  params: readonly string[]
  /** The strategy's own default values per parameter, shown as a hint. */
  defaults?: Record<string, unknown[]>
}) {
  const grid = parseGrid(value)
  const rows = [...new Set([...params, ...Object.keys(grid)])]
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [errors, setErrors] = useState<Record<string, string | null>>({})
  const commit = (next: Record<string, Token[]>) => onChange(serialiseGrid(next, params))
  const add = (k: string) => {
    const { tokens, error } = checkGridInput(k, drafts[k] ?? '', defaults?.[k])
    setErrors((e) => ({ ...e, [k]: error }))
    if (error || tokens.length === 0) return
    commit({ ...grid, [k]: distinct([...(grid[k] ?? []), ...tokens]) })
    setDrafts((d) => ({ ...d, [k]: '' }))
  }
  const remove = (k: string, i: number) => commit({ ...grid, [k]: (grid[k] ?? []).filter((_, j) => j !== i) })
  const total = rows.reduce((n, k) => n * Math.max(distinct(grid[k] ?? []).length, 1), 1)
  const used = rows.filter((k) => (grid[k]?.length ?? 0) > 0).length
  return (
    <fieldset className="grid min-w-0 gap-2.5" style={{ gridColumn: '1 / -1' }} data-testid="grid-editor">
      <legend className="flex items-center gap-1 text-xs font-medium text-muted">
        Parameter grid
        <InfoTip text="The values to try for each parameter. Leave every row empty to use the strategy defaults." label="About the parameter grid" />
      </legend>
      {rows.length === 0 && <p className="text-xs text-muted">This strategy has no parameters to tune.</p>}
      {rows.map((k) => {
        const list = grid[k] ?? []
        const label = paramLabel(k)
        const def = defaults?.[k]
        return (
          <div key={k} className="glass grid min-w-0 gap-2 p-3" data-testid={`grid-row-${k}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm font-semibold">{label}</span>
              {Array.isArray(def) && def.length > 0 && <span className="num text-xs text-muted">{`Default: ${def.join(', ')}`}</span>}
            </div>
            <ul className="m-0 flex min-w-0 list-none flex-wrap items-center gap-1.5 p-0" aria-label={`Values for ${label}`}>
              {list.map((v, i) => (
                <li key={`${String(v)}-${i}`}>
                  <span className="num inline-flex items-center gap-1 rounded-full border border-line-strong bg-hover py-0.5 pl-2.5 pr-1 text-sm">
                    {String(v)}
                    <button
                      type="button"
                      aria-label={`Remove ${String(v)} from ${label}`}
                      className="grid size-5 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-muted hover:bg-[color-mix(in_srgb,var(--down)_20%,transparent)] hover:text-ink"
                      onClick={() => remove(k, i)}
                    >
                      <Icon icon={X} size={12} />
                    </button>
                  </span>
                </li>
              ))}
              {list.length === 0 && <li className="text-xs text-muted">Uses default</li>}
            </ul>
            {errors[k] && <p role="alert" className="m-0 text-xs text-down" data-testid={`grid-error-${k}`}>{errors[k]}</p>}
            <div className="flex min-w-0 items-center gap-2">
              <input
                className="field !w-auto min-w-0 flex-1"
                aria-label={`Add a value for ${label}`}
                placeholder="For example 10, 20, 50"
                inputMode="decimal"
                value={drafts[k] ?? ''}
                onChange={(e) => setDrafts((d) => ({ ...d, [k]: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    add(k)
                  }
                }}
              />
              <button
                type="button"
                aria-label={`Add to ${label}`}
                className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-full border border-line-strong bg-hover px-3 text-sm font-medium hover:bg-[color-mix(in_srgb,var(--accent-1)_16%,transparent)]"
                onClick={() => add(k)}
              >
                <Icon icon={Plus} size={14} />
                Add
              </button>
            </div>
          </div>
        )
      })}
      {total > MAX_GRID_CONFIGS && (
        <p role="alert" className="text-xs text-down" data-testid="grid-too-big">{`This grid has ${total.toLocaleString()} combinations, more than the ${MAX_GRID_CONFIGS.toLocaleString()} the backend allows. Remove some values.`}</p>
      )}
      {used > 0 && (
        <p className="num text-xs text-muted" data-testid="grid-count">{`${used} ${used === 1 ? 'parameter' : 'parameters'} tuned, ${total.toLocaleString()} ${total === 1 ? 'combination' : 'combinations'} per tuning window.`}</p>
      )}
    </fieldset>
  )
}
