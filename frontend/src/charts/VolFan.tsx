import { usePlotly, type PlotSpec } from './usePlotly'
import { crosshairX, hoverLabel, plotBaseLayout, readThemeTokens, useThemeVersion } from './plotTheme'
import { ALIGNED_MARGIN, PlotFrame, bandTraces, rowsToCsv, sortQuantileKeys } from './common'

export interface VolFanProps {
  futureDates: string[]
  /** SimResult.variance_quantiles: ANNUALISED vol (fraction) per step, keys p05..p95 */
  varianceQuantiles?: Record<string, number[]> | null
  height?: number
  /** Share PathFan's x range: fanXRange(historyDates, futureDates). Leaves the history span empty but aligned. */
  xRange?: [string, string]
}

export function volFanFigure(p: VolFanProps): PlotSpec | null {
  const q = p.varianceQuantiles
  if (!q || !Object.values(q).some((v) => v.length > 0)) return null
  const t = readThemeTokens()
  const base = plotBaseLayout(t)
  const data = bandTraces(p.futureDates, q, t, 100, '.1f', '%')
  return {
    data,
    layout: {
      ...base,
      autosize: true,
      hovermode: 'x',
      hoverlabel: hoverLabel(t),
      showlegend: false,
      margin: ALIGNED_MARGIN,
      title: { text: 'Volatility as a yearly figure', font: { color: t.textDim, size: 12, family: t.fontSans }, x: 0.02, xanchor: 'left' },
      xaxis: { ...base.xaxis, ...crosshairX(t), type: 'date', hoverformat: '%d %B %Y', automargin: false, ...(p.xRange ? { range: p.xRange } : {}) },
      yaxis: { ...base.yaxis, automargin: false, ticksuffix: '%', tickformat: '.0f', rangemode: 'tozero' },
      uirevision: 'vol',
    },
  }
}

export function volFanCsv(futureDates: string[], q: Record<string, number[]>): string {
  const keys = sortQuantileKeys(Object.keys(q))
  return rowsToCsv([['date', ...keys.map((k) => `${k}_vol`)], ...futureDates.map((d, i) => [d, ...keys.map((k) => q[k]?.[i])])])
}

export function VolFan(props: VolFanProps) {
  const { height = 180, futureDates, varianceQuantiles } = props
  const themeVersion = useThemeVersion()
  const fig = volFanFigure(props)
  const { ref } = usePlotly(() => volFanFigure(props), [futureDates, varianceQuantiles, props.xRange, themeVersion])
  return (
    <PlotFrame
      plotRef={ref}
      height={height}
      hasData={fig !== null}
      emptyText="No volatility paths for this engine"
      testId="vol-fan"
      pngName="vol-fan"
      csv={() => volFanCsv(futureDates, varianceQuantiles ?? {})}
      csvName="vol-fan.csv"
    />
  )
}

