import type { SimResult } from '../../api/client'
import { annualDrift, annualVol, fmtDays, fmtInt, fmtPct, fmtPrice } from '../../lib/format'
import { fmtDate } from '../../lib/words'

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** "1 year", "3 years" for whole years of trading periods; anything else is `fmtDays` ("100 trading days (0.4 years)"). */
export function horizonWords(days: number, periodsPerYear = 252): string {
  const ppy = finite(periodsPerYear) && periodsPerYear > 0 ? periodsPerYear : 252
  if (finite(days) && days > 0 && days % ppy === 0) {
    const n = days / ppy
    return `${fmtInt(n)} ${n === 1 ? 'year' : 'years'}`
  }
  return fmtDays(days, ppy)
}

/** "In 77 of 100", "Fewer than 1 in 100" or "More than 99 in 100": the share of paths that end higher, as a count out of 100. */
export function outOfHundred(pUp: number): { lead: string; few: boolean; many: boolean } {
  // Thresholds are on the ROUNDED count, so "In 0 of 100" and "In 100 of 100" can never be printed.
  const k = Math.round(pUp * 100)
  if (k <= 0) return { lead: 'Fewer than 1 in 100', few: true, many: false }
  if (k >= 100) return { lead: 'More than 99 in 100', few: false, many: true }
  return { lead: `In ${k} of 100`, few: false, many: false }
}

/**
 * The plain English answer above the numbers, for example
 * "In 77 of 100 simulated paths SPY ends higher after 1 year. Median end price $824.99; 9 in 10 paths end between $600.12 and $1,050.40."
 * Every number comes from the result.
 */
export function verdictText(r: SimResult): string {
  const symbol = r.data.symbol
  const ppy = r.data.periods_per_year
  const when = horizonWords(r.horizon_days, ppy)
  const last = r.future_dates.length - 1
  const p05 = r.quantiles?.p05?.[last]
  const p50 = r.quantiles?.p50?.[last]
  const p95 = r.quantiles?.p95?.[last]
  const median = finite(p50) ? p50 : finite(r.stats.median_terminal) ? r.stats.median_terminal : null
  const pUp = r.stats.p_up
  let first: string
  if (finite(pUp)) {
    const o = outOfHundred(pUp)
    first = o.few || o.many ? `${o.lead} simulated paths end higher for ${symbol} after ${when}.` : `${o.lead} simulated paths ${symbol} ends higher after ${when}.`
  } else {
    first = `${symbol} after ${when}.`
  }
  const parts = [first]
  const tail: string[] = []
  if (median != null) tail.push(`Median end price ${fmtPrice(median)}`)
  if (finite(p05) && finite(p95)) tail.push(`9 in 10 paths end between ${fmtPrice(p05)} and ${fmtPrice(p95)}`)
  if (tail.length > 0) parts.push(`${tail.join('; ')}.`)
  return parts.join(' ')
}

/**
 * The second subtitle line of the fan card: the data window the model was fitted on and the drift and volatility it used.
 * Parameters the engine does not have are left out; "used in this run" replaces "Fitted" wording when overrides were sent.
 */
export function fitWindowText(r: SimResult): string {
  const ppy = r.data.periods_per_year
  const bars = `Fitted on ${fmtInt(r.data.n_bars)} daily bars, ${fmtDate(r.data.first, 'short')} to ${fmtDate(r.data.last, 'short')}.`
  const mu = (r.params as Record<string, unknown> | undefined)?.mu
  const sigma = (r.params as Record<string, unknown> | undefined)?.sigma
  const used = (r.request as { engine_params?: Record<string, unknown> } | undefined)?.engine_params
  const overridden = !!used && Object.keys(used).length > 0
  const bits: string[] = []
  if (finite(mu)) bits.push(`Drift ${fmtPct(annualDrift(mu, ppy))} a year`)
  if (finite(sigma)) bits.push(`${bits.length ? 'volatility' : 'Volatility'} ${fmtPct(annualVol(sigma, ppy))} a year`)
  if (bits.length === 0) return bars
  return `${bars} ${bits.join(', ')}${overridden ? ' used in this run' : ''}.`
}
