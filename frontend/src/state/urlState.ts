import type { DataSource, EngineName } from '../api/client'
import { COPULA_MAX_EXTRA, initialSimState, useSimStore, type CopulaFamily, type SimFormState, type SimUiState, type ViewMode } from './simStore'

export interface SimUrlPatch {
  symbol?: string
  engine?: EngineName
  horizon?: number
  n_paths?: number
  seed?: number
  source?: DataSource
  start?: string
  end?: string
  target?: number
  stop?: number
  antithetic?: boolean
  qmc?: boolean
  copulaSymbols?: string[]
  copulaFamily?: CopulaFamily
  overrides?: Record<string, number>
  viewMode?: ViewMode
  percentile?: number
}

const ENGINES: readonly string[] = ['gbm', 'merton', 'heston', 'garch', 'gjr_garch', 'egarch', 'bootstrap_iid', 'bootstrap_block', 'fhs', 'hmm', 'copula', 'vg', 'nig']
const SOURCES: readonly string[] = ['auto', 'yfinance', 'twelvedata', 'ccxt', 'sample']
const VIEWS: readonly string[] = ['fan', 'paths', 'hist']
const SYMBOL_RE = /^[A-Z0-9.^=/-]{1,20}$/
const INT_RE = /^\d{1,16}$/
const NUM_RE = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const PARAM_KEY_RE = /^[a-z_]{1,24}$/

function parseInt10(v: string, lo: number, hi: number): number | null {
  if (!INT_RE.test(v)) return null
  const n = Number(v)
  return Number.isSafeInteger(n) && n >= lo && n <= hi ? n : null
}

