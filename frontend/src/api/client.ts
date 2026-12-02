import { SNAPSHOT, snapshotFetch } from '../snapshot/replay'
import type { components } from './types'

export type SimRequest = components['schemas']['SimRequest']
export type SimResult = components['schemas']['SimResult']
export type EngineName = NonNullable<SimRequest['engine']>
export type DataSource = NonNullable<NonNullable<SimRequest['data']>['source']>

export type EngineInfo = components['schemas']['EngineInfo']
export type JobAccepted = components['schemas']['JobAccepted']
export type SymbolHit = components['schemas']['SymbolHit']
export type ForecastRequest = components['schemas']['ForecastRequest']
export type Forecast = components['schemas']['Forecast']
export type BacktestRequest = components['schemas']['BacktestRequest']
export type BacktestResult = components['schemas']['BacktestResult']
export type OptimiseRequest = components['schemas']['OptimiseRequest']
export type OptimiseResult = components['schemas']['OptimiseResult']
export type RunSummary = components['schemas']['RunSummary']
export type RunDiff = components['schemas']['RunDiff']
export type RunKind = RunSummary['kind']
export type RunStatus = RunSummary['status']
export type DataSeries = components['schemas']['DataSeries']
export type DataSpec = components['schemas']['DataSpec']
export type Health = components['schemas']['Health']
export type ConsoleInfo = components['schemas']['ConsoleInfo']

/** Body of every POST .../estimate answer. `est_seconds` drives the sync/background choice. */
export type Estimate = { est_seconds: number } & Record<string, unknown>

/** WS /progress/{run_id} message (not in the OpenAPI: WebSocket routes are not described). */
export interface ProgressMsg {
  run_id: string
  seq: number
  status: RunStatus
  pct: number
  stage: string
  message?: string | null
}

/** GET /runs/{id} for a run that has not finished: a small status body instead of the result. */
export interface RunStatusBody {
  run_id: string
  status: RunStatus
  kind: RunKind
  message?: string | null
}

export const API_BASE = '/api'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

/** Turn a FastAPI `detail` (string | pydantic error list) into one readable line. */
export function parseDetail(detail: unknown, fallback: string): string {
  if (typeof detail === 'string' && detail) return detail
  if (Array.isArray(detail) && detail.length > 0) {
    const MAX_SHOWN = 5
    const parts = detail.slice(0, MAX_SHOWN).map((e) => {
      if (typeof e === 'string') return e
      if (e && typeof e === 'object') {
        const { loc, msg } = e as { loc?: unknown; msg?: unknown }
        const where = Array.isArray(loc) ? loc.filter((p) => p !== 'body').join('.') : ''
        const m = typeof msg === 'string' ? msg : JSON.stringify(e)
        return where ? `${where}: ${m}` : m
      }
      return String(e)
    })
    if (detail.length > MAX_SHOWN) parts.push(`and ${detail.length - MAX_SHOWN} more`)
    return parts.join('; ')
  }
  return fallback
}

/** Shown when the API cannot be reached (network error or a proxy 502/503/504 with no API detail). */
export const BACKEND_DOWN =
  'Cannot reach the backend on port 8000. Start it with scripts\\dev.ps1 (or run the backend from backend/ with uvicorn), then retry.'
const BAD_GATEWAY = new Set([502, 503, 504])

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = SNAPSHOT ? await snapshotFetch(path, init) : await fetch(`${API_BASE}${path}`, init)
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw new ApiError(0, 'Request cancelled.')
    throw new ApiError(0, BACKEND_DOWN)
  }
  if (!res.ok) {
    let detail: unknown
    try {
      detail = ((await res.json()) as { detail?: unknown }).detail
    } catch {
      /* non-JSON error body */
    }
    // A dead backend behind the Vite proxy answers 502/503/504, usually without a JSON detail.
    if (BAD_GATEWAY.has(res.status) && !(typeof detail === 'string' && detail) && !Array.isArray(detail)) {
      throw new ApiError(res.status, BACKEND_DOWN)
    }
    throw new ApiError(res.status, parseDetail(detail, `Request failed (${res.status})`))
  }
  return (await res.json()) as T
}

const post = <T>(path: string, body: unknown, signal?: AbortSignal) =>
  request<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })

const BG = '?background=true'

/** True when `x` is the small in-progress body of GET /runs/{id} rather than a finished result. */
export function isRunStatusBody(x: unknown): x is RunStatusBody {
  if (!x || typeof x !== 'object') return false
  const o = x as Record<string, unknown>
  const allowed = new Set(['run_id', 'status', 'kind', 'message'])
  return typeof o.run_id === 'string' && typeof o.status === 'string' && Object.keys(o).every((k) => allowed.has(k))
}

