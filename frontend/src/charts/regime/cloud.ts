import { fullTokens, plotBaseLayout, readThemeTokens, sceneLayout, withAlpha, type ThemeTokens } from '../plotTheme'
import { regimeColor, regimeName } from '../RegimeChart'
import { fmtDate, fmtRange } from '../../lib/words'
import type { PlotSpec } from '../usePlotly'
import type { AlignedHistory } from './figures'

/** Rolling window (bars) for the volatility axis of the regime cloud. */
export const ROLL_WINDOW = 20

/** Log returns of a price series: out[0] is null (no previous bar), out[i] = ln(c[i] / c[i-1]); null for non-positive prices. */
export function logReturns(close: number[]): (number | null)[] {
  return close.map((c, i) => (i === 0 || !(c > 0) || !(close[i - 1] > 0) ? null : Math.log(c / close[i - 1])))
}

/**
 * Rolling SAMPLE standard deviation (n-1) of `window` consecutive values.
 * out[i] is defined once a full window of non-null values ends at i, null before that.
 */
export function rollingStd(values: (number | null)[], window: number): (number | null)[] {
  const w = Math.max(2, Math.floor(window))
  return values.map((_, i) => {
    if (i < w - 1) return null
    let s = 0
    for (let j = i - w + 1; j <= i; j++) {
      const v = values[j]
      if (v === null || !Number.isFinite(v)) return null
      s += v
    }
    const m = s / w
    let ss = 0
    for (let j = i - w + 1; j <= i; j++) ss += ((values[j] as number) - m) ** 2
    return Math.sqrt(ss / (w - 1))
  })
}

export interface CloudPoint {
  date: string
  /** Log return of the bar, in percent. */
  retPct: number
  /** Rolling volatility of the last `window` bars, annualised, in percent. */
  volPct: number
  /** Index into the regime labels (from the API). */
  state: number
}

/** Return x rolling volatility x time points, one per bar that has a full volatility window. */
export function regimeCloud(h: AlignedHistory, periodsPerYear: number, window = ROLL_WINDOW): CloudPoint[] {
  const r = logReturns(h.close)
  const vol = rollingStd(r, window)
  const out: CloudPoint[] = []
  for (let i = 0; i < h.dates.length; i++) {
    const ri = r[i]
    const vi = vol[i]
    if (ri === null || vi === null) continue
    out.push({ date: h.dates[i], retPct: ri * 100, volPct: vi * Math.sqrt(periodsPerYear) * 100, state: h.states[i] })
  }
  return out
}

/** Expected stay in a state, in bars: 1 / (1 - P(stay)). null for an absorbing or invalid state. */
export function expectedDuration(matrix: number[][], state: number): number | null {
  const p = matrix[state]?.[state]
  if (p === undefined || !Number.isFinite(p) || p < 0 || p >= 1) return null
  return 1 / (1 - p)
}

export function cloudSummary(points: CloudPoint[], labels: string[]): string {
  if (points.length === 0) return 'No bars with a full volatility window.'
  const counts = labels.map((l, s) => `${regimeName(l)} ${points.filter((p) => p.state === s).length}`).join(', ')
  const vols = points.map((p) => p.volPct)
  return `${points.length} bars from ${fmtRange(points[0].date, points[points.length - 1].date)}; annualised rolling volatility from ${Math.min(...vols).toFixed(1)}% to ${Math.max(...vols).toFixed(1)}%. Bars per state: ${counts}.`
}

/** 3D: time (x), daily return (y), rolling volatility (z), coloured by the API's most likely state. 2D fallback without WebGL: volatility against return. */
export function regimeCloudFigure(points: CloudPoint[], labels: string[], opts: { webgl: boolean }, tokens: ThemeTokens = readThemeTokens()): PlotSpec | null {
  if (points.length === 0 || labels.length === 0) return null
  const t = fullTokens(tokens)
  const base = plotBaseLayout(t)
  const colors = labels.map((l, i) => regimeColor(l, i, t))
  const sets = labels.map((l, s) => ({ l: regimeName(l), s, ps: points.filter((p) => p.state === s) })).filter((x) => x.ps.length > 0)

  if (opts.webgl) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any[] = [
      {
        type: 'scatter3d', mode: 'lines', name: 'time path', showlegend: false, hoverinfo: 'skip',
        x: points.map((p) => p.date), y: points.map((p) => p.retPct), z: points.map((p) => p.volPct),
        line: { color: withAlpha(t.text, 0.18), width: 1 },
      },
      ...sets.map(({ l, s, ps }) => ({
        type: 'scatter3d', mode: 'markers', name: l, legendgroup: l,
        x: ps.map((p) => p.date), y: ps.map((p) => p.retPct), z: ps.map((p) => p.volPct),
        marker: { size: 3.5, color: colors[s], opacity: 0.9 },
        hovertemplate: `<b>${l}</b><br>%{x}<br>return %{y:.2f}%<br>volatility %{z:.1f}% a year<extra></extra>`,
      })),
    ]
    const sc = sceneLayout(t)
    const ax = (a: { title: object }, text: string) => ({ ...a, title: { ...a.title, text } })
    return {
      data,
      layout: {
        ...base, autosize: true, showlegend: true,
        legend: { ...base.legend, orientation: 'h', x: 0, y: 0 },
        margin: { l: 0, r: 0, t: 8, b: 0 },
        scene: {
          ...sc,
          xaxis: { ...ax(sc.xaxis, 'Date'), type: 'date', hoverformat: '%d %B %Y' },
          yaxis: ax(sc.yaxis, 'Return per bar (%)'),
          zaxis: ax(sc.zaxis, 'Rolling volatility (% a year)'),
          aspectmode: 'manual', aspectratio: { x: 1.6, y: 1, z: 0.9 },
        },
        uirevision: 'regime-cloud',
      },
    }
  }
  return {
    data: sets.map(({ l, s, ps }) => ({
      type: 'scatter', mode: 'markers', name: l, legendgroup: l,
      x: ps.map((p) => p.volPct), y: ps.map((p) => p.retPct), text: ps.map((p) => fmtDate(p.date)),
      marker: { size: 6, color: colors[s], opacity: 0.8 },
      hovertemplate: `<b>${l}</b><br>%{text}<br>volatility %{x:.1f}% a year<br>return %{y:.2f}%<extra></extra>`,
    })),
    layout: {
      ...base, autosize: true, showlegend: true, hovermode: 'closest',
      legend: { ...base.legend, orientation: 'h', x: 0, y: 1.12 },
      margin: { l: 64, r: 24, t: 24, b: 56 },
      xaxis: { ...base.xaxis, title: { text: 'Rolling volatility (% a year)', font: { color: t.textDim } } },
      yaxis: { ...base.yaxis, title: { text: 'Return per bar (%)', font: { color: t.textDim } } },
      uirevision: 'regime-cloud-2d',
    },
  }
}

export function cloudCsv(points: CloudPoint[], labels: string[]): string {
  return ['date,return_pct,rolling_vol_pct,state', ...points.map((p) => `${p.date},${p.retPct},${p.volPct},${labels[p.state] ?? p.state}`)].join('\n')
}
