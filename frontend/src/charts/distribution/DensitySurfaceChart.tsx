import { useEffect, useMemo, type MutableRefObject } from 'react'
import {
  CAMERA_PRESETS, fullTokens, plotBaseLayout, readThemeTokens, sceneLayout, sequentialScale, useThemeVersion, withAlpha, type ThemeTokens,
} from '../plotTheme'
import { usePlotly, usePlotlyReady, type PlotSpec } from '../usePlotly'
import { buildDensitySurface, densitySurfaceSummary, type DensitySurface } from './densitySurface'

export interface DensitySurfaceFigureOptions {
  /** false => a flat heatmap of the same grid (no WebGL). Default true. */
  webgl?: boolean
  showScale?: boolean
}

/** Plotly figure: terminal return x horizon x density, plus the real median and 5/95 percentile lines. */
export function densitySurfaceFigure(s: DensitySurface, tokens: ThemeTokens = readThemeTokens(), opts: DensitySurfaceFigureOptions = {}): PlotSpec {
  const t = fullTokens(tokens)
  const base = plotBaseLayout(t)
  const scale = sequentialScale(t)
  const tpl = 'return %{x:+.1f}%<br>horizon %{y} days<br>density %{z:.4f} per 1%<extra></extra>'
  const showScale = opts.showScale !== false
  if (opts.webgl === false) {
    const data: PlotSpec['data'] = [
      {
        type: 'heatmap', x: s.returns, y: s.horizons, z: s.z, colorscale: scale, zmin: 0, name: 'density', showscale: showScale,
        colorbar: { thickness: 12, len: 0.7, tickfont: { color: t.textDim }, title: { text: 'density', font: { color: t.textDim } } },
        hovertemplate: tpl,
      },
      { type: 'scatter', mode: 'lines', x: s.p50, y: s.horizons, name: 'median', line: { color: t.text, width: 2 } },
      { type: 'scatter', mode: 'lines', x: s.p05, y: s.horizons, name: '5th percentile', line: { color: withAlpha(t.text, 0.6), width: 1, dash: 'dot' } },
      { type: 'scatter', mode: 'lines', x: s.p95, y: s.horizons, name: '95th percentile', line: { color: withAlpha(t.text, 0.6), width: 1, dash: 'dot' } },
    ]
    return {
      data,
      layout: {
        ...base,
        scene: undefined,
        margin: { l: 64, r: 16, t: 16, b: 48 },
        xaxis: { ...base.xaxis, title: { text: 'Terminal return (%)', font: { color: t.textDim } }, ticksuffix: '%' },
        yaxis: { ...base.yaxis, title: { text: 'Horizon (trading days)', font: { color: t.textDim } } },
        legend: { ...base.legend, orientation: 'h', y: -0.2 },
      },
    }
  }
  const data: PlotSpec['data'] = [
    {
      type: 'surface', name: 'density', x: s.returns, y: s.horizons, z: s.z, colorscale: scale, cmin: 0, cmax: s.zMax, showscale: showScale,
      colorbar: { thickness: 10, len: 0.55, x: 1.0, tickfont: { color: t.textDim, size: 10 }, title: { text: 'density', font: { color: t.textDim, size: 11 } } },
      lighting: { ambient: 0.62, diffuse: 0.85, specular: 0.28, roughness: 0.55, fresnel: 0.3 },
      contours: { z: { show: false } },
      hovertemplate: tpl,
    },
    {
      type: 'scatter3d', mode: 'lines', name: 'median return', x: s.p50, y: s.horizons, z: s.z50, line: { color: t.text, width: 5 },
      hovertemplate: 'median %{x:+.1f}%<br>horizon %{y} days<extra></extra>',
    },
    ...([['p05', '5th percentile (floor)'], ['p95', '95th percentile (floor)']] as const).map(([k, name]) => ({
      type: 'scatter3d', mode: 'lines', name, x: s[k], y: s.horizons, z: s.horizons.map(() => 0),
      line: { color: withAlpha(t.text, 0.55), width: 3, dash: 'dot' },
      hovertemplate: `${name}<br>%{x:+.1f}%<br>horizon %{y} days<extra></extra>`,
    })),
  ]
  const sc = sceneLayout(t)
  return {
    data,
    layout: {
      ...base,
      margin: { l: 0, r: 0, t: 0, b: 0 },
      legend: { ...base.legend, orientation: 'h', y: 0, x: 0.02 },
      scene: {
        ...sc,
        aspectmode: 'manual',
        aspectratio: { x: 1.5, y: 1.1, z: 0.55 },
        camera: CAMERA_PRESETS.iso,
        xaxis: { ...sc.xaxis, title: { ...sc.xaxis.title, text: 'Terminal return (%)' }, ticksuffix: '%' },
        yaxis: { ...sc.yaxis, title: { ...sc.yaxis.title, text: 'Horizon (trading days)' } },
        zaxis: { ...sc.zaxis, title: { ...sc.zaxis.title, text: 'Probability density' }, rangemode: 'tozero' },
      },
    },
  }
}

export interface DensitySurfaceChartProps {
  /** The paths to summarise (`display_paths`). */
  paths: number[][]
  S0?: number
  height?: number
  /** Force the flat heatmap (the "2D" mode). Default: 3D when WebGL exists. */
  flat?: boolean
  /** Receives the plot element so a camera button can call setSceneCamera(cameraRef.current, ...). */
  cameraRef?: MutableRefObject<HTMLDivElement | null>
  testId?: string
}

/** Lazy Plotly density-over-horizon surface (3D, or a heatmap without WebGL / in flat mode). Re-themes on toggle. */
export function DensitySurfaceChart({ paths, S0, height = 420, flat = false, cameraRef, testId = 'density-surface' }: DensitySurfaceChartProps) {
  const themeV = useThemeVersion()
  const ready = usePlotlyReady()
  // Skip the first slices: a horizon of a day or two is a needle that dwarfs everything else on the shared height axis.
  const surface = useMemo(() => {
    const len = Math.min(...paths.slice(0, 50).map((p) => p?.length ?? 0), Infinity)
    const startStep = Number.isFinite(len) && len > 24 ? Math.max(1, Math.round((len - 1) / 12)) : 1
    return buildDensitySurface(paths, { S0, startStep })
  }, [paths, S0])
  const { ref, webgl } = usePlotly(
    (gl) => (surface ? densitySurfaceFigure(surface, undefined, { webgl: gl && !flat }) : null),
    [surface, themeV, flat],
  )
  useEffect(() => {
    if (cameraRef) cameraRef.current = ref.current
  })
  return (
    <div style={{ position: 'relative', width: '100%', height }} data-testid={testId} data-mode={webgl && !flat ? '3d' : '2d-fallback'}>
      {!surface && <div className="grid h-full place-items-center text-sm text-muted">No paths to draw</div>}
      {surface && !ready && (
        <div role="status" aria-label="Loading chart" className="absolute inset-0 grid place-items-center text-sm text-muted">
          Loading chart...
        </div>
      )}
      <div
        ref={ref}
        role="img"
        aria-label={surface ? densitySurfaceSummary(surface) : 'Return density by horizon (no data)'}
        style={{ width: '100%', height, display: surface ? 'block' : 'none' }}
      />
    </div>
  )
}
