import { usePlotly, type PlotSpec } from '../usePlotly'
import { categorical, crosshairX, dashFor, fullTokens, plotBaseLayout, readThemeTokens, useThemeVersion, withAlpha, type ThemeTokens } from '../plotTheme'
import { PlotFrame, rowsToCsv } from '../common'
import type { SimResult } from '../../api/client'
import { engineName } from '../../lib/words'

export interface FanOverlayProps {
  results: SimResult[]
  height?: number
}

/** Colour of the i-th engine: the categorical tokens c1 to c8 (wraps after eight). */
export const engineColor = (t: ThemeTokens, i: number) => categorical(t, i)

export function fanOverlayFigure(p: FanOverlayProps, tokens: ThemeTokens = readThemeTokens()): PlotSpec | null {
  if (p.results.length === 0) return null
  const t = fullTokens(tokens)
  const base = plotBaseLayout(t)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data: any[] = []
  p.results.forEach((r, i) => {
    const col = engineColor(t, i)
    const x = r.future_dates
    const q = r.quantiles
    const label = engineName(r.engine)
    const common = { type: 'scatter', mode: 'lines', x, legendgroup: r.engine }
    data.push({ ...common, y: q.p95, name: `${label}, 95th percentile`, showlegend: false, line: { color: withAlpha(col, 0.6), width: 1 }, hovertemplate: `${label}, 95th percentile: %{y:,.2f}<extra></extra>` })
    data.push({ ...common, y: q.p05, name: `${label}, 5th percentile`, showlegend: false, fill: 'tonexty', fillcolor: withAlpha(col, 0.15), line: { color: withAlpha(col, 0.6), width: 1 }, hovertemplate: `${label}, 5th percentile: %{y:,.2f}<extra></extra>` })
    data.push({ ...common, y: q.p50, name: label, showlegend: true, line: { color: col, width: 2, dash: dashFor(i) }, hovertemplate: `${label}, median: %{y:,.2f}<extra></extra>` })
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
      xaxis: { ...base.xaxis, ...crosshairX(t), type: 'date', hoverformat: '%d %B %Y' },
      yaxis: { ...base.yaxis, tickprefix: '$', tickformat: ',.0f', title: { text: 'Price', font: { color: t.textDim } } },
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
