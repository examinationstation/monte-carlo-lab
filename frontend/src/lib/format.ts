/**
 * The one place numbers become text (Wave 13, docs/design-system.md section 6).
 *
 * Rules: en-US (comma thousands, point decimal); a true minus sign (U+2212, never a hyphen); a plus only on request
 * (`sign: 'always'`, for changes); every missing value (null, undefined, NaN, Infinity) gives `MISSING`; never a dash.
 * No `toFixed`, `toLocaleString` or `Intl.NumberFormat` outside this file.
 */
import { MINUS, MISSING } from './words'

export { MINUS, MISSING } from './words'

export type SignMode = 'auto' | 'always' | 'never'
export interface NumOpts {
  dp?: number
  sign?: SignMode
  compact?: boolean
}

const finite = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n)

const plainCache = new Map<string, Intl.NumberFormat>()
/** Grouped, fixed decimals (min = max = dp), or up to dp decimals when `trim`. */
function nf(dp: number, trim = false, grouping = true): Intl.NumberFormat {
  const key = `${dp}|${trim}|${grouping}`
  let f = plainCache.get(key)
  if (!f) {
    f = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: trim ? 0 : dp,
      maximumFractionDigits: dp,
      useGrouping: grouping,
    })
    plainCache.set(key, f)
  }
  return f
}

function clampDp(dp: number | undefined, fallback: number): number {
  return Math.min(10, Math.max(0, Math.trunc(dp ?? fallback)))
}

/** Sign prefix for a value whose absolute text is `body`; a value that rounds to zero never carries a sign. */
function signOf(n: number, body: string, mode: SignMode): string {
  if (mode === 'never') return ''
  if (!/[1-9]/.test(body)) return ''
  if (n < 0) return MINUS
  return mode === 'always' ? '+' : ''
}

const UNITS: { div: number; suffix: string }[] = [
  { div: 1e3, suffix: 'k' },
  { div: 1e6, suffix: 'M' },
  { div: 1e9, suffix: 'B' },
  { div: 1e12, suffix: 'T' },
]

/** 12300 gives "12.3k", 2480000 gives "2.48M". Up to `dp` decimals, trailing zeros trimmed. Below 1000 it is a plain number. */
function compactBody(abs: number, dp: number): string {
  if (abs < 1000) return nf(dp, true, false).format(abs)
  let i = 0
  while (i < UNITS.length - 1 && abs >= UNITS[i + 1].div) i++
  let text = nf(dp, true, false).format(abs / UNITS[i].div)
  // 999.96k rounds to "1000" at this unit: step up one unit so it reads "1M".
  if (Number(text) >= 1000 && i < UNITS.length - 1) {
    i++
    text = nf(dp, true, false).format(abs / UNITS[i].div)
  }
  return text + UNITS[i].suffix
}

/** A plain number, `dp` decimals (default 2). `compact` gives 12.3k, 4.5B. */
export function fmtNumber(n: number | null | undefined, o: NumOpts = {}): string {
  if (!finite(n)) return MISSING
  const dp = clampDp(o.dp, 2)
  const abs = Math.abs(n)
  const body = o.compact ? compactBody(abs, o.dp === undefined ? 1 : dp) : nf(dp).format(abs)
  return signOf(n, body, o.sign ?? 'auto') + body
}

/** A whole number with thousands separators: 100,000. */
export function fmtInt(n: number | null | undefined): string {
  if (!finite(n)) return MISSING
  const body = nf(0).format(Math.abs(n))
  return signOf(n, body, 'auto') + body
}

