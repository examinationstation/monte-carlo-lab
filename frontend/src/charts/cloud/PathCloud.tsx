import { useEffect, useMemo } from 'react'
import { usePlotly } from '../usePlotly'
import { useThemeVersion } from '../plotTheme'
import { PlotFrame } from '../common'
import { cachedCloudDensity } from './density'
import { cloudCsv, cloudFigure, type PathCloudProps } from './cloudFigure'

/** 3D path cloud: time x price x density (density computed client-side from display_paths). Lazy-loaded. */
export default function PathCloud(props: PathCloudProps) {
  const { height = 480, futureDates, paths, overlay = true, title, isSample, nSimulated, cameraRef } = props
  const themeVersion = useThemeVersion()
  const grid = useMemo(() => cachedCloudDensity(paths), [paths])
  const { ref, webgl } = usePlotly(
    (gl) => (gl ? cloudFigure({ futureDates, paths, overlay, title, nSimulated }, grid) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [grid, futureDates, overlay, title, nSimulated, themeVersion],
  )
  useEffect(() => {
    if (cameraRef) cameraRef.current = ref.current
  })
  const emptyText = !grid ? 'No paths to draw' : !webgl ? '3D cloud needs WebGL, which is unavailable here. Use the 2D fan.' : ''
  return (
    <div data-testid="path-cloud" role="img" aria-label={`3D path cloud: time by price by density from ${grid?.nPaths ?? 0} simulated paths`}>
      <PlotFrame
        plotRef={ref}
        height={height}
        hasData={!!grid && webgl}
        emptyText={emptyText}
        testId="path-cloud-frame"
        pngName="path-cloud"
        isSample={isSample}
        csv={grid ? () => cloudCsv(grid, futureDates) : undefined}
        csvName="path-density.csv"
      />
    </div>
  )
}

/** Called from an idle callback once a result exists: fills the density cache so the toggle only pays WebGL init. */
export function prewarmCloud(paths: number[][]): void {
  cachedCloudDensity(paths)
}