function parseNum(v: string): number | null {
  if (!NUM_RE.test(v)) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function validDate(v: string): boolean {
  const m = DATE_RE.exec(v)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const dt = new Date(Date.UTC(y, mo - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d
}

const enc = (v: string) => encodeURIComponent(v).replace(/%2C/gi, ',')

/** Non default inputs as a query string in a fixed key order; '' for the default state. Inputs only, no personal data. */
export function encodeSimQuery(s: SimFormState & SimUiState): string {
  const d = initialSimState
  const out: string[] = []
  const add = (k: string, v: string) => out.push(`${k}=${enc(v)}`)
  const symbol = s.symbol.trim()
  if (symbol !== d.symbol) add('s', symbol)
  if (s.engine !== d.engine) add('e', s.engine)
  if (s.horizon !== d.horizon) add('h', String(s.horizon))
  if (s.n_paths !== d.n_paths) add('n', String(s.n_paths))
  if (s.seed !== d.seed) add('seed', String(s.seed))
  if (s.source !== d.source) add('src', s.source)
  if (s.start) add('from', s.start)
  if (s.end) add('to', s.end)
  if (s.target != null) add('tgt', String(s.target))
  if (s.stop != null) add('stp', String(s.stop))
  if (s.qmc) add('qmc', '1')
  else if (s.antithetic) add('anti', '1')
  if (s.engine === 'copula') {
    if (s.copulaSymbols.length > 0) add('cs', s.copulaSymbols.join(','))
    if (s.copulaFamily !== d.copulaFamily) add('cf', s.copulaFamily)
  }
  for (const k of Object.keys(s.overrides).sort()) {
    const v = s.overrides[k]
    if (Number.isFinite(v)) add(`p.${k}`, String(v))
  }
  if (s.viewMode !== d.viewMode) add('v', s.viewMode)
  if (s.percentile !== d.percentile) add('pct', String(s.percentile))
  return out.join('&')
}

/** Pure. Unknown keys are ignored; invalid values are listed in `rejected` and left out of the patch. */
export function decodeSimQuery(q: string): { patch: SimUrlPatch; run: boolean; rejected: string[] } {
  const patch: SimUrlPatch = {}
  const rejected: string[] = []
  let run = false
  const params = new URLSearchParams(q.replace(/^\?/, ''))
  const get = (k: string) => params.get(k)
  const bad = (k: string) => rejected.push(k)

  const s = get('s')
  if (s !== null) {
    const v = s.trim().toUpperCase()
    if (SYMBOL_RE.test(v)) patch.symbol = v
    else bad('s')
  }
  const e = get('e')
  if (e !== null) {
    if (ENGINES.includes(e)) patch.engine = e as EngineName
    else bad('e')
  }
  const h = get('h')
  if (h !== null) {
    const v = parseInt10(h, 1, 2520)
    if (v === null) bad('h')
    else patch.horizon = v
  }
  const n = get('n')
  if (n !== null) {
    const v = parseInt10(n, 1000, 100000)
    if (v === null) bad('n')
    else patch.n_paths = v
  }
  const seed = get('seed')
  if (seed !== null) {
    const v = parseInt10(seed, 0, Number.MAX_SAFE_INTEGER)
    if (v === null) bad('seed')
    else patch.seed = v
  }
  const src = get('src')
  if (src !== null) {
    if (SOURCES.includes(src)) patch.source = src as DataSource
    else bad('src')
  }
  for (const [k, field] of [['from', 'start'], ['to', 'end']] as const) {
    const v = get(k)
    if (v === null) continue
    if (validDate(v)) patch[field] = v
    else bad(k)
  }
  for (const [k, field] of [['tgt', 'target'], ['stp', 'stop']] as const) {
    const v = get(k)
    if (v === null) continue
    const x = parseNum(v)
    if (x === null || x <= 0) bad(k)
    else patch[field] = x
  }
  const anti = get('anti')
  const qmc = get('qmc')
  let antiOk = false
  if (anti !== null) {
    if (anti === '1') antiOk = true
    else bad('anti')
  }
  if (qmc !== null) {
    if (qmc === '1') patch.qmc = true
    else bad('qmc')
  }
  if (antiOk) {
    if (patch.qmc) bad('anti')
    else patch.antithetic = true
  }
  const copula = patch.engine === 'copula'
  const cs = get('cs')
  if (cs !== null) {
    const list = cs.split(',').map((x) => x.trim().toUpperCase())
    const primary = (patch.symbol ?? initialSimState.symbol).toUpperCase()
    const ok = copula && list.length >= 1 && list.length <= COPULA_MAX_EXTRA && list.every((x) => SYMBOL_RE.test(x) && x !== primary) && new Set(list).size === list.length
    if (ok) patch.copulaSymbols = list
    else bad('cs')
  }
  const cf = get('cf')
  if (cf !== null) {
    if (copula && (cf === 'gaussian' || cf === 'student_t')) patch.copulaFamily = cf
    else bad('cf')
  }
  const overrides: Record<string, number> = {}
  for (const [k, v] of params.entries()) {
    if (!k.startsWith('p.')) continue
    const key = k.slice(2)
    const x = PARAM_KEY_RE.test(key) ? parseNum(v) : null
    if (x === null) bad(k)
    else if (!(key in overrides)) overrides[key] = x
  }
  if (Object.keys(overrides).length > 0) patch.overrides = overrides
  const v = get('v')
  if (v !== null) {
    if (VIEWS.includes(v)) patch.viewMode = v as ViewMode
    else bad('v')
  }
  const pct = get('pct')
  if (pct !== null) {
    const x = parseInt10(pct, 1, 99)
    if (x === null) bad('pct')
    else patch.percentile = x
  }
  const r = get('run')
  if (r !== null) {
    if (r === '1') run = true
    else bad('run')
  }
  return { patch, run, rejected }
}

/** Applies a query through the store actions, in dependency order (symbol and engine clear overrides, so overrides come later). */
export function applySimQuery(q: string): { applied: boolean; run: boolean; rejected: string[] } {
  const { patch, run, rejected } = decodeSimQuery(q)
  const st = useSimStore.getState()
  if (patch.symbol !== undefined) st.setSymbol(patch.symbol)
  if (patch.engine !== undefined) st.setEngine(patch.engine)
  if (patch.source !== undefined) st.setSource(patch.source)
  if (patch.start !== undefined) st.setStart(patch.start)
  if (patch.end !== undefined) st.setEnd(patch.end)
  if (patch.horizon !== undefined) st.setHorizon(patch.horizon)
  if (patch.n_paths !== undefined) st.setNPaths(patch.n_paths)
  if (patch.seed !== undefined) st.setSeed(patch.seed)
  if (patch.antithetic) st.setAntithetic(true)
  if (patch.qmc) st.setQmc(true)
  if (patch.target !== undefined) st.setTarget(patch.target)
  if (patch.stop !== undefined) st.setStop(patch.stop)
  if (patch.copulaSymbols !== undefined) {
    for (const x of useSimStore.getState().copulaSymbols) st.removeCopulaSymbol(x)
    for (const x of patch.copulaSymbols) st.addCopulaSymbol(x)
  }
  if (patch.copulaFamily !== undefined) st.setCopulaFamily(patch.copulaFamily)
  if (patch.overrides) for (const [k, x] of Object.entries(patch.overrides)) st.setOverride(k, x)
  if (patch.viewMode !== undefined) st.setViewMode(patch.viewMode)
  if (patch.percentile !== undefined) st.setPercentile(patch.percentile)
  return { applied: Object.keys(patch).length > 0, run, rejected }
}

/** Text after the first '?' of the hash, or ''. */
export function simQueryFromHash(hash: string = typeof window === 'undefined' ? '' : window.location.hash): string {
  const i = hash.indexOf('?')
  return i < 0 ? '' : hash.slice(i + 1)
}

function currentQuery(): string {
  return encodeSimQuery(useSimStore.getState())
}

/** origin + pathname + '#/simulate' + ('?' + query when not empty). */
export function shareUrl(): string {
  const q = currentQuery()
  return `${window.location.origin}${window.location.pathname}#/simulate${q ? `?${q}` : ''}`
}

/** history.replaceState with the current query. Never fires hashchange; no-op off #/simulate. Keeps a `palette` key. */
export function replaceSimQuery(): void {
  const hash = window.location.hash
  const path = hash.split('?')[0]
  if (path !== '#/simulate' && path !== '#simulate') return
  const palette = new URLSearchParams(simQueryFromHash(hash)).get('palette')
  const parts = [currentQuery()]
  if (palette) parts.push(`palette=${encodeURIComponent(palette)}`)
  const q = parts.filter(Boolean).join('&')
  const next = `${window.location.pathname}${window.location.search}#/simulate${q ? `?${q}` : ''}`
  const cur = `${window.location.pathname}${window.location.search}${hash}`
  if (next !== cur) window.history.replaceState(window.history.state, '', next)
}
