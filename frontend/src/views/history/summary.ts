import type { RunKind, RunStatus } from '../../api/client'
import { fmtInt, fmtNumber } from '../../lib/format'
import {
  ENGINE_NAMES, METHOD_NAMES, MISSING, MODE_NAMES, MODEL_NAMES, STRATEGY_NAMES, engineName, fmtDateTime, metricName, modeName,
  modelName, paramName, plainWords, runKindName, runStatusName, strategyName, titleCase,
} from '../../lib/words'

/** One labelled value shown in a run's summary. Missing values read "Not available", never a made up number. */
export interface KeyField {
  label: string
  value: string
}

export const KIND_LABEL: Record<RunKind, string> = {
  simulate: runKindName('simulate'),
  forecast: runKindName('forecast'),
  backtest: runKindName('backtest'),
  optimise: runKindName('optimise'),
}

export const STATUS_LABEL: Record<RunStatus, string> = {
  queued: runStatusName('queued'),
  running: runStatusName('running'),
  done: runStatusName('done'),
  error: runStatusName('error'),
  cancelled: runStatusName('cancelled'),
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)

export function fmtNum(x: unknown, digits = 4): string {
  return isNum(x) ? fmtNumber(x, { dp: digits }) : MISSING
}

/** "1.2 seconds" or "420 milliseconds". */
export function fmtRuntime(ms: number | null | undefined): string {
  if (!isNum(ms)) return MISSING
  return ms < 1000 ? `${fmtInt(Math.round(ms))} milliseconds` : `${fmtNumber(ms / 1000, { dp: 1 })} seconds`
}

/** The History table's short time: "39 ms", "1.0 s". */
export function fmtRuntimeShort(ms: number | null | undefined): string {
  if (!isNum(ms)) return MISSING
  return ms < 1000 ? `${fmtInt(Math.round(ms))} ms` : `${fmtNumber(ms / 1000, { dp: 1 })} s`
}

/** A long date with the time: "20 November 2026 at 10:00". */
export function fmtDate(iso: string): string {
  return fmtDateTime(iso)
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** "5 minutes ago" style label for a timestamp, up to "3 years ago" (the full date is the cell tooltip). Unreadable text is sanitised. */
export function fmtRelative(iso: string, now: number = Date.now()): string {
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return plainWords(iso, false)
  const s = Math.round((now - t) / 1000)
  if (s < 45) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${plural(m, 'minute', 'minutes')} ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${plural(h, 'hour', 'hours')} ago`
  const d = Math.round(h / 24)
  if (d < 30) return `${plural(d, 'day', 'days')} ago`
  const mo = Math.round(d / 30)
  if (mo < 12) return `${plural(mo, 'month', 'months')} ago`
  return `${plural(Math.round(d / 365), 'year', 'years')} ago`
}

/** Join names as "A", "A and B" or "A, B and C". */
export function joinWords(items: string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

/** Name for an id that may be an engine, a forecast model, a strategy, a mode or a search method. */
function anyName(id: string): string {
  const k = id.trim()
  if (k.startsWith('mc:')) return modelName(k)
  return STRATEGY_NAMES[k] ?? ENGINE_NAMES[k] ?? MODEL_NAMES[k] ?? MODE_NAMES[k] ?? METHOD_NAMES[k] ?? titleCase(k)
}

/**
 * A run's method in full words. A run stores its method as an id, a comma list of models ("random_walk,drift") or
 * "strategy/search" ("sma_cross/grid"): "Random Walk and Drift", "Moving Average Crossover, grid search".
 */
export function methodLabel(method: string): string {
  if (!method) return MISSING
  const parts = method.split('/').map((p) => p.trim()).filter(Boolean)
  const named = parts.map((part, i) => {
    const ids = part.split(',').map((x) => x.trim()).filter(Boolean)
    const names = ids.map(anyName)
    const text = joinWords(names)
    return i === 0 ? text : text.toLowerCase()
  })
  return named.join(', ')
}

const asRecord = (x: unknown): Record<string, unknown> =>
  x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {}

const named = (x: unknown, fn: (id: string) => string): string => (typeof x === 'string' && x !== '' ? fn(x) : MISSING)

/**
 * Key fields of a stored result, per kind. Reads the API's result JSON loosely (the
 * summary must survive older or partial results), and shows "Not available" for anything absent.
 */
export function summariseRun(kind: RunKind, result: unknown): KeyField[] {
  const r = asRecord(result)
  switch (kind) {
    case 'simulate': {
      const stats = asRecord(r.stats)
      const statFields = Object.keys(stats)
        .filter((k) => isNum(stats[k]))
        .map((k) => ({ label: metricName(k), value: fmtNum(stats[k]) }))
      return [
        { label: 'Engine', value: named(r.engine, engineName) },
        { label: paramName('n_paths'), value: isNum(r.n_paths) ? String(r.n_paths) : MISSING },
        { label: 'Horizon in days', value: isNum(r.horizon_days) ? String(r.horizon_days) : MISSING },
        ...statFields,
      ]
    }
    case 'forecast': {
      const scores = Array.isArray(r.scores) ? (r.scores as Record<string, unknown>[]) : []
      const top = scores
        .filter((s) => isNum(s.crps))
        .sort((a, b) => (a.crps as number) - (b.crps as number))
        .slice(0, 3)
      if (top.length === 0) return [{ label: 'Best models by score', value: MISSING }]
      return top.map((s, i) => ({
        label: `${i + 1}. ${named(s.model, modelName)}`,
        value: `Score ${fmtNum(s.crps)}`,
      }))
    }
    case 'backtest': {
      const m = asRecord(r.metrics)
      return [
        { label: 'Mode', value: named(r.mode, modeName) },
        { label: 'Strategy', value: named(r.strategy, strategyName) },
        { label: metricName('sharpe'), value: fmtNum(m.sharpe) },
        { label: metricName('deflated_sharpe'), value: fmtNum(m.deflated_sharpe) },
        { label: metricName('pbo'), value: fmtNum(m.pbo) },
      ]
    }
    case 'optimise': {
      const bp = asRecord(r.best_params)
      const params = Object.keys(bp).length
        ? Object.entries(bp).map(([k, v]) => `${paramName(k)} ${typeof v === 'number' ? fmtNum(v, 4) : plainWords(String(v), false)}`).join(', ')
        : MISSING
      return [
        { label: 'Best settings', value: params },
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
