import { lerpColor, plotBaseLayout, readThemeTokens, sequentialScale, withAlpha, type ThemeTokens } from '../plotTheme'
import { cellAnnotations, rowsToCsv } from '../common'
import type { PlotSpec } from '../usePlotly'
import { paramLabel } from '../../views/backtest/catalog'
import { fmtRatio, fmtSig } from '../../lib/format'

export interface SurfaceData {
  x_param: string
  y_param: string
  xs: number[]
  ys: number[]
  /** z[y_index][x_index]; null = no trial in this cell */
  z: (number | null)[][]
}

const fin = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v)

export function surfaceHasData(s: SurfaceData | null | undefined): s is SurfaceData {
  return !!s && s.xs.length > 0 && s.ys.length > 0 && s.z.some((r) => r.some(fin))
}

/** Index of the largest finite cell (row, col) or null. */
export function bestCell(z: (number | null)[][]): { iy: number; ix: number; value: number } | null {
  let best: { iy: number; ix: number; value: number } | null = null
  z.forEach((row, iy) =>
    row.forEach((v, ix) => {
      if (fin(v) && (best === null || v > best.value)) best = { iy, ix, value: v }
    }),
  )
  return best
}

const label = (v: number) => fmtSig(v, 4)

/** Colour at fraction f (0..1) along a piecewise colour scale (used so cell text contrasts with the real fill). */
export function scaleColor(scale: [number, string][], f: number): string {
  const x = Math.max(0, Math.min(1, Number.isFinite(f) ? f : 0))
  for (let i = 1; i < scale.length; i++) {
    const [p1, c1] = scale[i]
    if (x <= p1) {
      const [p0, c0] = scale[i - 1]
      return lerpColor(c0, c1, p1 === p0 ? 1 : (x - p0) / (p1 - p0))
    }
  }
  return scale[scale.length - 1][1]
}

/**
 * 2D heatmap (the only surface view; no 3D). Null cells stay null in `z` (Plotly draws gaps, hover disabled on gaps) and get no text.
 * Axes are categorical so cells are evenly sized; the best cell is outlined with a rectangle shape
 * in category-index coordinates and carries a "best" text marker (outline plus text, not colour alone).
 */
export function surfaceHeatmapFigure(s: SurfaceData | null | undefined, theme?: ThemeTokens): PlotSpec | null {
  if (!surfaceHasData(s)) return null
  const t = theme ?? readThemeTokens()
  const base = plotBaseLayout(t)
  const xs = s.xs.map(label)
  const ys = s.ys.map(label)
  const xName = paramLabel(s.x_param)
  const yName = paramLabel(s.y_param)
  const finite = s.z.flat().filter(fin)
  const zmin = Math.min(...finite)
  const zmax = Math.max(...finite)
  const span = zmax - zmin || 1
  const scale = sequentialScale(t)
  const fillAt = (v: number) => scaleColor(scale, (v - zmin) / span)
  const best = bestCell(s.z)!
  const annotations = cellAnnotations(s.z as number[][], xs, ys, 'x', 'y', fillAt, t)
  return {
    data: [
      {
        type: 'heatmap',
        z: s.z,
        x: xs,
        y: ys,
        zmin,
        zmax,
        colorscale: scale,
        hoverongaps: false,
        xgap: 2,
        ygap: 2,
        colorbar: { thickness: 10, len: 0.9, tickfont: { color: t.text3 ?? t.textDim, size: 12 }, outlinewidth: 0 },
        hovertemplate: `${xName} %{x}<br>${yName} %{y}<br>Value %{z:.3f}<extra></extra>`,
      },
    ],
    layout: {
      ...base,
      autosize: true,
      margin: { l: 70, r: 24, t: 24, b: 56 },
      xaxis: { ...base.xaxis, type: 'category', title: { text: xName, font: { color: t.textDim, size: 12 } } },
      yaxis: { ...base.yaxis, type: 'category', title: { text: yName, font: { color: t.textDim, size: 12 } } },
      annotations: [
        ...annotations.map((a) => {
          const text = fmtRatio(s.z[a.y]?.[a.x], 3)
          return a.x === best.ix && a.y === best.iy ? { ...a, text: `${text} (best)`, font: { ...a.font, size: 13 } } : { ...a, text }
        }),
      ],
      shapes: [
        {
          type: 'rect',
          xref: 'x',
          yref: 'y',
          x0: best.ix - 0.5,
          x1: best.ix + 0.5,
          y0: best.iy - 0.5,
          y1: best.iy + 0.5,
          line: { color: t.text, width: 3 },
          fillcolor: withAlpha(t.text, 0),
        },
      ],
      uirevision: 'surface-heatmap',
    },
  }
}

/** Histogram of the CSCV logits. logit <= 0 means the in-sample winner ranked in the bottom half out of sample. */
export function logitHistogramFigure(logits: number[] | null | undefined, theme?: ThemeTokens): PlotSpec | null {
  const v = (logits ?? []).filter(fin)
  if (v.length === 0) return null
  const t = theme ?? readThemeTokens()
  const base = plotBaseLayout(t)
  return {
    data: [
      {
        type: 'histogram',
        x: v,
        marker: { color: withAlpha(t.accent, 0.7), line: { color: t.accent, width: 1 } },
        hovertemplate: 'Logit %{x}<br>Count %{y}<extra></extra>',
      },
    ],
    layout: {
      ...base,
      autosize: true,
      margin: { l: 44, r: 12, t: 12, b: 40 },
      bargap: 0.05,
      xaxis: { ...base.xaxis, title: { text: 'Logit (at or below zero means the tuning winner ranked below the out of sample median)', font: { color: t.textDim } } },
      yaxis: { ...base.yaxis, title: { text: 'Count', font: { color: t.textDim } } },
      shapes: [
        { type: 'line', xref: 'x', yref: 'paper', x0: 0, x1: 0, y0: 0, y1: 1, line: { color: t.text, width: 2, dash: 'dash' } },
      ],
      annotations: [{ x: 0, y: 1, xref: 'x', yref: 'paper', text: 'Logit of zero', showarrow: false, yanchor: 'bottom', font: { color: t.textDim, size: 12 } }],
      uirevision: 'logit',
    },
  }
}

export function surfaceCsv(s: SurfaceData): string {
  const rows: unknown[][] = [[`${s.y_param} \\ ${s.x_param}`, ...s.xs]]
  s.z.forEach((r, i) => rows.push([s.ys[i], ...r]))
  return rowsToCsv(rows)
}

export function logitCsv(logits: number[]): string {
  return rowsToCsv([['logit'], ...logits.map((l) => [l])])
}
