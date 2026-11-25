import { usePlotly, type PlotSpec } from '../usePlotly'
import { plotBaseLayout, readThemeTokens, useThemeVersion, withAlpha, type ThemeTokens } from '../plotTheme'
import { PlotFrame, rowsToCsv } from '../common'
import type { SimResult } from '../../api/client'

export interface FanOverlayProps {
  results: SimResult[]
  height?: number
}

export const OKABE_ITO = ['#e69f00', '#56b4e9', '#009e73', '#f0e442', '#0072b2', '#d55e00', '#cc79a7']

/** Okabe-Ito colour for the i-th engine (theme tokens c1..c8 are the same palette). */
export const engineColor = (t: ThemeTokens, i: number) => t.c[i % 7] ?? OKABE_ITO[i % 7]

export function fanOverlayFigure(p: FanOverlayProps, t: ThemeTokens = readThemeTokens()): PlotSpec | null {
  if (p.results.length === 0) return null
  const base = plotBaseLayout(t)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data: any[] = []
  p.results.forEach((r, i) => {
    const col = engineColor(t, i)
    const x = r.future_dates
    const q = r.quantiles
    const common = { type: 'scatter', mode: 'lines', x, legendgroup: r.engine }
    data.push({ ...common, y: q.p95, name: `${r.engine} p95`, showlegend: false, line: { color: withAlpha(col, 0.95), width: 1.25, dash: 'dash' }, hovertemplate: `${r.engine} p95: %{y:,.2f}<extra></extra>` })
    data.push({ ...common, y: q.p05, name: `${r.engine} p05`, showlegend: false, fill: 'tonexty', fillcolor: withAlpha(col, 0.2), line: { color: withAlpha(col, 0.95), width: 1.25, dash: 'dash' }, hovertemplate: `${r.engine} p05: %{y:,.2f}<extra></extra>` })
    data.push({ ...common, y: q.p50, name: r.engine, showlegend: true, line: { color: col, width: 2.5 }, hovertemplate: `${r.engine} p50: %{y:,.2f}<extra></extra>` })
  })
  return {
    data,
    layout: {
      ...base,
      autosize: true,
      hovermode: 'x unified',
      showlegend: true,
      legend: { ...base.legend, orientation: 'h', y: -0.18 },
      margin: { l: 64, r: 24, t: 36, b: 64 },
      title: { text: 'Median and p05-p95 band by engine (click a legend entry to hide it)', font: { color: t.textDim, size: 12 }, x: 0.02, xanchor: 'left' },
      xaxis: { ...base.xaxis, type: 'date' },
      yaxis: { ...base.yaxis, title: { text: 'Price', font: { color: t.textDim } } },
      uirevision: 'compare-fans',
    },
  }
}

export function fanOverlayCsv(results: SimResult[]): string {
  const rows: unknown[][] = [['engine', 'date', 'p05', 'p50', 'p95']]
  for (const r of results) {
    r.future_dates.forEach((d, i) => rows.push([r.engine, d, r.quantiles.p05?.[i], r.quantiles.p50?.[i], r.quantiles.p95?.[i]]))
  }
  return rowsToCsv(rows)
}

export function FanOverlay({ results, height = 420 }: FanOverlayProps) {
  const themeVersion = useThemeVersion()
  const fig = fanOverlayFigure({ results })
  const { ref } = usePlotly(() => fanOverlayFigure({ results }), [results, themeVersion])
  return (
    <PlotFrame
      plotRef={ref}
      height={height}
      hasData={fig !== null}
      emptyText="Run the comparison to see the fans"
      testId="fan-overlay"
      pngName="engine-compare"
      csv={() => fanOverlayCsv(results)}
      csvName="engine-compare.csv"
    />
  )
}
