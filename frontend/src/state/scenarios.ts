import { create } from 'zustand'
import type { EngineName, SimResult } from '../api/client'

export const MAX_SCENARIOS = 3
export const SCENARIO_KEY = 'omega-scenarios'

export interface Scenario {
  id: string
  label: string
  savedAt: string
  runId: string
  symbol: string
  engine: EngineName
  horizon: number
  nPaths: number
  seed: number
  /** True when the run used SAMPLE data. Older saved items default to false. */
  isSample?: boolean
  S0: number
  futureDates: string[]
  quantiles: { p05: number[]; p25: number[]; p50: number[]; p75: number[]; p95: number[] }
  stats: { p_up: number; var95: number; median_terminal: number }
  /** encodeSimQuery at save time, so "Load inputs" can restore them. */
  query: string
}

export interface CompareOverlay {
  label: string
  isSample?: boolean
  futureDates: string[]
  p05: number[]
  p50: number[]
  p95: number[]
  scaled: boolean
}

interface ScenarioState {
  items: Scenario[]
  compareId: string | null
  persisted: boolean
  save: (r: SimResult, query: string, label?: string) => Scenario
  remove: (id: string) => void
  rename: (id: string, label: string) => void
  setCompareId: (id: string | null) => void
  clear: () => void
}

const QUANTILE_KEYS = ['p05', 'p25', 'p50', 'p75', 'p95'] as const

function isNumArray(v: unknown): v is number[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'number')
}

function isScenario(v: unknown): v is Scenario {
  if (!v || typeof v !== 'object') return false
  const s = v as Record<string, unknown>
  const q = s.quantiles as Record<string, unknown> | undefined
  const st = s.stats as Record<string, unknown> | undefined
  return (
    typeof s.id === 'string' &&
    typeof s.label === 'string' &&
    typeof s.savedAt === 'string' &&
    typeof s.runId === 'string' &&
    typeof s.symbol === 'string' &&
    typeof s.engine === 'string' &&
    typeof s.horizon === 'number' &&
    typeof s.nPaths === 'number' &&
    typeof s.seed === 'number' &&
    typeof s.S0 === 'number' &&
    typeof s.query === 'string' &&
    Array.isArray(s.futureDates) &&
    !!q &&
    QUANTILE_KEYS.every((k) => isNumArray(q[k])) &&
    !!st &&
    typeof st.p_up === 'number' &&
    typeof st.var95 === 'number' &&
    typeof st.median_terminal === 'number'
  )
}

function load(): Scenario[] {
  try {
    const raw = window.localStorage.getItem(SCENARIO_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as { v?: unknown; items?: unknown }
    if (parsed?.v !== 1 || !Array.isArray(parsed.items)) return []
    return parsed.items.filter(isScenario).slice(-MAX_SCENARIOS)
  } catch {
    return []
  }
}

/** Writes the list; false when storage is unavailable or full (the items then stay in memory only). */
function persist(items: Scenario[]): boolean {
  try {
    window.localStorage.setItem(SCENARIO_KEY, JSON.stringify({ v: 1, items }))
    return true
  } catch {
    return false
  }
}

let seq = 0
function newId(): string {
  seq += 1
  return `sc${Date.now().toString(36)}${seq.toString(36)}`
}

function nextLabel(items: Scenario[]): string {
  let max = 0
  for (const it of items) {
    const m = /^Scenario (\d+)$/.exec(it.label)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `Scenario ${max + 1}`
}

export const useScenarioStore = create<ScenarioState>()((set, get) => {
  const apply = (items: Scenario[], compareId: string | null) => {
    set({ items, compareId: compareId && items.some((i) => i.id === compareId) ? compareId : null, persisted: persist(items) })
  }
  return {
    items: load(),
    compareId: null,
    persisted: true,
    save: (r, query, label) => {
      const q = r.quantiles
      const sc: Scenario = {
        id: newId(),
        label: label?.trim() || nextLabel(get().items),
        savedAt: new Date().toISOString(),
        runId: r.run_id,
        symbol: r.data.symbol,
        engine: r.engine,
        horizon: r.horizon_days,
        nPaths: r.n_paths,
        seed: r.seed,
        isSample: r.data.is_sample === true,
        S0: r.S0,
        futureDates: [...r.future_dates],
        quantiles: { p05: [...q.p05], p25: [...q.p25], p50: [...q.p50], p75: [...q.p75], p95: [...q.p95] },
        stats: { p_up: r.stats.p_up, var95: r.stats.var95, median_terminal: r.stats.median_terminal },
        query,
      }
      const items = [...get().items, sc].slice(-MAX_SCENARIOS)
      apply(items, get().compareId)
      return sc
    },
    remove: (id) => apply(get().items.filter((i) => i.id !== id), get().compareId),
    rename: (id, label) => {
      const text = label.trim()
      if (!text) return
      apply(get().items.map((i) => (i.id === id ? { ...i, label: text } : i)), get().compareId)
    },
    setCompareId: (compareId) => set({ compareId: compareId && get().items.some((i) => i.id === compareId) ? compareId : null }),
    clear: () => apply([], null),
  }
})

/**
 * The overlay for a saved scenario. The same symbol and start price give prices as saved. A different start price of the
 * same symbol scales every value by current.S0 / sc.S0 (scaled: true). A different symbol gives null.
 */
export function compareOverlay(sc: Scenario, current: { S0: number; symbol: string }): CompareOverlay | null {
  if (sc.symbol.trim().toUpperCase() !== current.symbol.trim().toUpperCase()) return null
  const same = sc.S0 === current.S0
  if (!same && !(sc.S0 > 0 && Number.isFinite(current.S0))) return null
  const k = same ? 1 : current.S0 / sc.S0
  const m = (a: number[]) => (same ? [...a] : a.map((v) => v * k))
  return {
    label: sc.label,
    isSample: sc.isSample === true,
    futureDates: [...sc.futureDates],
    p05: m(sc.quantiles.p05),
    p50: m(sc.quantiles.p50),
    p95: m(sc.quantiles.p95),
    scaled: !same,
  }
}
