import type { Forecast } from '../../api/client'
import { fmtNumber, fmtPct } from '../../lib/format'
import { MISSING, modelName } from '../../lib/words'
import { categorical, fullTokens, plotBaseLayout, readThemeTokens, withAlpha, type ThemeTokens } from '../plotTheme'
import type { PlotSpec } from '../usePlotly'

/** Nominal coverage of the 90% interval the API reports as `coverage90`. */
export const NOMINAL_COVERAGE = 0.9

export type Family = 'Baseline' | 'Diffusion and jumps' | 'GARCH volatility' | 'Resampling' | 'Regime switching' | 'Levy processes' | 'Other'

export const FAMILIES: Family[] = ['Baseline', 'Diffusion and jumps', 'GARCH volatility', 'Resampling', 'Regime switching', 'Levy processes', 'Other']

const FAMILY_OF: Record<string, Family> = {
  random_walk: 'Baseline', drift: 'Baseline', hist_mean: 'Baseline',
  gbm: 'Diffusion and jumps', merton: 'Diffusion and jumps', heston: 'Diffusion and jumps',
  garch: 'GARCH volatility', gjr_garch: 'GARCH volatility', egarch: 'GARCH volatility',
  bootstrap_iid: 'Resampling', bootstrap_block: 'Resampling', fhs: 'Resampling',
  hmm: 'Regime switching',
  vg: 'Levy processes', nig: 'Levy processes',
}

/** Engine family of a model name. 'mc:gbm' (a Monte Carlo engine scored in the forecast lab) is the family of 'gbm'. */
export function modelFamily(model: string): Family {
  const key = model.startsWith('mc:') ? model.slice(3) : model
  return FAMILY_OF[key] ?? 'Other'
}

/** Family colour from the categorical tokens, so a family keeps one colour in every chart. Baseline is the neutral text colour. */
export function familyColor(f: Family, t: ThemeTokens): string {
  if (f === 'Baseline') return fullTokens(t).textDim
  const idx: Record<Exclude<Family, 'Baseline'>, number> = {
    'Diffusion and jumps': 1, 'GARCH volatility': 0, Resampling: 2, 'Regime switching': 5, 'Levy processes': 6, Other: 4,
  }
  return categorical(t, idx[f])
}

/** |coverage - nominal|: 0 is perfectly calibrated, bigger is worse (in either direction). */
export function coverageError(coverage: number | null | undefined, nominal = NOMINAL_COVERAGE): number | null {
  return coverage == null || !Number.isFinite(coverage) ? null : Math.abs(coverage - nominal)
}

/**
 * Mean relative width of the 90% band: mean over every forecast point of (hi90 - lo90) / |point|.
 * A scale-free "how wide is the model's uncertainty". null when there is no usable point.
 */
export function relativeBandWidth(series: { point: number[]; lo90: number[]; hi90: number[] }[]): number | null {
  let s = 0
  let n = 0
  for (const ser of series) {
    const m = Math.min(ser.point.length, ser.lo90.length, ser.hi90.length)
    for (let i = 0; i < m; i++) {
      const p = ser.point[i]
      const w = ser.hi90[i] - ser.lo90[i]
      if (!Number.isFinite(p) || p === 0 || !Number.isFinite(w)) continue
      s += w / Math.abs(p)
      n++
    }
  }
  return n > 0 ? s / n : null
}

export interface CalPoint {
  model: string
  family: Family
  crps: number
  coverage: number
  /** |coverage90 - 0.9| as a fraction. */
  covErr: number
  /** Mean relative 90% band width as a fraction of the forecast; null when the API sent no band series. */
  bandWidth: number | null
  nOrigins: number
}

/** One point per scored model that has both a CRPS and a coverage from the API. */
export function calibrationPoints(fc: Pick<Forecast, 'scores' | 'series'>): CalPoint[] {
  const out: CalPoint[] = []
  for (const s of fc.scores) {
    const err = coverageError(s.coverage90)
    if (s.crps == null || !Number.isFinite(s.crps) || err === null || s.coverage90 == null) continue
    out.push({
      model: s.model,
      family: modelFamily(s.model),
      crps: s.crps,
      coverage: s.coverage90,
      covErr: err,
      bandWidth: relativeBandWidth(fc.series.filter((x) => x.model === s.model)),
      nOrigins: s.n_origins,
    })
  }
  return out
}

export function calibrationSummary(points: CalPoint[]): string {
  if (points.length === 0) return 'No scored models.'
  const best = points.reduce((a, b) => (b.crps < a.crps ? b : a))
  return `${points.length} models scored. Lowest Continuous Ranked Probability Score ${fmtNumber(best.crps, { dp: 4 })} (${modelName(best.model)}), coverage error ${fmtNumber(best.covErr * 100, { dp: 1 })} points.`
}

/**
 * 2D scatter: Continuous Ranked Probability Score (x) against coverage error (y), marker size by 90% band width,
 * one trace per engine family, coloured with the family token.
 */
export function calibrationFigure(points: CalPoint[], tokens: ThemeTokens = readThemeTokens()): PlotSpec | null {
  if (points.length === 0) return null
  const t = fullTokens(tokens)
  const base = plotBaseLayout(t)
  const families = FAMILIES.filter((f) => points.some((p) => p.family === f))
  const widths = points.map((p) => p.bandWidth).filter((w): w is number => w !== null)
  const wMax = widths.length ? Math.max(...widths) : 0
  const data = families.map((f) => {
    const ps = points.filter((p) => p.family === f)
    return {
      type: 'scatter', mode: 'markers+text', name: f, legendgroup: f,
      x: ps.map((p) => p.crps), y: ps.map((p) => p.covErr * 100),
      text: ps.map((p) => modelName(p.model)), textposition: 'top center', textfont: { color: t.textDim, size: 12 },
      marker: {
        color: withAlpha(familyColor(f, t), 0.9), line: { color: t.borderStrong, width: 1 },
        size: ps.map((p) => (p.bandWidth !== null && wMax > 0 ? 10 + 22 * (p.bandWidth / wMax) : 14)),
      },
      customdata: ps.map((p) => [p.coverage * 100, p.nOrigins, p.bandWidth === null ? MISSING : fmtPct(p.bandWidth)]),
      hovertemplate: '<b>%{text}</b><br>Score %{x:.4f}<br>coverage error %{y:.1f} points (coverage %{customdata[0]:.0f}%)<br>band width %{customdata[2]}<br>based on %{customdata[1]} forecast origins<extra></extra>',
    }
  })
  return {
    data,
    layout: {
      ...base, autosize: true, showlegend: true, hovermode: 'closest',
      legend: { ...base.legend, orientation: 'h', x: 0, y: 1.14 },
      margin: { l: 64, r: 24, t: 24, b: 56 },
      xaxis: { ...base.xaxis, title: { text: 'Continuous Ranked Probability Score, lower is better', font: { color: t.textDim } }, rangemode: 'tozero' },
      yaxis: { ...base.yaxis, title: { text: 'Coverage error (points off 90%)', font: { color: t.textDim } }, rangemode: 'tozero' },
      uirevision: 'compare-cal',
    },
  }
}

export function calibrationCsv(points: CalPoint[]): string {
  const esc = (v: unknown) => (v == null ? '' : String(v))
  return [['model', 'family', 'crps', 'coverage90', 'coverage_error', 'band_width_rel', 'n_origins'].join(','),
    ...points.map((p) => [p.model, p.family, p.crps, p.coverage, p.covErr, p.bandWidth, p.nOrigins].map(esc).join(','))].join('\n')
}
