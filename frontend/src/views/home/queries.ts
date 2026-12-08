import { useQuery } from '@tanstack/react-query'
import { api, type SimRequest } from '../../api/client'

/** Watchlist symbols. A symbol the backend cannot serve shows its own error row; the others still load. */
export const WATCHLIST = ['SPY', 'QQQ', 'GLD', 'TLT', 'BTC-USD'] as const

/** Hero simulation: the app's defaults (GBM, 252 days, 10,000 paths, seed 42, 300 display paths). */
export const heroRequest = (symbol: string): SimRequest => ({
  data: { symbol, source: 'auto' },
  engine: 'gbm',
  horizon_days: 252,
  n_paths: 10000,
  seed: 42,
  display_paths: 300,
})

const FIVE_MIN = 5 * 60_000

export const useAssetData = (symbol: string) =>
  useQuery({ queryKey: ['dash', 'data', symbol], staleTime: FIVE_MIN, retry: false, queryFn: ({ signal }) => api.data({ symbol }, signal) })

export const useHeroSim = (symbol: string) =>
  useQuery({
    queryKey: ['dash', 'hero', symbol],
    staleTime: FIVE_MIN,
    retry: false,
    queryFn: ({ signal }) => api.simulate(heroRequest(symbol), signal),
  })

export const useRunList = () => useQuery({ queryKey: ['runs', 'recent'], queryFn: ({ signal }) => api.runs({ limit: 20 }, signal), staleTime: 15_000 })
export const useHealth = () => useQuery({ queryKey: ['dash', 'health'], queryFn: () => api.health(), staleTime: 30_000, retry: false })
export const useModelCatalogue = () => useQuery({ queryKey: ['dash', 'models'], queryFn: () => api.models(), staleTime: Infinity, retry: false })
export const useEngineCatalogue = () => useQuery({ queryKey: ['engines'], queryFn: () => api.engines(), staleTime: Infinity, retry: false })
export const useStrategies = () => useQuery({ queryKey: ['dash', 'strategies'], queryFn: () => api.backtestStrategies(), staleTime: Infinity, retry: false })
