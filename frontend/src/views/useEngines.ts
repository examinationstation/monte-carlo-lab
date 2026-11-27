import { useQuery } from '@tanstack/react-query'
import { api, type EngineInfo } from '../api/client'
import { ENGINE_NAMES, engineName } from '../lib/words'

/** Kept for importers; the names live in the shared dictionary (`src/lib/words.ts`). */
export const ENGINE_LABELS: Record<string, string> = ENGINE_NAMES

/** Full word display name of a simulation engine id. */
export const engineLabel = (name: string) => engineName(name)

/** Engine catalogue from GET /engines, fetched once per session. Empty list while loading or on failure. */
export function useEngines(): EngineInfo[] {
  const q = useQuery({ queryKey: ['engines'], queryFn: () => api.engines(), staleTime: Infinity, retry: false })
  return Array.isArray(q.data) ? q.data : []
}
