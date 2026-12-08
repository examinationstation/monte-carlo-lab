import type { Forecast } from '../../api/client'
import { MISSING, fmtDate, metricName, modelName, plainWords } from '../../lib/words'
import { fmtNumber, fmtPct as fmtPercent } from '../../lib/format'
import { rowsToCsv } from '../common'

export type Score = Forecast['scores'][number]
export type Series = Forecast['series'][number]

export const BASELINE = 'random_walk'
export const ALPHA = 0.05
export const MIN_CONFORMAL_ORIGINS = 20

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

// ------------------------------------------------------------------ form-side rules
export interface FormShape {
  models: readonly string[]
  horizon: number
  holdout: number
  step: number
  conformal: boolean
  maxOrigins: number
}

/** Same count the backend uses for its estimate: floor((holdout - horizon) / step) + 1, capped by max_origins. */
export function expectedOrigins(horizon: number, holdout: number, step: number, maxOrigins: number): number {
  if (!(holdout > horizon) || !(step > 0)) return 0
  return Math.max(0, Math.min(maxOrigins, Math.floor((holdout - horizon) / step) + 1))
}

/** Warnings shown beside the estimate, before the run. */
export function formWarnings(f: FormShape): string[] {
  const out: string[] = []
  if (f.models.includes('ensemble')) {
    out.push('The ensemble refits every member model at each origin, so it is slow. Expect a long run; it goes to the background.')
  }
  const n = expectedOrigins(f.horizon, f.holdout, f.step, f.maxOrigins)
  if (f.conformal && n < MIN_CONFORMAL_ORIGINS) {
    out.push(
      `Only ${n} origins expected (under ${MIN_CONFORMAL_ORIGINS}) with conformal on: conformal will rarely engage; use step ≤ 5 or a longer holdout.`,
    )
  }
  return out
}

export interface FormNumbers {
  horizon: number | null
  holdout: number | null
  step: number | null
  nSamples: number | null
  maxOrigins: number | null
}

/** Client-side mirror of the ForecastRequest validators. Empty list = valid. */
export function validateForm(symbol: string, start: string, end: string, n: FormNumbers): string[] {
  const errs: string[] = []
  if (!symbol.trim()) errs.push('Enter a symbol.')
  if (start && end && start >= end) errs.push('Start must be before end.')
  const inRange = (v: number | null, lo: number, hi: number) => v != null && Number.isFinite(v) && v >= lo && v <= hi
  if (!inRange(n.horizon, 1, 252)) errs.push('Horizon must be 1 to 252 days.')
  if (!inRange(n.holdout, 20, 2000)) errs.push('Holdout must be 20 to 2000 days.')
  if (!inRange(n.step, 1, 252)) errs.push('Step must be 1 to 252.')
  if (!inRange(n.nSamples, 100, 5000)) errs.push('Samples must be 100 to 5000.')
  if (!inRange(n.maxOrigins, 1, 500)) errs.push('Max origins must be 1 to 500.')
  if (n.horizon != null && n.holdout != null && n.horizon >= n.holdout) errs.push('Horizon must be smaller than the holdout.')
  if (n.step != null && n.holdout != null && n.horizon != null && n.holdout > n.horizon && n.step > n.holdout - n.horizon) {
    errs.push('Step is too large: fewer than one forecast origin.')
  }
  return errs
}

// ------------------------------------------------------------------ significance wording
export type SigKind = 'baseline' | 'better' | 'worse' | 'none' | 'na'

export interface Significance {
  kind: SigKind
  label: string
  /** Passes the Bonferroni-adjusted threshold (only meaningful when kind === 'better') */
  survivesBonferroni: boolean
}

export interface SignificanceReport {
  byModel: Record<string, Significance>
  /** Models compared with the baseline (those with a finite DM p-value) */
  m: number
  /** 0.05 / m, or null when nothing is compared */
  threshold: number | null
  survivors: string[]
  summary: string
}

/**
 * "Significantly better than random walk" requires DM p < 0.05 AND a lower CRPS than the baseline.
 * With m > 1 compared models the Bonferroni threshold 0.05 / m is also reported.
 */
