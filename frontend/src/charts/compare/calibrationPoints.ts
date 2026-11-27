import type { Forecast } from '../../api/client'
import { MISSING, modelName } from '../../lib/words'
import { fullTokens, plotBaseLayout, readThemeTokens, sceneLayout, withAlpha, type ThemeTokens } from '../plotTheme'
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

/** Family colour from the categorical palette (colour-blind safe), so a family keeps one colour in every chart. */
export function familyColor(f: Family, t: ThemeTokens): string {
  const full = fullTokens(t)
  if (f === 'Baseline') return full.textDim
  const idx: Record<Exclude<Family, 'Baseline'>, number> = {
    'Diffusion and jumps': 1, 'GARCH volatility': 0, Resampling: 2, 'Regime switching': 5, 'Levy processes': 6, Other: 4,
  }
  return full.c[idx[f]] ?? full.c[0]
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

/** The 3D view needs a band width on at least two points (otherwise the z axis says nothing). */
export function has3d(points: CalPoint[]): boolean {
  return points.filter((p) => p.bandWidth !== null).length >= 2
}

export function calibrationSummary(points: CalPoint[]): string {
  if (points.length === 0) return 'No scored models.'
  const best = points.reduce((a, b) => (b.crps < a.crps ? b : a))
  return `${points.length} models scored. Lowest Continuous Ranked Probability Score ${best.crps.toFixed(4)} (${modelName(best.model)}), coverage error ${(best.covErr * 100).toFixed(1)} points.`
}

const pct1 = (v: number) => `${(v * 100).toFixed(1)}%`

/**
 * 2D: CRPS (x) against coverage error (y), marker size by band width.
 * 3D: CRPS (x), coverage error (y), band width (z), labelled points coloured by engine family.
 * `webgl: false` always draws the 2D version.
 */
export function calibrationFigure(points: CalPoint[], opts: { mode: '2d' | '3d'; webgl: boolean }, tokens: ThemeTokens = readThemeTokens()): PlotSpec | null {
  if (points.length === 0) return null
  const t = fullTokens(tokens)
  const base = plotBaseLayout(t)
  const threeD = opts.mode === '3d' && opts.webgl && has3d(points)
  const families = FAMILIES.filter((f) => points.some((p) => p.family === f))
  const dim = (c: string) => withAlpha(c, 0.9)
  const widths = points.map((p) => p.bandWidth).filter((w): w is number => w !== null)
  const wMax = widths.length ? Math.max(...widths) : 0

  if (threeD) {
    const data = families.map((f) => {
      const ps = points.filter((p) => p.family === f && p.bandWidth !== null)
      return {
        type: 'scatter3d', mode: 'markers+text', name: f, legendgroup: f,
        x: ps.map((p) => p.crps), y: ps.map((p) => p.covErr * 100), z: ps.map((p) => (p.bandWidth as number) * 100),
        text: ps.map((p) => modelName(p.model)), textposition: 'top center', textfont: { color: t.text, size: 11, family: t.fontSans },
        marker: { size: 8, color: familyColor(f, t), opacity: 0.95, line: { color: t.text, width: 1 } },
        customdata: ps.map((p) => [p.coverage * 100, p.nOrigins]),
        hovertemplate: '<b>%{text}</b><br>Score %{x:.4f}<br>coverage error %{y:.1f} points (coverage %{customdata[0]:.0f}%)<br>band width %{z:.1f}% of forecast<br>based on %{customdata[1]} forecast origins<extra></extra>',
      }
    }).filter((d) => d.x.length > 0)
    const sc = sceneLayout(t)
    const title = (text: string, ax: object) => ({ ...ax, title: { ...(ax as { title: object }).title, text } })
    return {
      data,
      layout: {
        ...base, autosize: true, showlegend: true,
        legend: { ...base.legend, orientation: 'h', x: 0, y: 0 },
        margin: { l: 0, r: 0, t: 8, b: 0 },
        scene: {
          ...sc,
          xaxis: title('Continuous Ranked Probability Score, lower is better', sc.xaxis),
          yaxis: title('Coverage error (points off 90%)', sc.yaxis),
          zaxis: title('90% band width (% of forecast)', sc.zaxis),
        },
        uirevision: 'compare-cal-3d',
      },
    }
  }

  const data = families.map((f) => {
    const ps = points.filter((p) => p.family === f)
    return {
      type: 'scatter', mode: 'markers+text', name: f, legendgroup: f,
      x: ps.map((p) => p.crps), y: ps.map((p) => p.covErr * 100),
      text: ps.map((p) => modelName(p.model)), textposition: 'top center', textfont: { color: t.textDim, size: 11 },
      marker: {
        color: dim(familyColor(f, t)), line: { color: t.text, width: 1 },
        size: ps.map((p) => (p.bandWidth !== null && wMax > 0 ? 10 + 22 * (p.bandWidth / wMax) : 14)),
      },
      customdata: ps.map((p) => [p.coverage * 100, p.nOrigins, p.bandWidth === null ? MISSING : pct1(p.bandWidth)]),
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
      uirevision: 'compare-cal-2d',
    },
  }
}

export function calibrationCsv(points: CalPoint[]): string {
  const esc = (v: unknown) => (v == null ? '' : String(v))
  return [['model', 'family', 'crps', 'coverage90', 'coverage_error', 'band_width_rel', 'n_origins'].join(','),
    ...points.map((p) => [p.model, p.family, p.crps, p.coverage, p.covErr, p.bandWidth, p.nOrigins].map(esc).join(','))].join('\n')
}
