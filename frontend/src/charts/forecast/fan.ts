import type { PlotSpec } from '../usePlotly'
import { MISSING } from '../../lib/words'
import { fmtNumber } from '../../lib/format'
import { crosshairX, fanColors, plotBaseLayout, readThemeTokens, type ThemeTokens } from '../plotTheme'
import type { Series } from './helpers'

/**
 * Quantile levels the API gives for the final-origin forecast (ForecastSeries): lo90/lo50/point/hi50/hi90.
 * `point` is the model's point forecast, drawn in the middle (50%) row; it is labelled "point", not "median".
 */
export const FAN_LEVELS = [
  { key: 'lo90', level: 0.05, label: '5%' },
  { key: 'lo50', level: 0.25, label: '25%' },
  { key: 'point', level: 0.5, label: '50% (point)' },
  { key: 'hi50', level: 0.75, label: '75%' },
  { key: 'hi90', level: 0.95, label: '95%' },
] as const

export interface FanGrid {
  /** Horizon in trading days ahead: 1..n */
  steps: number[]
  dates: string[]
  levels: number[]
  labels: string[]
  /** z[levelIndex][stepIndex] = forecast value (price) */
  z: number[][]
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : NaN)

/** Reshape one model's final-origin series into a horizon x quantile-level grid. null when there is nothing to draw. */
export function quantileFanGrid(s: Series | undefined): FanGrid | null {
  if (!s) return null
  const n = s.dates.length
  if (n === 0) return null
  const z = FAN_LEVELS.map((l) => Array.from({ length: n }, (_, i) => num((s[l.key] as number[] | undefined)?.[i])))
  if (!z.some((row) => row.some(Number.isFinite))) return null
  return {
    steps: Array.from({ length: n }, (_, i) => i + 1),
    dates: [...s.dates],
    levels: FAN_LEVELS.map((l) => l.level),
    labels: FAN_LEVELS.map((l) => l.label),
    z,
  }
}

/** Width of the 90% band (hi90 - lo90) per step; NaN where either end is missing. */
export function bandWidths(grid: FanGrid): number[] {
  const lo = grid.z[0]
  const hi = grid.z[grid.z.length - 1]
  return lo.map((v, i) => hi[i] - v)
}

/** Screen-reader text with the key numbers. */
export function fanSummary(model: string, grid: FanGrid | null): string {
  if (!grid) return `Quantile fan for ${model}: no data.`
  const w = bandWidths(grid)
  const last = grid.steps.length - 1
  const f = (v: number) => (Number.isFinite(v) ? fmtNumber(v, { dp: 2 }) : MISSING)
  return (
    `Quantile fan for ${model} over ${grid.steps.length} trading days. ` +
    `At day ${grid.steps[last]} the 5% to 95% range is ${f(grid.z[0][last])} to ${f(grid.z[grid.z.length - 1][last])}, ` +
    `point forecast ${f(grid.z[2][last])}; the 90% band widens from ${f(w[0])} on day 1 to ${f(w[last])}.`
  )
}

export function quantileFan2dFigure(model: string, grid: FanGrid | null, t: ThemeTokens = readThemeTokens()): PlotSpec | null {
  if (!grid) return null
  const base = plotBaseLayout(t)
  const fc = fanColors(t)
  const dates = grid.dates
  const line = (name: string, y: number[], extra: Record<string, unknown> = {}) => ({
    type: 'scatter', mode: 'lines', name, x: dates, y, legendgroup: name, hoverinfo: 'skip', showlegend: false, line: { width: 0 }, ...extra,
  })
  return {
    data: [
      line('95%', grid.z[4]),
      line('5%', grid.z[0], { fill: 'tonexty', fillcolor: fc.outer }),
      line('75%', grid.z[3]),
      line('25%', grid.z[1], { fill: 'tonexty', fillcolor: fc.inner }),
      {
        type: 'scatter', mode: 'lines', name: 'point forecast', x: dates, y: grid.z[2], line: { color: fc.median, width: 2 },
        hovertemplate: 'Point %{y:,.2f}<extra></extra>',
      },
    ],
    layout: {
      ...base, autosize: true, showlegend: false, hovermode: 'x unified', margin: { l: 64, r: 24, t: 24, b: 48 },
      xaxis: { ...base.xaxis, ...crosshairX(t), type: 'date', hoverformat: '%d %B %Y' },
      yaxis: { ...base.yaxis, title: { text: 'Forecast price', font: { color: t.textDim } } },
      uirevision: `fan2d-${model}`,
    },
  }
}
