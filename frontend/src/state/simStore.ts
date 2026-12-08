import { create } from 'zustand'
import type { DataSource, EngineName, SimRequest } from '../api/client'

export const HORIZON_MAX = 2520
export const N_PATHS_MIN = 1000
export const N_PATHS_MAX = 100000
/** API rule: n_paths * horizon_days above this is a 422. */
export const MAX_CELLS = 50_000_000

export interface SimFormState {
  symbol: string
  start: string | null
  end: string | null
  source: DataSource
  engine: EngineName
  n_paths: number
  horizon: number
  seed: number
  antithetic: boolean
  qmc: boolean
  target: number | null
  stop: number | null
  display_paths: number
  /** Extra symbols for multi-asset (copula) engines. */
  copulaSymbols: string[]
  copulaFamily: CopulaFamily
  /** User edits of fitted params -> request.engine_params. Cleared on engine/symbol change. */
  overrides: Record<string, number>
}

/** Main chart mode: the percentile fan or the individual display paths. */
export type ViewMode = 'fan' | 'paths' | 'hist'

/** A price bin of the outcome histogram: [lo, hi), or [lo, hi] when it is the last bin. */
export interface SelectedRange {
  lo: number
  hi: number
  bin: number
  last: boolean
}

/**
 * UI only state of the simulator. It lives in this store so the view survives a switch of page, but it is NEVER read by
 * `toRequest()`: changing any of it cannot change a request body.
 */
export interface SimUiState {
  viewMode: ViewMode
  /** Percentile marked on the outcome histogram (5, 25, 50, 75, 95 or any value from 1 to 99). */
  percentile: number
  /** Price level the histogram reports the chance of ending below. null: use the request target, if any. */
  outcomeTarget: number | null
  /** Re run 400 ms after the last committed change (never for background sized runs). */
  autoUpdate: boolean
  /** Histogram bin chosen by the user; highlights the display paths that end in it. Cleared on a new run. */
  selectedRange: SelectedRange | null
  /** Overlay the scenario chosen in the scenario store on the fan. */
  compareOn: boolean
}

export type CopulaFamily = NonNullable<SimRequest['copula_family']>
export const COPULA_MAX_EXTRA = 9
export const MULTI_ASSET_ENGINE: EngineName = 'copula'

export interface SimActions {
  setViewMode: (v: ViewMode) => void
  setPercentile: (v: number) => void
  setOutcomeTarget: (v: number | null) => void
  setAutoUpdate: (v: boolean) => void
  setSelectedRange: (r: SelectedRange | null) => void
  setCompareOn: (v: boolean) => void
  /**
   * Back to the plain inputs: clears overrides, target and stop; horizon 252, n_paths 10000, antithetic and qmc off.
   * Keeps symbol, engine, source, dates, copula settings and seed.
   */
  resetInputs: () => void
  addCopulaSymbol: (v: string) => void
  removeCopulaSymbol: (v: string) => void
  setCopulaFamily: (v: CopulaFamily) => void
  setOverride: (key: string, value: number) => void
  resetOverride: (key: string) => void
  setSymbol: (v: string) => void
  setStart: (v: string | null) => void
  setEnd: (v: string | null) => void
  setSource: (v: DataSource) => void
  setEngine: (v: EngineName) => void
  setNPaths: (v: number) => void
  setHorizon: (v: number) => void
  setSeed: (v: number) => void
  /** Turning one on turns the other off. */
  setAntithetic: (v: boolean) => void
  setQmc: (v: boolean) => void
  setTarget: (v: number | null) => void
  setStop: (v: number | null) => void
  reset: () => void
  toRequest: () => SimRequest
}

export const initialUiState: SimUiState = { viewMode: 'fan', percentile: 50, outcomeTarget: null, autoUpdate: true, selectedRange: null, compareOn: false }

export const initialSimState: SimFormState & SimUiState = {
  ...initialUiState,
  symbol: 'SPY',
  start: null,
  end: null,
  source: 'auto',
  engine: 'gbm',
  n_paths: 10000,
  horizon: 252,
  seed: 42,
  antithetic: false,
  qmc: false,
  target: null,
  stop: null,
  display_paths: 300,
  copulaSymbols: [],
  copulaFamily: 'gaussian',
  overrides: {},
}

export const useSimStore = create<SimFormState & SimUiState & SimActions>()((set, get) => ({
  ...initialSimState,
  setViewMode: (viewMode) => set({ viewMode }),
  setPercentile: (percentile) => set({ percentile }),
  setOutcomeTarget: (outcomeTarget) => set({ outcomeTarget }),
  setAutoUpdate: (autoUpdate) => set({ autoUpdate }),
  setSelectedRange: (selectedRange) => set({ selectedRange }),
  setCompareOn: (compareOn) => set({ compareOn }),
  resetInputs: () =>
    set({ overrides: {}, target: null, stop: null, horizon: 252, n_paths: 10000, antithetic: false, qmc: false }),
  addCopulaSymbol: (v) => {
    const sym = v.trim().toUpperCase()
    const { copulaSymbols, symbol } = get()
    if (!sym || sym === symbol.trim().toUpperCase() || copulaSymbols.includes(sym)) return
    if (copulaSymbols.length >= COPULA_MAX_EXTRA) return
    set({ copulaSymbols: [...copulaSymbols, sym] })
  },
  removeCopulaSymbol: (v) => set({ copulaSymbols: get().copulaSymbols.filter((x) => x !== v) }),
  setCopulaFamily: (copulaFamily) => set({ copulaFamily }),
  setOverride: (key, value) => set({ overrides: { ...get().overrides, [key]: value } }),
  resetOverride: (key) => {
    const { [key]: _drop, ...rest } = get().overrides
    set({ overrides: rest })
  },
  setSymbol: (symbol) => set({ symbol, overrides: {} }),
  setStart: (start) => set({ start: start || null }),
  setEnd: (end) => set({ end: end || null }),
  setSource: (source) => set({ source }),
  // Engine change clears variance-reduction flags (support differs per engine) and param overrides.
  setEngine: (engine) => set({ engine, antithetic: false, qmc: false, overrides: {} }),
  setNPaths: (n) => set({ n_paths: Math.min(N_PATHS_MAX, Math.max(N_PATHS_MIN, Math.round(n))) }),
  setHorizon: (h) => set({ horizon: Math.min(HORIZON_MAX, Math.max(1, Math.floor(h))) }),
  setSeed: (seed) => set({ seed }),
  setAntithetic: (antithetic) => set(antithetic ? { antithetic, qmc: false } : { antithetic }),
  setQmc: (qmc) => set(qmc ? { qmc, antithetic: false } : { qmc }),
  setTarget: (target) => set({ target }),
  setStop: (stop) => set({ stop }),
  reset: () => set({ ...initialSimState }),
  toRequest: () => {
    const s = get()
    const data: SimRequest['data'] = { symbol: s.symbol.trim(), source: s.source }
    if (s.start) data.start = s.start
    if (s.end) data.end = s.end
    const req: SimRequest = {
      data,
      engine: s.engine,
      horizon_days: s.horizon,
      n_paths: s.n_paths,
      seed: s.seed,
      antithetic: s.antithetic && !s.qmc,
      qmc: s.qmc,
      display_paths: s.display_paths,
    }
    if (s.target != null) req.target = s.target
    if (s.stop != null) req.stop = s.stop
    if (Object.keys(s.overrides).length > 0) req.engine_params = { ...s.overrides }
    if (s.engine === MULTI_ASSET_ENGINE) {
      req.copula_symbols = [...s.copulaSymbols]
      req.copula_family = s.copulaFamily
    }
    return req
  },
}))
