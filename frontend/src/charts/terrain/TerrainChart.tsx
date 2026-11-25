import { useEffect, type MutableRefObject } from 'react'
import { useThemeVersion } from '../plotTheme'
import { usePlotly, usePlotlyReady } from '../usePlotly'
import { terrainFigure, type TerrainFigureOptions } from './figure'
import { terrainSummary, type Terrain } from './terrain'

export interface TerrainChartProps extends TerrainFigureOptions {
  terrain: Terrain | null
  height?: number
  /** Accessible label; defaults to a numeric summary of the terrain. */
  ariaLabel?: string
  /** Receives the plot element so a camera button can call setSceneCamera(cameraRef.current, ...). */
  cameraRef?: MutableRefObject<HTMLDivElement | null>
  testId?: string
}

/** Lazy Plotly probability terrain (3D surface, or a heatmap when WebGL is missing). Re-themes on theme toggle. */
export function TerrainChart({ terrain, height = 420, ariaLabel, cameraRef, testId = 'terrain-chart', ...fig }: TerrainChartProps) {
  const themeV = useThemeVersion()
  const ready = usePlotlyReady()
  const { ref, webgl } = usePlotly(
    (gl) => (terrain ? terrainFigure(terrain, undefined, { ...fig, webgl: fig.webgl ?? gl }) : null),
    [terrain, themeV, fig.ridge, fig.showScale, fig.priceTitle, fig.currency, fig.webgl],
  )
  useEffect(() => {
    if (cameraRef) cameraRef.current = ref.current
  })
  return (
    <div style={{ position: 'relative', width: '100%', height }} data-testid={testId} data-mode={webgl ? '3d' : '2d-fallback'}>
      {terrain && !ready && (
        <div role="status" aria-label="Loading chart" className="absolute inset-0 grid place-items-center text-sm text-muted">
          Loading chart...
        </div>
      )}
      <div
        ref={ref}
        role="img"
        aria-label={ariaLabel ?? (terrain ? terrainSummary(terrain) : 'Probability terrain (no data)')}
        style={{ width: '100%', height }}
      />
    </div>
  )
}