export function analyseSignificance(scores: readonly Score[], baseline = BASELINE): SignificanceReport {
  const rw = scores.find((s) => s.model === baseline)
  const rwCrps = rw?.crps
  const compared = scores.filter((s) => s.model !== baseline && finite(s.dm_pvalue))
  const m = compared.length
  const threshold = m > 0 ? ALPHA / m : null
  const byModel: Record<string, Significance> = {}
  const survivors: string[] = []
  let anySig = false
  for (const s of scores) {
    if (s.model === baseline) {
      byModel[s.model] = { kind: 'baseline', label: 'baseline', survivesBonferroni: false }
      continue
    }
    const p = s.dm_pvalue
    if (!finite(p)) {
      byModel[s.model] = { kind: 'na', label: 'no test available', survivesBonferroni: false }
      continue
    }
    const sig = p < ALPHA
    const lower = finite(s.crps) && finite(rwCrps) ? s.crps < rwCrps : false
    const higher = finite(s.crps) && finite(rwCrps) ? s.crps > rwCrps : false
    if (sig && lower) {
      const survives = threshold != null && p < threshold
      if (survives) survivors.push(s.model)
      anySig = true
      byModel[s.model] = { kind: 'better', label: 'significantly better than random walk', survivesBonferroni: survives }
    } else if (sig && higher) {
      anySig = true
      byModel[s.model] = { kind: 'worse', label: 'significantly worse than random walk', survivesBonferroni: false }
    } else {
      byModel[s.model] = { kind: 'none', label: 'no significant difference', survivesBonferroni: false }
    }
  }
  const parts: string[] = []
  if (m === 0) parts.push('No Diebold Mariano test is available against random walk.')
  else if (!anySig) parts.push('No significant difference from random walk (Diebold Mariano p value at or above 0.05 for every model).')
  if (m > 1 && threshold != null) {
    parts.push(
      `Bonferroni adjusted threshold for ${m} models: 0.05/${m} = ${fmtNumber(threshold, { dp: 4 })}. ` +
        (survivors.length > 0 ? `Surviving: ${survivors.map(modelName).join(', ')}.` : 'No model survives the correction.'),
    )
  }
  return { byModel, m, threshold, survivors, summary: parts.join(' ') }
}

// ------------------------------------------------------------------ conformal
export function conformalStatus(s: Score, requested: boolean): string {
  const y = s.conformal_n_records ?? 0
  const x = s.conformal_n_applied ?? 0
  if (!requested) return 'conformal off'
  if (y === 0) return 'conformal not run'
  const base = `applied to ${x} of ${y} origins`
  return x === 0 ? `${base} (needs at least ${MIN_CONFORMAL_ORIGINS} prior origins; scored raw)` : base
}

// ------------------------------------------------------------------ warnings
export function allWarnings(f: Forecast): string[] {
  const out: string[] = []
  const add = (w: string) => {
    if (!out.includes(w)) out.push(w)
  }
  ;(f.warnings ?? []).forEach(add)
  ;(f.data?.warnings ?? []).forEach(add)
  for (const s of f.scores ?? []) (s.warnings ?? []).forEach((w) => add(`${modelName(s.model)}: ${w}`))
  return out.map((w) => plainWords(w, false))
}

// ------------------------------------------------------------------ number formatting
export const fmt = (v: number | null | undefined, d = 4): string => fmtNumber(v, { dp: d })
export const fmtPct = (v: number | null | undefined, d = 1): string => fmtPercent(v, { dp: d })
export const fmtP = (v: number | null | undefined): string => (finite(v) && v < 0.0001 ? '<0.0001' : fmtNumber(v, { dp: 4 }))

/** Short full word description of a run for the gallery caption, for example "4 models, 5 day horizon". */
export function forecastRunLabel(f: Pick<Forecast, 'scores' | 'request'>): string {
  const n = f.scores?.length ?? 0
  return `${n} ${n === 1 ? 'model' : 'models'}, ${f.request?.horizon_days ?? 'unknown'} day horizon`
}

// ------------------------------------------------------------------ leaderboard table
export const LEADERBOARD_HEADERS = [
  'Model', metricName('crps'), metricName('rmse'), metricName('mae'), `${metricName('mape')} (percent)`, metricName('directional_accuracy'),
  'Coverage of the 90 percent band (expected 0.90)', 'Coverage of the 50 percent band (expected 0.50)',
  metricName('winkler90'), 'Diebold Mariano statistic', 'Diebold Mariano p value', 'Lower score than Random Walk', 'Verdict against Random Walk',
]

export function sortScores(scores: readonly Score[]): Score[] {
  return [...scores].sort((a, b) => {
    const ax = finite(a.crps) ? a.crps : Infinity
    const bx = finite(b.crps) ? b.crps : Infinity
    return ax - bx
  })
}

export function beatsLabel(s: Score): string {
  if (s.model === BASELINE) return 'baseline'
  if (s.beats_random_walk == null) return MISSING
  return s.beats_random_walk ? 'Yes' : 'No'
}

export function leaderboardRows(scores: readonly Score[], sig: SignificanceReport): string[][] {
  return sortScores(scores).map((s) => {
    const g = sig.byModel[s.model]
    const label = g ? g.label + (g.kind === 'better' && sig.m > 1 ? (g.survivesBonferroni ? ' (survives Bonferroni)' : ' (fails Bonferroni)') : '') : ''
    return [
      modelName(s.model), fmt(s.crps), fmt(s.rmse), fmt(s.mae), fmt(s.mape, 2), fmtPct(s.directional_accuracy),
      fmt(s.coverage90, 3), fmt(s.coverage50, 3), fmt(s.winkler90), fmt(s.dm_stat, 3), fmtP(s.dm_pvalue), beatsLabel(s), label,
    ]
  })
}

