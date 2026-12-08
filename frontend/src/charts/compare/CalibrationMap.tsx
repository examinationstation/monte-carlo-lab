import { PlotFrame } from '../common'
import { useThemeVersion } from '../plotTheme'
import { usePlotly } from '../usePlotly'
import { calibrationCsv, calibrationFigure, calibrationSummary, type CalPoint } from './calibrationPoints'

export interface CalibrationMapProps {
  points: CalPoint[]
  height?: number
}

/** Models as points: CRPS by coverage error, marker size by band width, coloured by engine family. Always 2D. */
export function CalibrationMap({ points, height = 380 }: CalibrationMapProps) {
  const themeVersion = useThemeVersion()
  const { ref } = usePlotly(() => calibrationFigure(points), [points, themeVersion])
  return (
    <div role="img" aria-label={`Scatter of models. ${calibrationSummary(points)}`}>
      <PlotFrame
        plotRef={ref} height={height} hasData={points.length > 0} emptyText="No scored models to draw" testId="calibration-map"
        pngName="calibration-map" csv={() => calibrationCsv(points)} csvName="calibration-map.csv"
      />
    </div>
  )
}
