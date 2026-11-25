import { useEffect, type MutableRefObject } from 'react'
import { usePlotly } from '../usePlotly'
import { useThemeVersion } from '../plotTheme'
import { PlotFrame } from '../common'
import { cloudCsv, cloudSummary, regimeCloudFigure, type CloudPoint } from './cloud'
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

/** Return x rolling volatility x time scatter coloured by the regime the API returned (a 2D scatter without WebGL). */
export function RegimeCloudChart({ points, labels, height = 420, isSample, cameraRef }: {
  points: CloudPoint[]
  labels: string[]
  height?: number
  isSample?: boolean
  cameraRef?: MutableRefObject<HTMLDivElement | null>
}) {
  const themeVersion = useThemeVersion()
  const { ref, webgl } = usePlotly((gl) => regimeCloudFigure(points, labels, { webgl: gl }), [points, labels, themeVersion])
  useEffect(() => {
    if (cameraRef) cameraRef.current = ref.current
  })
  return (
    <div role="img" aria-label={`${webgl ? '3D' : '2D'} scatter of return, rolling volatility and time, coloured by regime. ${cloudSummary(points, labels)}`} data-mode={webgl ? '3d' : '2d-fallback'}>
      <PlotFrame
        plotRef={ref} height={height} hasData={points.length > 0} emptyText="Not enough history for a rolling volatility" testId="regime-cloud"
        pngName="regime-cloud" csv={() => cloudCsv(points, labels)} csvName="regime-cloud.csv" isSample={isSample}
      />
    </div>
  )
}
