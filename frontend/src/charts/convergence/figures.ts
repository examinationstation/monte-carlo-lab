import { plotBaseLayout, readThemeTokens, withAlpha, type ThemeTokens } from '../plotTheme'
import { rowsToCsv } from '../common'
import type { PlotSpec } from '../usePlotly'

export interface ConvPoint {
  n: number
  mean: number
  std_error: number
}

/** 1/sqrt(n) reference anchored at the first point: se0 * sqrt(n0 / n). */
export function referenceSE(points: ConvPoint[]): number[] {
  if (points.length === 0) return []
  const { n: n0, std_error: se0 } = points[0]
  return points.map((p) => se0 * Math.sqrt(n0 / p.n))
}

/** Variance-reduction factor of a run versus a baseline: Var(base) / Var(run) = (SE_base / SE_run)^2. */
export function varianceReduction(seBase: number, seRun: number): number | null {
  if (!Number.isFinite(seBase) || !Number.isFinite(seRun) || seRun <= 0 || seBase < 0) return null
  return (seBase / seRun) ** 2
}

function lastPoint(points: ConvPoint[] | null | undefined): ConvPoint | null {
  if (!points || points.length === 0) return null
  return points.reduce((a, b) => (b.n >= a.n ? b : a))
}

/** Std error of the mean terminal price from the last (largest-n) convergence point. */
export function tailStdError(points: ConvPoint[] | null | undefined): number | null {
  const p = lastPoint(points)
  return p && Number.isFinite(p.std_error) ? p.std_error : null
}

export function tailMean(points: ConvPoint[] | null | undefined): number | null {
  const p = lastPoint(points)
  return p && Number.isFinite(p.mean) ? p.mean : null
}

/** Sample mean, sample standard deviation (n-1) and coefficient of variation sd/|mean|. */
export function spread(values: number[]): { n: number; mean: number; sd: number; cv: number | null } {
  const n = values.length
  if (n === 0) return { n: 0, mean: NaN, sd: NaN, cv: null }
  const mean = values.reduce((a, b) => a + b, 0) / n
  const sd = n > 1 ? Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : NaN
  const cv = Number.isFinite(sd) && mean !== 0 ? sd / Math.abs(mean) : null
  return { n, mean, sd, cv }
}

const usable = (pts: ConvPoint[]) => pts.filter((p) => p.n > 0 && Number.isFinite(p.std_error) && p.std_error > 0)

/** Log scales on both axes: standard error against the number of paths, with the one over square root of n reference. */
export function seFigure(points: ConvPoint[], t: ThemeTokens = readThemeTokens()): PlotSpec | null {
  const pts = usable(points)
  if (pts.length === 0) return null
  const base = plotBaseLayout(t)
  const data = [
    {
      type: 'scatter', mode: 'lines+markers', name: 'Standard error', x: pts.map((p) => p.n), y: pts.map((p) => p.std_error),
      line: { color: t.accent, width: 2.5 }, marker: { size: 8, color: t.accent, line: { color: t.bg, width: 1.5 } }, hovertemplate: 'Paths %{x:,}<br>Standard error %{y:.4g}<extra></extra>',
    },
    {
      type: 'scatter', mode: 'lines', name: 'Reference slope, one over the square root of n, anchored at the first point', x: pts.map((p) => p.n), y: referenceSE(pts),
      line: { color: t.c[0], width: 1.5, dash: 'dash' }, hovertemplate: 'Paths %{x:,}<br>Reference %{y:.4g}<extra></extra>',
    },
  ]
  const layout = {
    ...base, autosize: true, hovermode: 'x unified', showlegend: true,
    legend: { ...base.legend, orientation: 'h', x: 0, y: 1.12 },
    xaxis: { ...base.xaxis, type: 'log', dtick: 1, tickformat: ',d', exponentformat: 'none', title: { text: 'Number of paths', font: { color: t.textDim } } },
    yaxis: { ...base.yaxis, type: 'log', dtick: 'D2', tickformat: '.2~g', exponentformat: 'none', title: { text: 'Standard error of the mean end price', font: { color: t.textDim } } },
    uirevision: 'conv-se',
  }
  return { data, layout }
}

