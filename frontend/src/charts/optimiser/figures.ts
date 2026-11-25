import { lerpColor, plotBaseLayout, readThemeTokens, withAlpha, type ThemeTokens } from '../plotTheme'
import { cellAnnotations, rowsToCsv } from '../common'
import type { PlotSpec } from '../usePlotly'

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

const label = (v: number) => String(+v.toPrecision(4))

/**
 * 2D heatmap. Null cells stay null in `z` (Plotly draws gaps, hover disabled on gaps) and get no text.
 * Axes are categorical so cells are evenly sized; the best cell is outlined with a rectangle shape
 * in category-index coordinates and carries a "best" text marker (outline plus text, not colour alone).
 */
export function surfaceHeatmapFigure(s: SurfaceData | null | undefined, theme?: ThemeTokens): PlotSpec | null {
  if (!surfaceHasData(s)) return null
  const t = theme ?? readThemeTokens()
  const base = plotBaseLayout(t)
  const xs = s.xs.map(label)
  const ys = s.ys.map(label)
  const finite = s.z.flat().filter(fin)
  const zmin = Math.min(...finite)
  const zmax = Math.max(...finite)
  const span = zmax - zmin || 1
  const fillAt = (v: number) => lerpColor(t.panel, t.accent, (v - zmin) / span)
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
        colorscale: [
          [0, t.panel],
          [1, t.accent],
        ],
        hoverongaps: false,
        xgap: 2,
        ygap: 2,
        colorbar: { thickness: 10, len: 0.9, tickfont: { color: t.textDim }, outlinewidth: 0 },
        hovertemplate: `${s.x_param}=%{x}<br>${s.y_param}=%{y}<br>value=%{z:.3f}<extra></extra>`,
      },
    ],
    layout: {
      ...base,
      autosize: true,
      margin: { l: 70, r: 24, t: 24, b: 56 },
      xaxis: { ...base.xaxis, type: 'category', title: { text: s.x_param, font: { color: t.textDim } } },
      yaxis: { ...base.yaxis, type: 'category', title: { text: s.y_param, font: { color: t.textDim } } },
      annotations: [
        ...annotations.map((a) =>
          a.x === best.ix && a.y === best.iy ? { ...a, text: `${a.text} (best)`, font: { ...a.font, size: 13 } } : a,
        ),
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
      uirevision: 'surface',
    },
  }
}

/** 3D surface; null cells are left as holes. */
export function surface3dFigure(s: SurfaceData | null | undefined, theme?: ThemeTokens): PlotSpec | null {
  if (!surfaceHasData(s)) return null
  const t = theme ?? readThemeTokens()
  const base = plotBaseLayout(t)
  const ax = (title: string) => ({
    title: { text: title, font: { color: t.textDim } },
    gridcolor: t.grid,
    tickfont: { color: t.textDim },
    backgroundcolor: 'rgba(0,0,0,0)',
  })
  return {
    data: [
      {
        type: 'surface',
        x: s.xs,
        y: s.ys,
        z: s.z,
        colorscale: [
          [0, t.panel],
          [1, t.accent],
        ],
        connectgaps: false,
        colorbar: { thickness: 10, len: 0.8, tickfont: { color: t.textDim }, outlinewidth: 0 },
        hovertemplate: `${s.x_param}=%{x}<br>${s.y_param}=%{y}<br>value=%{z:.3f}<extra></extra>`,
      },
    ],
    layout: {
      ...base,
      autosize: true,
      margin: { l: 0, r: 0, t: 10, b: 0 },
      scene: { xaxis: ax(s.x_param), yaxis: ax(s.y_param), zaxis: ax('objective') },
      uirevision: 'surface3d',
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
        hovertemplate: 'logit %{x}<br>count %{y}<extra></extra>',
      },
    ],
    layout: {
      ...base,
      autosize: true,
      margin: { l: 44, r: 12, t: 12, b: 40 },
      bargap: 0.05,
      xaxis: { ...base.xaxis, title: { text: 'PBO logit (<= 0: IS winner below OOS median)', font: { color: t.textDim } } },
      yaxis: { ...base.yaxis, title: { text: 'count', font: { color: t.textDim } } },
      shapes: [
        { type: 'line', xref: 'x', yref: 'paper', x0: 0, x1: 0, y0: 0, y1: 1, line: { color: t.text, width: 2, dash: 'dash' } },
      ],
      annotations: [{ x: 0, y: 1, xref: 'x', yref: 'paper', text: 'logit = 0', showarrow: false, yanchor: 'bottom', font: { color: t.textDim, size: 11 } }],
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
