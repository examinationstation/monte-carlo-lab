import type { SimResult } from '../../api/client'

const COLUMNS = ['p05', 'p25', 'p50', 'p75', 'p95'] as const

function cell(v: unknown): string {
  if (v === null || v === undefined) return ''
  let t = String(v)
  // A text value that starts like a spreadsheet formula would run there: a leading apostrophe makes it plain text.
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t)) t = `'${t}`
  return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
}

const line = (cells: unknown[]) => cells.map(cell).join(',')

/**
 * CSV of the simulated quantile bands: a short header of facts about the run (key, value lines), a blank line, then one row
 * per future date with the 5th, 25th, 50th, 75th and 95th percentile prices. Numbers are written with `String()`, no rounding.
 */
export function buildCsv(r: SimResult): string {
  const q = r.quantiles as unknown as Record<string, number[] | undefined>
  const head: [string, unknown][] = [
    ['symbol', r.data.symbol],
    ['engine', r.engine],
    ['run_id', r.run_id],
    ['seed', r.seed],
    ['n_paths', r.n_paths],
    ['horizon_days', r.horizon_days],
    ['start_price', r.S0],
    ['chance_of_gain', r.stats.p_up],
    ['value_at_risk_95', r.stats.var95],
    ['median_terminal', r.stats.median_terminal],
  ]
  const rows = r.future_dates.map((d, i) => line([d, ...COLUMNS.map((k) => q[k]?.[i])]))
  return [...head.map(([k, v]) => line([k, v])), '', line(['date', ...COLUMNS]), ...rows].join('\n') + '\n'
}

/** A file name for the export, for example `SPY-simulation.csv`. */
export function exportName(r: SimResult, ext: string): string {
  const sym = r.data.symbol.replace(/[^A-Za-z0-9.]+/g, '-')
  return `${sym}-simulation.${ext}`
}

/** Saves text as a file through a temporary link. Does nothing where object URLs are missing (older test DOMs). */
export function downloadText(name: string, text: string, mime = 'text/csv;charset=utf-8'): boolean {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return false
  const url = URL.createObjectURL(new Blob([text], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
  return true
}
