import { useQuery } from '@tanstack/react-query'
import { api, type SimRequest } from '../../api/client'

/** Watchlist symbols. A symbol the backend cannot serve shows its own error row; the others still load. */
export const WATCHLIST = ['SPY', 'QQQ', 'GLD', 'TLT', 'BTC-USD'] as const

/** Look-ahead choices on the dashboard hero, in trading days. 252 is the app default. */
export const HORIZONS = [
  { value: '63', label: '3 months' },
  { value: '252', label: '1 year' },
  { value: '756', label: '3 years' },
] as const
export type HorizonValue = (typeof HORIZONS)[number]['value']

/** Hero simulation: the app's defaults (GBM, 10,000 paths, seed 42, 300 display paths) over the chosen horizon (default 252 days). */
export const heroRequest = (symbol: string, horizon = 252): SimRequest => ({
  data: { symbol, source: 'auto' },
  engine: 'gbm',
  horizon_days: horizon,
  n_paths: 10000,
  seed: 42,
  display_paths: 300,
})

const FIVE_MIN = 5 * 60_000

export const useAssetData = (symbol: string) =>
  useQuery({ queryKey: ['dash', 'data', symbol], staleTime: FIVE_MIN, retry: false, queryFn: ({ signal }) => api.data({ symbol }, signal) })

export const useHeroSim = (symbol: string, horizon = 252) =>
  useQuery({
    queryKey: ['dash', 'hero', symbol, horizon],
    staleTime: FIVE_MIN,
    retry: false,
    queryFn: ({ signal }) => api.simulate(heroRequest(symbol, horizon), signal),
  })

export const useRunList = () => useQuery({ queryKey: ['runs', 'recent'], queryFn: ({ signal }) => api.runs({ limit: 20 }, signal), staleTime: 15_000 })
export const useHealth = () => useQuery({ queryKey: ['dash', 'health'], queryFn: () => api.health(), staleTime: 30_000, retry: false })
export const useModelCatalogue = () => useQuery({ queryKey: ['dash', 'models'], queryFn: () => api.models(), staleTime: Infinity, retry: false })
export const useEngineCatalogue = () => useQuery({ queryKey: ['engines'], queryFn: () => api.engines(), staleTime: Infinity, retry: false })
export const useStrategies = () => useQuery({ queryKey: ['dash', 'strategies'], queryFn: () => api.backtestStrategies(), staleTime: Infinity, retry: false })