/** CSV of raw (unrounded) values */
export function leaderboardCsv(scores: readonly Score[], sig: SignificanceReport): string {
  const head = ['model', 'n_origins', 'crps', 'rmse', 'mae', 'mape_pct', 'directional_accuracy', 'coverage90', 'expected_coverage90',
    'coverage50', 'expected_coverage50', 'winkler90', 'pinball', 'dm_stat', 'dm_pvalue', 'lower_crps_than_rw', 'significance']
  return rowsToCsv([
    head,
    ...sortScores(scores).map((s) => [
      s.model, s.n_origins, s.crps, s.rmse, s.mae, s.mape, s.directional_accuracy, s.coverage90, 0.9, s.coverage50, 0.5,
      s.winkler90, s.pinball, s.dm_stat, s.dm_pvalue, s.beats_random_walk, sig.byModel[s.model]?.label,
    ]),
  ])
}

export function conformalRows(scores: readonly Score[], requested: boolean): string[][] {
  return scores.map((s) => [modelName(s.model), conformalStatus(s, requested)])
}

// ------------------------------------------------------------------ chart CSVs
export function modelsVsActualCsv(f: Pick<Forecast, 'actual_dates' | 'actual' | 'series'>): string {
  const head = ['date', 'actual']
  for (const s of f.series) head.push(...['point', 'lo90', 'hi90', 'lo50', 'hi50'].map((k) => `${s.model}_${k}`))
  const dates: string[] = []
  const seen = new Set<string>()
  const add = (d: string) => {
    if (!seen.has(d)) {
      seen.add(d)
      dates.push(d)
    }
  }
  f.actual_dates.forEach(add)
  f.series.forEach((s) => s.dates.forEach(add))
  dates.sort()
  const actual = new Map(f.actual_dates.map((d, i) => [d, f.actual[i]]))
  const idx = f.series.map((s) => new Map(s.dates.map((d, i) => [d, i])))
  const rows: unknown[][] = [head]
  for (const d of dates) {
    const r: unknown[] = [d, actual.get(d)]
    f.series.forEach((s, k) => {
      const i = idx[k].get(d)
      for (const key of ['point', 'lo90', 'hi90', 'lo50', 'hi50'] as const) r.push(i == null ? undefined : s[key][i])
    })
    rows.push(r)
  }
  return rowsToCsv(rows)
}

export function pitCsv(scores: readonly Score[]): string {
  const withHist = scores.filter((s) => (s.pit_hist?.length ?? 0) > 0)
  const nb = Math.max(0, ...withHist.map((s) => s.pit_hist!.length))
  return rowsToCsv([
    ['bin_lo', 'bin_hi', ...withHist.map((s) => s.model)],
    ...Array.from({ length: nb }, (_, i) => [i / nb, (i + 1) / nb, ...withHist.map((s) => s.pit_hist![i])]),
  ])
}

export function crpsHorizonCsv(scores: readonly Score[]): string {
  const withH = scores.filter((s) => (s.crps_by_horizon?.length ?? 0) > 0)
  const n = Math.max(0, ...withH.map((s) => s.crps_by_horizon!.length))
  return rowsToCsv([
    ['horizon', ...withH.map((s) => s.model)],
    ...Array.from({ length: n }, (_, i) => [i + 1, ...withH.map((s) => s.crps_by_horizon![i])]),
  ])
}

// ------------------------------------------------------------------ per-origin drill-down
export interface OriginRow {
  origin: string
  actual: number | null
  point: number | null
  crps: number | null
  pit: number | null
}

export interface OriginsPage {
  total: number
  offset: number
  rows: OriginRow[]
  /** Whole-run per-origin losses (the API returns them unpaginated) */
  losses: { origin: string[]; crps: number[]; pit: number[] }
}

const num = (v: unknown): number | null => (finite(v) ? v : null)
const last = (a: unknown): number | null => (Array.isArray(a) && a.length > 0 ? num(a[a.length - 1]) : null)

