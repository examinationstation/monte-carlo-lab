import { usePlotly, type PlotSpec } from '../usePlotly'
import { plotBaseLayout, readThemeTokens, useThemeVersion, withAlpha, type ThemeTokens } from '../plotTheme'
import { PlotFrame, rowsToCsv } from '../common'
import type { SimResult } from '../../api/client'
import { engineName } from '../../lib/words'

export interface FanOverlayProps {
  results: SimResult[]
  height?: number
}

export const OKABE_ITO = ['#8b8cff', '#b49cff', '#34d399', '#fbbf24', '#7dd3fc', '#fb7185', '#f0abfc']

/** Colour for the i-th engine: the theme tokens c1..c7 (Midnight Indigo); the constant is only a fallback. */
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
    const label = engineName(r.engine)
    const common = { type: 'scatter', mode: 'lines', x, legendgroup: r.engine }
    data.push({ ...common, y: q.p95, name: `${label}, 95th percentile`, showlegend: false, line: { color: withAlpha(col, 0.95), width: 1.25, dash: 'dash' }, hovertemplate: `${label}, 95th percentile: %{y:,.2f}<extra></extra>` })
    data.push({ ...common, y: q.p05, name: `${label}, 5th percentile`, showlegend: false, fill: 'tonexty', fillcolor: withAlpha(col, 0.2), line: { color: withAlpha(col, 0.95), width: 1.25, dash: 'dash' }, hovertemplate: `${label}, 5th percentile: %{y:,.2f}<extra></extra>` })
    data.push({ ...common, y: q.p50, name: label, showlegend: true, line: { color: col, width: 2.5 }, hovertemplate: `${label}, median: %{y:,.2f}<extra></extra>` })
  })
  return {
    data,
    layout: {
      ...base,
      autosize: true,
      hovermode: 'x unified',
      showlegend: true,
      legend: { ...base.legend, orientation: 'h', y: -0.18 },
      margin: { l: 64, r: 24, t: 16, b: 64 },
      xaxis: { ...base.xaxis, type: 'date', hoverformat: '%d %B %Y' },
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
