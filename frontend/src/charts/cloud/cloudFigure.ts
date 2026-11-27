import type { MutableRefObject } from 'react'
import { CAMERA_PRESETS, plotBaseLayout, readThemeTokens, sceneLayout, sequentialScale, surfaceLighting, withAlpha, type ThemeTokens } from '../plotTheme'
import { rowsToCsv } from '../common'
import { fmtDate } from '../../lib/words'
import type { PlotSpec } from '../usePlotly'
import { CLOUD_MAX_PATHS, computeDensity, overlayPaths, type DensityGrid } from './density'

/** Skip t=0 (all paths at S0) and scale each step so its most likely price band = 1. */
export const CLOUD_DENSITY_OPTS = { startStep: 1, normalise: 'peak' } as const

export const CLOUD_SUBTITLE = "Density per step, scaled so the most likely price band of each step is 1 (the first step is left out because every path starts at today's price)"

export function sourceNote(p: Pick<PathCloudProps, 'paths' | 'nSimulated'>): string {
  const n = Math.min(p.paths.length, CLOUD_MAX_PATHS)
  return `from ${n} display paths${p.nSimulated != null ? ` (of ${p.nSimulated.toLocaleString('en-US')} simulated)` : ''}`
}

export interface PathCloudProps {
  futureDates: string[]
  paths: number[][]
  /** Overlay a subsample of paths as scatter3d lines (default true). */
  overlay?: boolean
  title?: string
  height?: number
  isSample?: boolean
  /** Paths the simulation actually ran (shown in the subtitle next to the display-path count). */
  nSimulated?: number
  /** Receives the plot element so the chart card's camera buttons can drive the gl3d scene. */
  cameraRef?: MutableRefObject<HTMLDivElement | null>
}

/** ~`n` evenly spaced tick positions (step indices) with their date labels. */
export function dateTicks(steps: number[], dates: string[], n = 6): { vals: number[]; text: string[] } {
  if (steps.length === 0) return { vals: [], text: [] }
  const k = Math.min(n, steps.length)
  const vals: number[] = []
  for (let i = 0; i < k; i++) vals.push(steps[Math.round((i * (steps.length - 1)) / Math.max(1, k - 1))])
  const uniq = [...new Set(vals)]
  return { vals: uniq, text: uniq.map((s) => (dates[s] != null ? fmtDate(dates[s], 'short') : String(s))) }
}

export function cloudFigure(p: PathCloudProps, grid: DensityGrid | null = computeDensity(p.paths, CLOUD_DENSITY_OPTS), t: ThemeTokens = readThemeTokens()): PlotSpec | null {
  if (!grid) return null
  const base = plotBaseLayout(t)
  const ticks = dateTicks(grid.steps, p.futureDates)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data: any[] = [
    {
      type: 'surface', name: 'Density', x: grid.steps, y: grid.prices, z: grid.z,
      colorscale: sequentialScale(t),
      ...surfaceLighting(t),
      showscale: true,
      colorbar: { title: { text: 'Relative density', font: { color: t.textDim, size: 11 } }, tickfont: { color: t.textDim, size: 10 }, thickness: 10, len: 0.55 },
      hovertemplate: 'Step %{x}<br>Price %{y:,.2f}<br>Density %{z:.3f}<extra></extra>',
      contours: { z: { show: false } },
    },
  ]
  if (p.overlay !== false) {
    const ov = overlayPaths(p.paths)
    ov.ys.forEach((y, i) => {
      data.push({
        type: 'scatter3d', mode: 'lines', name: i === 0 ? 'Sample paths on the floor of the plot' : `Path ${i}`,
        showlegend: i === 0, legendgroup: 'paths',
        x: ov.steps, y, z: ov.steps.map(() => 0),
        line: { color: withAlpha(t.text, 0.25), width: 1 },
        hoverinfo: 'skip',
      })
    })
  }
  const sc = sceneLayout(t)
  const layout = {
    paper_bgcolor: base.paper_bgcolor,
    font: base.font,
    hoverlabel: base.hoverlabel,
    legend: { ...base.legend, orientation: 'h', y: 0, x: 0.02 },
    autosize: true,
    margin: { l: 0, r: 0, t: p.title ? 36 : 0, b: 0 },
    title: p.title ? { text: `${p.title}<br><sup>${CLOUD_SUBTITLE}; ${sourceNote(p)}</sup>`, font: { color: t.text, size: 14 } } : undefined,
    scene: {
      ...sc,
      xaxis: { ...sc.xaxis, title: { ...sc.xaxis.title, text: 'Time' }, tickmode: 'array', tickvals: ticks.vals, ticktext: ticks.text },
      yaxis: { ...sc.yaxis, title: { ...sc.yaxis.title, text: 'Price' }, tickformat: ',.0f' },
      zaxis: { ...sc.zaxis, title: { ...sc.zaxis.title, text: 'Relative density' }, tickformat: '.2f' },
      camera: CAMERA_PRESETS.iso,
      aspectmode: 'manual',
      aspectratio: { x: 1.8, y: 1, z: 0.6 },
    },
    uirevision: 'cloud',
  }
  return { data, layout }
}

export function cloudCsv(grid: DensityGrid, dates: string[]): string {
  return rowsToCsv([
    ['price', ...grid.steps.map((s) => dates[s] ?? s)],
    ...grid.z.map((row, i) => [grid.prices[i], ...row]),
  ])
}
