import { usePlotly, type PlotSpec } from './usePlotly'
import { divergingScale, hoverLabel, lerpColor, plotBaseLayout, readableOn, readThemeTokens, useThemeVersion, type ThemeTokens } from './plotTheme'
import { fmtNumber } from '../lib/format'
import { PlotFrame, rowsToCsv } from './common'

export interface CorrelationHeatmapProps {
  names: string[]
  input: number[][]
  simulated: number[][]
  height?: number
}

/**
 * One text label per cell, centred on its cell, in the token colour that reads best on that cell's fill.
 * Positions use the category INDEX (a numeric looking label would otherwise stretch the axis). Values go through fmtNumber.
 */
export function cellLabels(
  z: number[][], xs: string[], ys: string[], xref: string, yref: string, fillAt: (v: number) => string, t: ThemeTokens,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): any[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out: any[] = []
  z.forEach((row, i) => row.forEach((v, j) => {
    if (!Number.isFinite(v) || ys[i] === undefined || xs[j] === undefined) return
    out.push({ xref, yref, x: j, y: i, text: fmtNumber(v, { dp: 2 }), showarrow: false, font: { color: readableOn(fillAt(v), t), size: 12 } })
  }))
  return out
}

export function correlationFigure(p: CorrelationHeatmapProps): PlotSpec | null {
  const n = p.names.length
  if (n === 0 || p.input.length === 0 || p.simulated.length === 0) return null
  const t = readThemeTokens()
  const base = plotBaseLayout(t)
  // Diverging scale (design system 5.5): loss, neutral, accent. fillAt walks the same scale to pick readable text per cell.
  const colorscale = divergingScale(t)
  const fillAt = (v: number) => (v < 0 ? lerpColor(t.surface2, t.loss, Math.min(1, -v)) : lerpColor(t.surface2, t.accent, Math.min(1, v)))
  const hm = (z: number[][], name: string, x: string, y: string, showscale: boolean) => ({
    type: 'heatmap', name, z, x: p.names, y: p.names, xaxis: x, yaxis: y,
    zmin: -1, zmax: 1, colorscale, showscale,
    ...(showscale ? { colorbar: { thickness: 10, len: 0.9, tickfont: { color: t.text3, size: 12 }, outlinewidth: 0 } } : {}),
    xgap: 2, ygap: 2,
    hovertemplate: `${name === 'input' ? 'Input' : 'Simulated'}: %{y} and %{x}, correlation %{z:.3f}<extra></extra>`,
  })
  const ax = (domain: [number, number], anchor: string, reverse = false) => ({
    ...base.xaxis, domain, anchor, type: 'category', ...(reverse ? { autorange: 'reversed' } : {}),
  })
  return {
    data: [hm(p.input, 'input', 'x', 'y', false), hm(p.simulated, 'simulated', 'x2', 'y2', true)],
    layout: {
      ...base,
      autosize: true,
      margin: { l: 70, r: 24, t: 40, b: 50 },
      showlegend: false,
      hoverlabel: hoverLabel(t),
      xaxis: ax([0, 0.46], 'y'),
      yaxis: { ...ax([0, 1], 'x', true), domain: [0, 1] },
      xaxis2: ax([0.54, 1], 'y2'),
      yaxis2: { ...ax([0, 1], 'x2', true), domain: [0, 1], showticklabels: false },
      annotations: [
        ...cellLabels(p.input, p.names, p.names, 'x', 'y', fillAt, t),
        ...cellLabels(p.simulated, p.names, p.names, 'x2', 'y2', fillAt, t),
        { text: 'Input', xref: 'paper', yref: 'paper', x: 0.23, y: 1.06, showarrow: false, font: { color: t.text, size: 12 } },
        { text: 'Simulated', xref: 'paper', yref: 'paper', x: 0.77, y: 1.06, showarrow: false, font: { color: t.text, size: 12 } },
      ],
      uirevision: 'corr',
    },
  }
}

export function correlationCsv(p: Pick<CorrelationHeatmapProps, 'names' | 'input' | 'simulated'>): string {
  const rows: unknown[][] = [['matrix', 'asset', ...p.names]]
  p.input.forEach((r, i) => rows.push(['input', p.names[i], ...r]))
  p.simulated.forEach((r, i) => rows.push(['simulated', p.names[i], ...r]))
  return rowsToCsv(rows)
}

export function CorrelationHeatmap(props: CorrelationHeatmapProps) {
  const { height = 360 } = props
  const themeVersion = useThemeVersion()
  const fig = correlationFigure(props)
  const { ref } = usePlotly(() => correlationFigure(props), [props.names, props.input, props.simulated, themeVersion])
  return (
    <PlotFrame
      plotRef={ref}
      height={height}
      hasData={fig !== null}
      emptyText="No correlation data. Only the copula engine for several assets produces it."
      testId="correlation-heatmap"
      pngName="correlation"
      csv={() => correlationCsv(props)}
      csvName="correlation.csv"
    />
  )
}

