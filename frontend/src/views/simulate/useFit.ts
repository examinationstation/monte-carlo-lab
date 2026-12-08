import { useState } from 'react'
import type { SimResult } from '../../api/client'
import { useSimStore } from '../../state/simStore'

/** Remembered fits, newest last; the oldest entry goes when there are more than this. */
export const FIT_CACHE_MAX = 8

type Fits = Map<string, Record<string, unknown>>

/**
 * The fitted (daily) parameters of the selected engine and symbol, for the drift and volatility sliders.
 * `result.params` holds the OVERRIDDEN values after a run with overrides, so the true fit is remembered from the last
 * run of the same engine and data that was made without overrides (the API does not return the unoverridden fit).
 * `exact` is false when no such run was seen: the values are then only "used in the last run".
 */
export function useFittedParams(result: SimResult | undefined): { fit: Record<string, unknown> | undefined; exact: boolean; ppy: number } {
  const engine = useSimStore((s) => s.engine)
  const symbol = useSimStore((s) => s.symbol)
  const [fits, setFits] = useState<Fits>(() => new Map())
  const fresh = !!result && result.engine === engine && result.data.symbol.toUpperCase() === symbol.trim().toUpperCase()
  const key = fresh && result ? `${result.engine}|${JSON.stringify(result.request?.data ?? {})}` : null
  const used = (result?.request as { engine_params?: Record<string, unknown> } | undefined)?.engine_params
  const unoverridden = !used || Object.keys(used).length === 0
  const params = result?.params

  // Remember the fit of a run made without overrides (state adjusted while rendering, no effect needed).
  if (key && params && unoverridden && fits.get(key) !== params) {
    const next = new Map(fits)
    next.delete(key)
    next.set(key, params)
    while (next.size > FIT_CACHE_MAX) next.delete(next.keys().next().value as string)
    setFits(next)
  }

  // A clean result is used directly; otherwise the remembered fit of the same engine and data.
  const clean = key ? (unoverridden && params ? params : fits.get(key)) : undefined
  return { fit: clean ?? (fresh && result ? result.params : undefined), exact: !!clean, ppy: result?.data.periods_per_year ?? 252 }
}