const symbolCache = new Map<string, string>()
function currencySymbol(code: string): string {
  let s = symbolCache.get(code)
  if (s === undefined) {
    try {
      const parts = new Intl.NumberFormat('en-US', { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' }).formatToParts(0)
      s = parts.find((p) => p.type === 'currency')?.value ?? '$'
    } catch {
      s = '$'
    }
    symbolCache.set(code, s)
  }
  return s
}

/** A price: `$1,234.50`, `−$12.30`; at 1,000,000 and above `$2.48M`, `$3.1B`. The minus goes before the symbol. */
export function fmtPrice(n: number | null | undefined, o: NumOpts & { currency?: string } = {}): string {
  if (!finite(n)) return MISSING
  const sym = currencySymbol(o.currency ?? 'USD')
  const abs = Math.abs(n)
  const body = o.compact || abs >= 1e6 ? compactBody(abs, o.dp === undefined ? 2 : clampDp(o.dp, 2)) : nf(clampDp(o.dp, 2)).format(abs)
  return signOf(n, body, o.sign ?? 'auto') + sym + body
}

/** Compact number or price: `$12.3k`, `4.5B`. `dp` (default 1) is the most decimals shown. */
export function fmtCompact(n: number | null | undefined, o: { currency?: boolean; dp?: number } = {}): string {
  if (!finite(n)) return MISSING
  const abs = Math.abs(n)
  const body = compactBody(abs, clampDp(o.dp, 1))
  return signOf(n, body, 'auto') + (o.currency ? currencySymbol('USD') : '') + body
}

/** A fraction as a percent: `fmtPct(0.1234)` gives `12.3%`. 1 decimal by default. */
export function fmtPct(fraction: number | null | undefined, o: NumOpts = {}): string {
  if (!finite(fraction)) return MISSING
  const dp = clampDp(o.dp, 1)
  const pct = fraction * 100
  const abs = Math.abs(pct)
  const body = o.compact ? compactBody(abs, dp) : nf(dp).format(abs)
  return signOf(pct, body, o.sign ?? 'auto') + body + '%'
}

/**
 * A probability (a fraction): 1 decimal; below 0.1 % shows `<0.1%` and above 99.9 % shows `>99.9%`, because an estimate
 * is never certain. With `exact: true` (counted from paths, such as `p_up`) exactly 0 and 1 show `0.0%` and `100.0%`.
 */
export function fmtProb(p: number | null | undefined, o: { dp?: number; exact?: boolean } = {}): string {
  if (!finite(p)) return MISSING
  const dp = clampDp(o.dp, 1)
  const q = Math.min(1, Math.max(0, p))
  if (o.exact && q === 0) return nf(dp).format(0) + '%'
  if (o.exact && q === 1) return nf(dp).format(100) + '%'
  const pct = q * 100
  const step = Math.pow(10, -dp)
  if (pct < step) return '<' + nf(dp).format(step) + '%'
  if (pct > 100 - step) return '>' + nf(dp).format(100 - step) + '%'
  return nf(dp).format(pct) + '%'
}

/** A ratio such as Sharpe: `1.20`. */
export function fmtRatio(n: number | null | undefined, dp = 2): string {
  return fmtNumber(n, { dp })
}

/**
 * A horizon: 252 periods per year (equities) says "trading days", 365 (crypto, trades every day) says "days".
 * `fmtDays(504)` gives `504 trading days (2.0 years)`; `fmtDays(730, 365)` gives `730 days (2.0 years)`.
 */
export function fmtDays(days: number | null | undefined, periodsPerYear = 252): string {
  if (!finite(days)) return MISSING
  const ppy = finite(periodsPerYear) && periodsPerYear > 0 ? periodsPerYear : 252
  const d = Math.round(days)
  const years = nf(1).format(Math.abs(days) / ppy)
  const noun = periodsPerYear === 365 ? 'day' : 'trading day'
  const dayWord = Math.abs(d) === 1 ? noun : noun + 's'
  const yearWord = years === '1.0' ? 'year' : 'years'
  return `${fmtInt(d)} ${dayWord} (${years} ${yearWord})`
}

/** A seed or run number: no thousands separator. Set it in `font-mono`. */
export function fmtSeed(n: number | null | undefined): string {
  if (!finite(n)) return MISSING
  return nf(0, false, false).format(Math.trunc(n))
}

/** `5` gives "5th percentile", `50` gives "median", `1` gives "1st percentile". */
export function fmtPercentile(p: number): string {
  if (!finite(p)) return MISSING
  if (p === 50) return 'median'
  if (!Number.isInteger(p)) return `${nf(1, true, false).format(p)}th percentile`
  const mod100 = p % 100
  const mod10 = p % 10
  const suffix = mod100 >= 11 && mod100 <= 13 ? 'th' : mod10 === 1 ? 'st' : mod10 === 2 ? 'nd' : mod10 === 3 ? 'rd' : 'th'
  return `${nf(0, false, false).format(p)}${suffix} percentile`
}

/** Daily arithmetic drift to annual: mu * periods per year. */
export function annualDrift(muDaily: number, ppy: number): number {
  return muDaily * ppy
}
/** Annual drift back to daily. */
export function dailyDrift(muAnnual: number, ppy: number): number {
  return muAnnual / ppy
}
/** Daily volatility to annual: sigma * sqrt(periods per year). */
export function annualVol(sigmaDaily: number, ppy: number): number {
  return sigmaDaily * Math.sqrt(ppy)
}
/** Annual volatility back to daily. */
export function dailyVol(sigmaAnnual: number, ppy: number): number {
  return sigmaAnnual / Math.sqrt(ppy)
}

/**
 * A number to `sig` significant figures with trailing zeros dropped: 14.9000001 gives "14.9". No grouping.
 * Very small or large values keep JavaScript's exponent form. `ascii: true` uses a hyphen minus, for the text of an
 * `<input type="number">` (the only place a hyphen is allowed); otherwise the minus is U+2212.
 */
export function fmtSig(v: number | null | undefined, sig: number, o: { ascii?: boolean } = {}): string {
  if (!finite(v)) return MISSING
  const s = String(Number(v.toPrecision(Math.min(21, Math.max(1, Math.trunc(sig))))))
  return o.ascii ? s : s.replace('-', MINUS)
}
