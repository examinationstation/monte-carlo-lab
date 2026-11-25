import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, isRunStatusBody, type SimRequest, type SimResult } from '../../api/client'
import { buildTerrain, type Terrain } from '../../charts/terrain/terrain'

/** The one quick simulation behind the Home hero: SPY, GBM, 126 trading days, fixed seed. Real API call, real data. */
export const HERO_REQUEST: SimRequest = {
  data: { symbol: 'SPY', source: 'auto' },
  engine: 'gbm',
  horizon_days: 126,
  n_paths: 2000,
  seed: 42,
  display_paths: 500,
}

/** First day drawn. Early days are a needle (every path still sits at the start price) that would dwarf the rest. */
export const HERO_START_STEP = 10

/** Reuse a saved run only if its data ends today or on the last trading day (<= 5 calendar days, covers weekends and holidays). */
const MAX_DATA_AGE_DAYS = 5

/** True when a stored result was produced by exactly the Home request and is fresh enough. */
export function matchesHero(r: SimResult, now = Date.now()): boolean {
  const q = r.request
  const want = HERO_REQUEST
  if (!q || !Array.isArray(r.display_paths) || r.display_paths.length === 0) return false
  const same =
    q.data?.symbol === want.data.symbol && (q.data?.source ?? 'auto') === want.data.source && !q.data?.start && !q.data?.end &&
    (q.engine ?? 'gbm') === want.engine && q.horizon_days === want.horizon_days && q.n_paths === want.n_paths &&
    (q.seed ?? 42) === want.seed && (q.display_paths ?? 300) === want.display_paths && !q.antithetic && !q.qmc &&
    !q.target && !q.stop && Object.keys(q.engine_params ?? {}).length === 0
  if (!same) return false
  const age = (now - Date.parse(r.data.last)) / 86_400_000
  return Number.isFinite(age) && age <= MAX_DATA_AGE_DAYS
}

/** Look in Run History for a finished SPY/gbm run with the Home parameters; null when there is none (best effort). */
export async function findReusableRun(): Promise<SimResult | null> {
  try {
    const runs = await api.runs({ kind: 'simulate', limit: 50 })
    const cands = runs
      .filter((r) => r.status === 'done' && r.symbol === HERO_REQUEST.data.symbol && r.method === HERO_REQUEST.engine)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
      .slice(0, 3)
    for (const c of cands) {
      const res = await api.run<SimResult>(c.run_id)
      if (!isRunStatusBody(res) && matchesHero(res as SimResult)) return res as SimResult
    }
  } catch {
    /* fall through to a fresh simulation */
  }
  return null
}

// Cache layers: saved run in Run History first, then simulate only if none exists. Two caches on top: so Home never re-simulates on every visit (each simulate is also saved as a run in Run History):
// a module-level promise (remounts, React StrictMode) and sessionStorage (reloads of the same tab, for 6 hours).
// Retry clears both. The source and date shown on the card come from the cached response itself.
let inflight: Promise<SimResult> | null = null
const CACHE_KEY = 'omega-home-terrain-v1'
const CACHE_MS = 6 * 3600_000

function readCache(): SimResult | null {
  try {
    const raw = JSON.parse(sessionStorage.getItem(CACHE_KEY) ?? 'null') as { at: number; result: SimResult } | null
    if (raw && Date.now() - raw.at < CACHE_MS && Array.isArray(raw.result?.display_paths)) return raw.result
  } catch {
    /* storage unavailable or corrupt */
  }
  return null
}
function writeCache(result: SimResult) {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), result }))
  } catch {
    /* quota or private mode: just skip the cache */
  }
}

export function resetHeroCache() {
  inflight = null
  try {
    sessionStorage.removeItem(CACHE_KEY)
  } catch {
    /* ignore */
  }
}

export interface HeroState {
  status: 'loading' | 'ready' | 'error'
  result: SimResult | null
  terrain: Terrain | null
  error: string | null
  retry: () => void
}

/** Runs the hero simulation once and builds the density terrain from the returned paths. */
export function useTerrain(): HeroState {
  const [result, setResult] = useState<SimResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    inflight ??= (() => {
      const hit = readCache()
      if (hit) return Promise.resolve(hit)
      return findReusableRun()
        .then((saved) => saved ?? api.simulate(HERO_REQUEST))
        .then((r) => (writeCache(r), r))
    })()
    const p = inflight
    p.then(
      (r) => {
        if (!alive) return
        setResult(r)
        setError(null)
      },
      (e: unknown) => {
        inflight = null
        if (alive) setError(e instanceof Error ? e.message : String(e))
      },
    )
    return () => {
      alive = false
    }
  }, [attempt])

  const terrain = useMemo(() => (result ? buildTerrain(result.display_paths, { priceBins: 90, maxTimeBins: 70, startStep: HERO_START_STEP }) : null), [result])
  const retry = useCallback(() => {
    resetHeroCache()
    setError(null)
    setResult(null)
    setAttempt((a) => a + 1)
  }, [])
  const status = error ? 'error' : result ? 'ready' : 'loading'
  return { status, result, terrain, error, retry }
}
