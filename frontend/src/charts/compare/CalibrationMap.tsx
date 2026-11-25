import { useEffect, type MutableRefObject } from 'react'
import { PlotFrame } from '../common'
import { useThemeVersion } from '../plotTheme'
import { usePlotly } from '../usePlotly'
import { calibrationCsv, calibrationFigure, calibrationSummary, has3d, type CalPoint } from './calibrationPoints'

export interface CalibrationMapProps {
  points: CalPoint[]
  mode: '2d' | '3d'
  height?: number
  /** Receives the plot element so the ChartCard camera buttons can move the 3D scene. */
  cameraRef?: MutableRefObject<HTMLDivElement | null>
}

/** Models as points: CRPS x coverage error (x band width in 3D), coloured by engine family. Falls back to 2D without WebGL. */
export function CalibrationMap({ points, mode, height = 420, cameraRef }: CalibrationMapProps) {
  const themeVersion = useThemeVersion()
  const { ref, webgl } = usePlotly((gl) => calibrationFigure(points, { mode, webgl: gl }), [points, mode, themeVersion])
  useEffect(() => {
    if (cameraRef) cameraRef.current = ref.current
  })
  const shown3d = mode === '3d' && webgl && has3d(points)
  return (
    <div role="img" aria-label={`${shown3d ? '3D' : '2D'} scatter of models. ${calibrationSummary(points)}`} data-mode={shown3d ? '3d' : '2d'}>
      <PlotFrame
        plotRef={ref} height={height} hasData={points.length > 0} emptyText="No scored models to draw" testId="calibration-map"
        pngName="calibration-map" csv={() => calibrationCsv(points)} csvName="calibration-map.csv"
      />
    </div>
  )
}