export const api = {
  simulate: async (req: SimRequest, signal?: AbortSignal): Promise<SimResult> => {
    const r = await post<SimResult | JobAccepted>('/simulate', req, signal)
    if (r && typeof r === 'object' && 'quantiles' in r) return r
    throw new ApiError(502, 'Unexpected response from /simulate (no result returned).')
  },
  simulateEstimate: (req: SimRequest, signal?: AbortSignal) => post<Estimate>('/simulate/estimate', req, signal),
  simulateBackground: (req: SimRequest, signal?: AbortSignal) => post<JobAccepted>(`/simulate${BG}`, req, signal),

  forecast: (req: ForecastRequest, signal?: AbortSignal) => post<Forecast>('/forecast', req, signal),
  forecastBackground: (req: ForecastRequest, signal?: AbortSignal) => post<JobAccepted>(`/forecast${BG}`, req, signal),
  forecastEstimate: (req: ForecastRequest, signal?: AbortSignal) => post<Estimate>('/forecast/estimate', req, signal),
  models: () => request<Record<string, unknown>[]>('/models'),
  origins: (runId: string, p: { model?: string; offset?: number; limit?: number } = {}) => {
    const q = new URLSearchParams()
    if (p.model) q.set('model', p.model)
    if (p.offset != null) q.set('offset', String(p.offset))
    if (p.limit != null) q.set('limit', String(p.limit))
    const qs = q.toString()
    return request<unknown>(`/runs/${encodeURIComponent(runId)}/origins${qs ? `?${qs}` : ''}`)
  },

  backtest: (req: BacktestRequest, signal?: AbortSignal) => post<BacktestResult>('/backtest', req, signal),
  backtestBackground: (req: BacktestRequest, signal?: AbortSignal) => post<JobAccepted>(`/backtest${BG}`, req, signal),
  backtestEstimate: (req: BacktestRequest, signal?: AbortSignal) => post<Estimate>('/backtest/estimate', req, signal),
  backtestModes: () => request<unknown>('/backtest/modes'),
  backtestStrategies: () => request<unknown>('/backtest/strategies'),
  backtestScenarios: () => request<unknown>('/backtest/scenarios'),

  optimise: (req: OptimiseRequest, signal?: AbortSignal) => post<OptimiseResult>('/optimise', req, signal),
  optimiseBackground: (req: OptimiseRequest, signal?: AbortSignal) => post<JobAccepted>(`/optimise${BG}`, req, signal),
  optimiseEstimate: (req: OptimiseRequest, signal?: AbortSignal) => post<Estimate>('/optimise/estimate', req, signal),
  trials: (runId: string, p: { offset?: number; limit?: number; full?: boolean } = {}) => {
    const q = new URLSearchParams()
    if (p.offset != null) q.set('offset', String(p.offset))
    if (p.limit != null) q.set('limit', String(p.limit))
    if (p.full) q.set('full', 'true')
    const qs = q.toString()
    return request<unknown>(`/runs/${encodeURIComponent(runId)}/trials${qs ? `?${qs}` : ''}`)
  },

  runs: (p: { kind?: RunKind; limit?: number } = {}, signal?: AbortSignal) => {
    const q = new URLSearchParams()
    if (p.kind) q.set('kind', p.kind)
    if (p.limit != null) q.set('limit', String(p.limit))
    const qs = q.toString()
    return request<RunSummary[]>(`/runs${qs ? `?${qs}` : ''}`, { signal })
  },
  /** Finished run: the stored result; unfinished: a RunStatusBody (see isRunStatusBody). */
  run: <T = unknown>(runId: string, signal?: AbortSignal) =>
    request<T | RunStatusBody>(`/runs/${encodeURIComponent(runId)}`, { signal }),
  runDiff: (a: string, b: string) =>
    request<RunDiff>(`/runs/${encodeURIComponent(a)}/diff/${encodeURIComponent(b)}`),
  cancelRun: (runId: string) =>
    request<{ run_id: string; status: RunStatus; cancelled: boolean }>(
      `/runs/${encodeURIComponent(runId)}/cancel`,
      { method: 'POST' },
    ),

  symbols: (q: string, signal?: AbortSignal) =>
    request<SymbolHit[]>(`/symbols?q=${encodeURIComponent(q)}`, { signal }),
  data: (p: { symbol: string; start?: string | null; end?: string | null; source?: DataSource }, signal?: AbortSignal) => {
    const q = new URLSearchParams({ symbol: p.symbol })
    if (p.start) q.set('start', p.start)
    if (p.end) q.set('end', p.end)
    if (p.source) q.set('source', p.source)
    return request<DataSeries>(`/data?${q.toString()}`, { signal })
  },
  engines: () => request<EngineInfo[]>('/engines'),
  health: () => request<Record<string, unknown>>('/health'),
  console: () => request<ConsoleInfo>('/console'),
}