/** Mean terminal price ± 2 SE against n_paths (log x). */
export function meanBandFigure(points: ConvPoint[], t: ThemeTokens = readThemeTokens()): PlotSpec | null {
  const pts = points.filter((p) => p.n > 0 && Number.isFinite(p.mean) && Number.isFinite(p.std_error))
  if (pts.length === 0) return null
  const base = plotBaseLayout(t)
  const x = pts.map((p) => p.n)
  const data = [
    { type: 'scatter', mode: 'lines', name: 'Mean plus two standard errors', x, y: pts.map((p) => p.mean + 2 * p.std_error), line: { color: withAlpha(t.accent, 0.6), width: 1 }, hovertemplate: 'Paths %{x:,}<br>Upper edge %{y:,.2f}<extra></extra>' },
    { type: 'scatter', mode: 'lines', name: 'Mean minus two standard errors', x, y: pts.map((p) => p.mean - 2 * p.std_error), line: { color: withAlpha(t.accent, 0.6), width: 1 }, fill: 'tonexty', fillcolor: withAlpha(t.accent, 0.2), hovertemplate: 'Paths %{x:,}<br>Lower edge %{y:,.2f}<extra></extra>' },
    { type: 'scatter', mode: 'lines+markers', name: 'Mean', x, y: pts.map((p) => p.mean), line: { color: t.text, width: 2.5 }, marker: { size: 7, color: t.accent, line: { color: t.bg, width: 1.5 } }, hovertemplate: 'Paths %{x:,}<br>Mean %{y:,.2f}<extra></extra>' },
  ]
  const layout = {
    ...base, autosize: true, hovermode: 'x unified', showlegend: true,
    legend: { ...base.legend, orientation: 'h', x: 0, y: 1.12 },
    xaxis: { ...base.xaxis, type: 'log', dtick: 1, tickformat: ',d', exponentformat: 'none', title: { text: 'Number of paths', font: { color: t.textDim } } },
    yaxis: { ...base.yaxis, tickformat: ',.2f', title: { text: 'Mean end price', font: { color: t.textDim } } },
    uirevision: 'conv-mean',
  }
  return { data, layout }
}

export interface NamedSeries {
  name: string
  points: ConvPoint[]
}

/** Std error vs n for several runs (pseudo / antithetic / QMC) on one log-log plot. */
export function compareFigure(series: NamedSeries[], t: ThemeTokens = readThemeTokens()): PlotSpec | null {
  const withData = series.map((s) => ({ ...s, points: usable(s.points) })).filter((s) => s.points.length > 0)
  if (withData.length === 0) return null
  const base = plotBaseLayout(t)
  const colors = [t.c[1], t.c[0], t.c[2], t.c[4]]
  const dashes = ['solid', 'dash', 'dot', 'dashdot']
  const data = withData.map((s, i) => ({
    type: 'scatter', mode: 'lines+markers', name: s.name, x: s.points.map((p) => p.n), y: s.points.map((p) => p.std_error),
    line: { color: colors[i % colors.length], width: 2, dash: dashes[i % dashes.length] }, marker: { size: 5 },
    hovertemplate: `${s.name}: paths %{x:,}, standard error %{y:.4g}<extra></extra>`,
  }))
  const layout = {
    ...base, autosize: true, hovermode: 'x unified', showlegend: true,
    legend: { ...base.legend, orientation: 'h', x: 0, y: 1.12 },
    xaxis: { ...base.xaxis, type: 'log', dtick: 1, tickformat: ',d', exponentformat: 'none', title: { text: 'Number of paths', font: { color: t.textDim } } },
    yaxis: { ...base.yaxis, type: 'log', dtick: 'D2', tickformat: '.2~g', exponentformat: 'none', title: { text: 'Standard error of the mean end price', font: { color: t.textDim } } },
    uirevision: 'conv-compare',
  }
  return { data, layout }
}

export interface SeedMetric {
  key: string
  label: string
  values: number[]
  /** plotly tickformat */
  format: string
}

/** One box + all points panel per metric (different units, so separate y axes side by side). */
export function seedFigure(metrics: SeedMetric[], t: ThemeTokens = readThemeTokens()): PlotSpec | null {
  const ms = metrics.filter((m) => m.values.length > 0)
  if (ms.length === 0) return null
  const base = plotBaseLayout(t)
  const gap = 0.08
  const w = (1 - gap * (ms.length - 1)) / ms.length
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const layout: any = { ...base, autosize: true, showlegend: false, hovermode: 'closest', uirevision: 'conv-seeds', margin: { l: 56, r: 16, t: 36, b: 36 } }
  const data = ms.map((m, i) => {
    const sfx = i === 0 ? '' : String(i + 1)
    const dom: [number, number] = [i * (w + gap), i * (w + gap) + w]
    layout[`xaxis${sfx}`] = { ...base.xaxis, domain: dom, anchor: `y${sfx}`, showticklabels: false }
    layout[`yaxis${sfx}`] = { ...base.yaxis, anchor: `x${sfx}`, tickformat: m.format, title: { text: m.label, font: { color: t.textDim } } }
    return {
      type: 'box', name: m.label, y: m.values, boxpoints: 'all', jitter: 0.5, pointpos: 0,
      xaxis: `x${sfx}`, yaxis: `y${sfx}`,
      line: { color: t.accent }, fillcolor: withAlpha(t.accent, 0.2), marker: { color: t.c[1], size: 7 },
      hovertemplate: `${m.label}: %{y}<extra></extra>`,
    }
  })
  return { data, layout }
}

export function seCsv(points: ConvPoint[]): string {
  const ref = referenceSE(points)
  return rowsToCsv([['n', 'mean', 'std_error', 'ref_1_over_sqrt_n'], ...points.map((p, i) => [p.n, p.mean, p.std_error, ref[i]])])
}

export function seedCsv(seeds: number[], metrics: SeedMetric[]): string {
  return rowsToCsv([['seed', ...metrics.map((m) => m.key)], ...seeds.map((s, i) => [s, ...metrics.map((m) => m.values[i])])])
}
