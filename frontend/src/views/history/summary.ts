import type { RunKind, RunStatus } from '../../api/client'

/** One labelled value shown in a run's summary. Missing values are '—', never a made-up number. */
export interface KeyField {
  label: string
  value: string
}

export const KIND_LABEL: Record<RunKind, string> = {
  simulate: 'Simulate',
  forecast: 'Forecast',
  backtest: 'Backtest',
  optimise: 'Optimise',
}

export const STATUS_LABEL: Record<RunStatus, string> = {
  queued: 'Queued',
  running: 'Running',
  done: 'Done',
  error: 'Error',
  cancelled: 'Cancelled',
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)

export function fmtNum(x: unknown, digits = 4): string {
  return isNum(x) ? x.toFixed(digits) : '—'
}

export function fmtRuntime(ms: number | null | undefined): string {
  if (!isNum(ms)) return '—'
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`
}

export function fmtDate(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString()
}

/** "5 min ago" style label for a timestamp; falls back to the raw text when it cannot be parsed. */
export function fmtRelative(iso: string, now: number = Date.now()): string {
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return iso
  const s = Math.round((now - t) / 1000)
  if (s < 45) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  if (d < 30) return `${d} d ago`
  return new Date(t).toLocaleDateString()
}

const asRecord =(x: unknown): Record<string, unknown> =>
  x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {}

const text = (x: unknown): string => (typeof x === 'string' && x !== '' ? x : '—')

/**
 * Key fields of a stored result, per kind. Reads the API's result JSON loosely (the
 * summary must survive older or partial results), and shows '—' for anything absent.
 */
export function summariseRun(kind: RunKind, result: unknown): KeyField[] {
  const r = asRecord(result)
  switch (kind) {
    case 'simulate': {
      const stats = asRecord(r.stats)
      const statFields = Object.keys(stats)
        .filter((k) => isNum(stats[k]))
        .map((k) => ({ label: k, value: fmtNum(stats[k]) }))
      return [
        { label: 'Engine', value: text(r.engine) },
        { label: 'Paths', value: isNum(r.n_paths) ? String(r.n_paths) : '—' },
        { label: 'Horizon (days)', value: isNum(r.horizon_days) ? String(r.horizon_days) : '—' },
        ...statFields,
      ]
    }
    case 'forecast': {
      const scores = Array.isArray(r.scores) ? (r.scores as Record<string, unknown>[]) : []
      const top = scores
        .filter((s) => isNum(s.crps))
        .sort((a, b) => (a.crps as number) - (b.crps as number))
        .slice(0, 3)
      if (top.length === 0) return [{ label: 'Top models by CRPS', value: '—' }]
      return top.map((s, i) => ({
        label: `${i + 1}. ${text(s.model)}`,
        value: `CRPS ${fmtNum(s.crps)}`,
      }))
    }
    case 'backtest': {
      const m = asRecord(r.metrics)
      return [
        { label: 'Mode', value: text(r.mode) },
        { label: 'Strategy', value: text(r.strategy) },
        { label: 'Sharpe', value: fmtNum(m.sharpe) },
        { label: 'DSR', value: fmtNum(m.deflated_sharpe) },
        { label: 'PBO', value: fmtNum(m.pbo) },
      ]
    }
    case 'optimise': {
      const bp = asRecord(r.best_params)
      const params = Object.keys(bp).length
        ? Object.entries(bp).map(([k, v]) => `${k}=${typeof v === 'number' ? fmtNum(v, 4) : String(v)}`).join(', ')
        : '—'
      return [
        { label: 'Best params', value: params },
        { label: 'Best value', value: fmtNum(r.best_value) },
      ]
    }
  }
}

/** Trims a stored label or symbol for display and matching. */
export function matchesSymbol(symbol: string, query: string): boolean {
  const q = query.trim().toLowerCase()
  return q === '' || symbol.toLowerCase().includes(q)
}

export function isActive(status: RunStatus): boolean {
  return status === 'running' || status === 'queued'
}
