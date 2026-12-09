import { useMemo } from 'react'
import { fullTokens, plotBaseLayout, readThemeTokens, sequentialScale, useThemeVersion, type ThemeTokens } from '../plotTheme'
import { usePlotly, type PlotSpec } from '../usePlotly'
import { PlotFrame, rowsToCsv } from '../common'
import { buildDensitySurface, densitySurfaceSummary, type DensitySurface } from './densitySurface'

/** Price at a return in percent: the surface grid is in returns, the heatmap shows prices. */
const priceAt = (S0: number, retPct: number) => S0 * (1 + retPct / 100)

/**
 * Plotly figure: end price (x) by horizon (y), colour is the density of paths. Median and 5th and 95th percentile lines
 * sit on top. Every number comes from the paths that built the surface.
 */
export function densityHeatmapFigure(s: DensitySurface, tokens: ThemeTokens = readThemeTokens()): PlotSpec {
  const t = fullTokens(tokens)
  const base = plotBaseLayout(t)
  const x = s.returns.map((r) => priceAt(s.S0, r))
  // Density per 1 unit of price (the surface holds density per percentage point of return).
  const perUnit = 100 / s.S0
  const z = s.z.map((row) => row.map((d) => d * perUnit))
  const line = (name: string, key: 'p05' | 'p50' | 'p95') => ({
    type: 'scatter', mode: 'lines', name, x: s[key].map((r) => priceAt(s.S0, r)), y: s.horizons,
    line: key === 'p50' ? { color: t.text, width: 2 } : { color: t.textDim, width: 1, dash: 'dot' },
    hovertemplate: `${name}<br>price %{x:,.2f}<br>horizon %{y} days<extra></extra>`,
  })
  return {
    data: [
      {
        type: 'heatmap', x, y: s.horizons, z, colorscale: sequentialScale(t), zmin: 0, name: 'Density', showscale: true,
        colorbar: { thickness: 12, len: 0.7, tickfont: { color: t.text3 }, title: { text: 'Density', font: { color: t.textDim } } },
        hovertemplate: 'price %{x:,.2f}<br>horizon %{y} days<br>density %{z:.4f} per $1<extra></extra>',
      },
      line('Median', 'p50'),
      line('5th percentile', 'p05'),
      line('95th percentile', 'p95'),
    ],
    layout: {
      ...base,
      margin: { l: 64, r: 16, t: 16, b: 56 },
      xaxis: { ...base.xaxis, title: { text: 'End price', font: { color: t.textDim } }, tickprefix: '$', tickformat: ',.0f' },
      yaxis: { ...base.yaxis, title: { text: 'Horizon (trading days)', font: { color: t.textDim } } },
      showlegend: true,
      legend: { ...base.legend, orientation: 'h', y: -0.2 },
      hovermode: 'closest',
    },
  }
}

export function densityHeatmapCsv(s: DensitySurface): string {
  const rows: unknown[][] = [['horizon_steps', 'price', 'density_per_dollar']]
  s.horizons.forEach((h, i) => s.returns.forEach((r, j) => rows.push([h, priceAt(s.S0, r), s.z[i][j] * (100 / s.S0)])))
  return rowsToCsv(rows)
}

export interface DensityHeatmapChartProps {
  /** The paths to summarise (`display_paths`). */
  paths: number[][]
  S0?: number
  height?: number
  testId?: string
}

/** Lazy Plotly heatmap of price by horizon. Re-themes on toggle. */
export function DensityHeatmapChart({ paths, S0, height = 420, testId = 'density-heatmap' }: DensityHeatmapChartProps) {
  const themeV = useThemeVersion()
  // Skip the first slices: a horizon of a day or two is a needle that dwarfs everything else on the shared colour scale.
  const surface = useMemo(() => {
    const len = Math.min(...paths.slice(0, 50).map((p) => p?.length ?? 0), Infinity)
    const startStep = Number.isFinite(len) && len > 24 ? Math.max(1, Math.round((len - 1) / 12)) : 1
    return buildDensitySurface(paths, { S0, startStep })
  }, [paths, S0])
  const { ref } = usePlotly(() => (surface ? densityHeatmapFigure(surface) : null), [surface, themeV])
  return (
    <div style={{ position: 'relative', width: '100%', minWidth: 0 }} data-testid={testId}>
      <div role="img" aria-label={surface ? densitySurfaceSummary(surface) : 'Return density by horizon (no data)'}>
        <PlotFrame
          plotRef={ref} height={height} hasData={surface !== null} emptyText="No paths to draw" testId={`${testId}-plot`}
          pngName="density-heatmap" csv={() => (surface ? densityHeatmapCsv(surface) : '')} csvName="density-heatmap.csv"
        />
      </div>
    </div>
  )
}