/** Narrow GET /runs/{id}/origins (typed `unknown`) for one model. Returns null when the shape is unrecognised. */
export function parseOrigins(raw: unknown, model: string): OriginsPage | null {
  if (!raw || typeof raw !== 'object') return null
  const models = (raw as { models?: unknown }).models
  if (!models || typeof models !== 'object') return null
  const m = (models as Record<string, unknown>)[model]
  if (!m || typeof m !== 'object') return null
  const mm = m as Record<string, unknown>
  const lossesRaw = (mm.per_origin_losses ?? {}) as Record<string, unknown>
  const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
  const losses = {
    origin: arr(lossesRaw.origin).map(String),
    crps: arr(lossesRaw.crps).map((v) => (finite(v) ? v : NaN)),
    pit: arr(lossesRaw.pit).map((v) => (finite(v) ? v : NaN)),
  }
  const byOrigin = new Map(losses.origin.map((o, i) => [o, i]))
  const records = arr(mm.records)
  const rows: OriginRow[] = records.map((r) => {
    const rec = (r ?? {}) as Record<string, unknown>
    const origin = String(rec.origin ?? '')
    const i = byOrigin.get(origin)
    return {
      origin,
      actual: last(rec.actual),
      point: last(rec.point),
      crps: i == null ? null : num(losses.crps[i]),
      pit: i == null ? null : num(losses.pit[i]),
    }
  })
  const off = (raw as { offset?: unknown }).offset
  return {
    total: finite(mm.n_origins_total) ? mm.n_origins_total : records.length,
    offset: finite(off) ? off : 0,
    rows,
    losses,
  }
}

export const ORIGIN_HEADERS = [
  'Forecast origin', 'Actual (cumulative log return)', 'Point forecast (cumulative log return)', 'Error', metricName('crps'), 'Probability integral transform',
]

export function originTableRows(rows: readonly OriginRow[]): string[][] {
  return rows.map((r) => [
    fmtDate(r.origin.slice(0, 10), 'short'), fmt(r.actual, 5), fmt(r.point, 5),
    r.actual != null && r.point != null ? fmt(r.actual - r.point, 5) : MISSING, fmt(r.crps, 5), fmt(r.pit, 3),
  ])
}

export function originsCsv(rows: readonly OriginRow[]): string {
  return rowsToCsv([
    ['origin', 'actual_cum_log_return', 'point_cum_log_return', 'error', 'crps', 'pit'],
    ...rows.map((r) => [r.origin, r.actual, r.point, r.actual != null && r.point != null ? r.actual - r.point : null, r.crps, r.pit]),
  ])
}

export function originLossCsv(losses: OriginsPage['losses']): string {
  return rowsToCsv([['origin', 'crps', 'pit'], ...losses.origin.map((o, i) => [o, losses.crps[i], losses.pit[i]])])
}

// ------------------------------------------------------------------ plain-English wording (Wave 8)
/** DM p-value in everyday words. `kind` (from analyseSignificance) says which way a significant result points. */
export function dmPhrase(p: number | null | undefined, kind?: SigKind): string {
  if (!finite(p)) return kind === 'baseline' ? 'the baseline itself' : 'no test available'
  if (p < 0.01) return kind === 'worse' ? 'significant at 1% (worse)' : 'significant at 1%'
  if (p < ALPHA) return kind === 'worse' ? 'significant at 5% (worse)' : 'significant at 5%'
  if (p < 0.1) return 'weak evidence only (p under 0.10)'
  return 'not significant'
}

export interface BeatCounts {
  /** Models other than the baseline that have a score */
  compared: number
  /** Of those, how many have a lower CRPS than random walk (the API's beats_random_walk flag) */
  beating: number
  /** Of those, how many are significantly better by DM p < 0.05 and lower CRPS */
  significant: number
}

export function countBeating(scores: readonly Score[], sig: SignificanceReport, baseline = BASELINE): BeatCounts {
  const others = scores.filter((s) => s.model !== baseline)
  return {
    compared: others.length,
    beating: others.filter((s) => s.beats_random_walk === true).length,
    significant: others.filter((s) => sig.byModel[s.model]?.kind === 'better').length,
  }
}

/** Relative CRPS improvement of the best non-baseline model over the baseline: (rw - best) / rw. null when not computable. */
export function crpsImprovement(scores: readonly Score[], baseline = BASELINE): { model: string; value: number } | null {
  const rw = scores.find((s) => s.model === baseline)
  if (!rw || !finite(rw.crps) || rw.crps <= 0) return null
  let best: Score | null = null
  for (const s of scores) {
    if (s.model === baseline || !finite(s.crps)) continue
    if (!best || s.crps < best.crps!) best = s
  }
  if (!best) return null
  return { model: best.model, value: (rw.crps - best.crps!) / rw.crps }
}

/** Largest gap between a PIT bin's share of origins and the uniform share 1/n (0 = perfectly flat). null for an empty histogram. */
export function pitMaxGap(hist: readonly number[] | null | undefined): number | null {
  if (!hist || hist.length === 0) return null
  const total = hist.reduce((a, b) => a + b, 0)
  if (!(total > 0)) return null
  const u = 1 / hist.length
  return Math.max(...hist.map((h) => Math.abs(h / total - u)))
}
