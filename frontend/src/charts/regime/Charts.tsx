import { usePlotly } from '../usePlotly'
import { useThemeVersion } from '../plotTheme'
import { PlotFrame } from '../common'
import { cloudCsv, cloudSummary, regimeScatterFigure, type CloudPoint } from './cloud'
import { regimePriceCsv, regimePriceFigure, transitionCsv, transitionFigure, type AlignedHistory } from './figures'

export function RegimePriceChart({ history, labels, height = 360, isSample }: { history: AlignedHistory; labels: string[]; height?: number; isSample?: boolean }) {
  const themeVersion = useThemeVersion()
  const fig = regimePriceFigure(history, labels)
  const { ref } = usePlotly(() => regimePriceFigure(history, labels), [history, labels, themeVersion])
  return (
    <div role="img" aria-label="Price history coloured and dashed by the most likely hidden Markov model state">
      <PlotFrame
        plotRef={ref} height={height} hasData={fig !== null} emptyText="No state history to draw" testId="regime-price-chart"
        pngName="regime-price" csv={() => regimePriceCsv(history, labels)} csvName="regime-price.csv" isSample={isSample}
      />
    </div>
  )
}

export function TransitionChart({ matrix, labels, height = 340 }: { matrix: number[][]; labels: string[]; height?: number }) {
  const themeVersion = useThemeVersion()
  const fig = transitionFigure(matrix, labels)
  const { ref } = usePlotly(() => transitionFigure(matrix, labels), [matrix, labels, themeVersion])
  return (
    <div role="img" aria-label="Transition matrix heatmap: probability of moving from each regime to each regime in one bar">
      <PlotFrame
        plotRef={ref} height={height} hasData={fig !== null} emptyText="No transition matrix" testId="transition-chart"
        pngName="regime-transition" csv={() => transitionCsv(matrix, labels)} csvName="transition-matrix.csv"
      />
    </div>
  )
}

/** Return per bar over time, coloured and shaped by the regime the API returned. */
export function RegimeScatterChart({ points, labels, height = 360, isSample }: {
  points: CloudPoint[]
  labels: string[]
  height?: number
  isSample?: boolean
}) {
  const themeVersion = useThemeVersion()
  const fig = regimeScatterFigure(points, labels)
  const { ref } = usePlotly(() => regimeScatterFigure(points, labels), [points, labels, themeVersion])
  return (
    <div role="img" aria-label={`Scatter of return per bar over time, coloured and shaped by regime. ${cloudSummary(points, labels)}`}>
      <PlotFrame
        plotRef={ref} height={height} hasData={fig !== null} emptyText="Not enough history for a rolling volatility" testId="regime-scatter"
        pngName="regime-returns" csv={() => cloudCsv(points, labels)} csvName="regime-returns.csv" isSample={isSample}
      />
    </div>
  )
}
