import { useRef } from 'react'
import type { SimResult } from '../../api/client'
import { useSimStore } from '../../state/simStore'

/**
 * The fitted (daily) parameters of the selected engine and symbol, for the drift and volatility sliders.
 * `result.params` holds the OVERRIDDEN values after a run with overrides, so the true fit is remembered from the last
 * run of the same engine and data that was made without overrides (the API does not return the unoverridden fit).
 * `exact` is false when no such run was seen: the values are then only "used in the last run".
 */
export function useFittedParams(result: SimResult | undefined): { fit: Record<string, unknown> | undefined; exact: boolean; ppy: number } {
  const engine = useSimStore((s) => s.engine)
  const symbol = useSimStore((s) => s.symbol)
  const fits = useRef<Record<string, Record<string, unknown>>>({})
  const fresh = !!result && result.engine === engine && result.data.symbol.toUpperCase() === symbol.trim().toUpperCase()
  const key = fresh && result ? `${result.engine}|${JSON.stringify(result.request?.data ?? {})}` : null
  if (fresh && result && key) {
    const used = (result.request as { engine_params?: Record<string, unknown> } | undefined)?.engine_params
    if (!used || Object.keys(used).length === 0) fits.current[key] = result.params
  }
  const clean = key ? fits.current[key] : undefined
  return { fit: clean ?? (fresh && result ? result.params : undefined), exact: !!clean, ppy: result?.data.periods_per_year ?? 252 }
}
