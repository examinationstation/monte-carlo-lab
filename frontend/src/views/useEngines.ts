import { useQuery } from '@tanstack/react-query'
import { api, type EngineInfo } from '../api/client'

export const ENGINE_LABELS: Record<string, string> = {
  gbm: 'GBM',
  merton: 'Merton jump-diffusion',
  heston: 'Heston stochastic vol',
  garch: 'GARCH(1,1)',
  gjr_garch: 'GJR-GARCH',
  egarch: 'EGARCH',
  bootstrap_iid: 'IID bootstrap',
  bootstrap_block: 'Block bootstrap',
  fhs: 'Filtered historical sim',
  hmm: 'HMM regimes',
  copula: 'Copula (multi-asset)',
  vg: 'Variance Gamma',
  nig: 'NIG',
}

export const engineLabel = (name: string) => ENGINE_LABELS[name] ?? name

/** Engine catalogue from GET /engines, fetched once per session. Empty list while loading or on failure. */
export function useEngines(): EngineInfo[] {
  const q = useQuery({ queryKey: ['engines'], queryFn: () => api.engines(), staleTime: Infinity, retry: false })
  return Array.isArray(q.data) ? q.data : []
}
