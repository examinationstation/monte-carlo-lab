import { ApiError, api } from '../../api/client'
import { rowsToCsv } from '../../charts/common'
import { fmtNumber } from '../../lib/format'

export interface TrialRow {
  params: Record<string, unknown>
  value: number | null
}

/** A parameter or objective value in words: up to 6 significant digits, no trailing zeros, a true minus sign. */
export function fmtParam(v: unknown): string {
  if (typeof v !== 'number') return String(v)
  const rounded = +v.toPrecision(6)
  return fmtNumber(rounded, { dp: 6 }).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/**
 * Normalise trials into rows. Accepts the OptimiseResult form `[{params, value}]` and the compact
 * columnar form of GET /runs/{id}/trials `{params: [...], sharpe_bar: [...]}` (value = per-bar Sharpe).
 */
export function normaliseTrials(raw: unknown): TrialRow[] {
  if (Array.isArray(raw)) {
    return raw.map((t) => {
      const o = (t ?? {}) as Record<string, unknown>
      const p = o.params && typeof o.params === 'object' ? (o.params as Record<string, unknown>) : {}
      return { params: p, value: num(o.value ?? o.sharpe_bar) }
    })
  }
  if (raw && typeof raw === 'object') {
    const o = raw as Record<string, unknown>
    if (Array.isArray(o.params)) {
      const vals = Array.isArray(o.value) ? o.value : Array.isArray(o.sharpe_bar) ? o.sharpe_bar : []
      return (o.params as Record<string, unknown>[]).map((p, i) => ({ params: p ?? {}, value: num(vals[i]) }))
    }
  }
  return []
}

export function paramKeys(rows: TrialRow[]): string[] {
  const keys: string[] = []
  for (const r of rows) for (const k of Object.keys(r.params)) if (!keys.includes(k)) keys.push(k)
  return keys
}

export function trialsCsv(rows: TrialRow[]): string {
  const keys = paramKeys(rows)
  return rowsToCsv([['rank', ...keys, 'value'], ...rows.map((r, i) => [i + 1, ...keys.map((k) => r.params[k]), r.value])])
}

interface Page {
  n_trials?: number
  n_bars?: number
  index?: string[]
  params?: Record<string, unknown>[]
  sharpe_bar?: (number | null)[]
  returns?: (number | null)[][]
}

const label = (p: Record<string, unknown>) =>
  Object.entries(p)
    .map(([k, v]) => `${k}=${String(v)}`)
    .join(' ')

/**
 * Page through GET /runs/{id}/trials?full=true and build a CSV.
 * Full pages: one row per bar (`date`), one column per trial (labelled by its params).
 * If the server only returns the compact form (no `returns`), falls back to one row per trial with its per-bar Sharpe.
 * The page size shrinks when the API refuses a page as too large (422).
 */
export async function fetchTrialMatrixCsv(
  runId: string,
  opts: { limit?: number; onProgress?: (done: number, total: number) => void } = {},
): Promise<string> {
  let limit = opts.limit ?? 100
  let offset = 0
  let total = Infinity
  let index: string[] = []
  const cols: { name: string; values: (number | null)[] }[] = []
  const compact: { params: Record<string, unknown>; sharpe: number | null }[] = []
  let sawReturns = false
  while (offset < total) {
    let page: Page
    try {
      page = (await api.trials(runId, { offset, limit, full: true })) as Page
    } catch (e) {
      if (e instanceof ApiError && e.status === 422 && limit > 1) {
        const m = /max (\d+) columns/.exec(e.message)
        const next = m ? Math.min(Number(m[1]), limit - 1) : Math.floor(limit / 2)
        limit = Math.max(1, next)
        continue
      }
      throw e
    }
    total = typeof page.n_trials === 'number' ? page.n_trials : offset + (page.params?.length ?? 0)
    const params = page.params ?? []
    if (params.length === 0) break
    if (Array.isArray(page.returns)) {
      sawReturns = true
      if (offset === 0 && Array.isArray(page.index)) index = page.index
      params.forEach((p, j) => cols.push({ name: `trial_${offset + j + 1} ${label(p)}`.trim(), values: page.returns![j] ?? [] }))
    }
    params.forEach((p, j) => compact.push({ params: p, sharpe: num(page.sharpe_bar?.[j]) }))
    offset += params.length
    opts.onProgress?.(Math.min(offset, total), total)
  }
  if (sawReturns) {
    const rows: unknown[][] = [['date', ...cols.map((c) => c.name)]]
    const n = Math.max(index.length, ...cols.map((c) => c.values.length), 0)
    for (let i = 0; i < n; i++) rows.push([index[i] ?? i, ...cols.map((c) => c.values[i] ?? null)])
    return rowsToCsv(rows)
  }
  const keys = paramKeys(compact.map((c) => ({ params: c.params, value: c.sharpe })))
  return rowsToCsv([
    ['trial', ...keys, 'sharpe_bar'],
    ...compact.map((c, i) => [i + 1, ...keys.map((k) => c.params[k]), c.sharpe]),
  ])
}
