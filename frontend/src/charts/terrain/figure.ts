import { CAMERA_PRESETS, fullTokens, plotBaseLayout, readThemeTokens, sceneLayout, sequentialScale, surfaceLighting, withAlpha, type ThemeTokens } from '../plotTheme'
import type { PlotSpec } from '../usePlotly'
import type { Terrain } from './terrain'

export interface TerrainFigureOptions {
  /** false => a flat heatmap of the same grid (no WebGL available). Default true. */
  webgl?: boolean
  /** Draw the median ridge and the 5th/95th percentile lines. Default true. */
  ridge?: boolean
  /** Show the colour bar. Default true. */
  showScale?: boolean
  /** Axis title for the price axis (default 'Price'). */
  priceTitle?: string
  /** Hover text unit prefix for prices (default '$'). */
  currency?: string
}

/** Plotly figure for a probability terrain: surface (day x price x density) plus the real quantile lines. */
export function terrainFigure(terrain: Terrain, tokens: ThemeTokens = readThemeTokens(), opts: TerrainFigureOptions = {}): PlotSpec {
  const t = fullTokens(tokens)
  const base = plotBaseLayout(t)
  const cur = opts.currency ?? '$'
  const priceTitle = opts.priceTitle ?? 'Price'
  const showRidge = opts.ridge !== false
  const scale = sequentialScale(t)
  const xs = terrain.steps

  if (opts.webgl === false) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any[] = [
      {
        type: 'heatmap', x: xs, y: terrain.prices, z: terrain.z, colorscale: scale, zmin: 0, name: 'density',
        showscale: opts.showScale !== false,
        colorbar: { thickness: 12, len: 0.7, tickfont: { color: t.textDim }, title: { text: 'density', font: { color: t.textDim } } },
        hovertemplate: `day %{x}<br>${cur}%{y:,.2f}<br>density %{z:.4f} per ${cur}<extra></extra>`,
      },
    ]
    if (showRidge) {
      data.push({ type: 'scatter', mode: 'lines', x: xs, y: terrain.ridge.p50, name: 'median', line: { color: t.text, width: 2 } })
      for (const [k, name] of [['p05', '5th percentile'], ['p95', '95th percentile']] as const) {
        data.push({ type: 'scatter', mode: 'lines', x: xs, y: terrain.ridge[k], name, line: { color: withAlpha(t.text, 0.6), width: 1, dash: 'dot' } })
      }
    }
    return {
      data,
      layout: {
        ...base,
        margin: { l: 64, r: 16, t: 16, b: 48 },
        xaxis: { ...base.xaxis, title: { text: 'Trading days ahead', font: { color: t.textDim } } },
        yaxis: { ...base.yaxis, title: { text: priceTitle, font: { color: t.textDim } } },
        legend: { ...base.legend, orientation: 'h', y: -0.2 },
      },
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data: any[] = [
    {
      type: 'surface', name: 'density', x: xs, y: terrain.prices, z: terrain.z,
      colorscale: scale, cmin: 0, cmax: terrain.zMax,
      showscale: opts.showScale !== false,
      colorbar: { thickness: 10, len: 0.55, x: 1.0, tickfont: { color: t.textDim, size: 10 }, title: { text: 'density', font: { color: t.textDim, size: 11 } } },
      ...surfaceLighting(t),
      // Faint contour lines projected onto the floor (like a topographic map under the terrain).
      contours: { z: { show: true, usecolormap: true, project: { z: true }, width: 1 } },
      hovertemplate: `day %{x}<br>${cur}%{y:,.2f}<br>density %{z:.4f} per ${cur}<extra></extra>`,
    },
  ]
  if (showRidge) {
    data.push({
      type: 'scatter3d', mode: 'lines', name: 'median', x: xs, y: terrain.ridge.p50, z: terrain.ridge.z50,
      line: { color: t.text, width: 5 },
      hovertemplate: `median<br>day %{x}<br>${cur}%{y:,.2f}<extra></extra>`,
    })
    for (const [k, name] of [['p05', '5th percentile (floor)'], ['p95', '95th percentile (floor)']] as const) {
      data.push({
        type: 'scatter3d', mode: 'lines', name, x: xs, y: terrain.ridge[k], z: xs.map(() => 0),
        line: { color: withAlpha(t.text, 0.55), width: 3, dash: 'dot' },
        hovertemplate: `${name}<br>day %{x}<br>${cur}%{y:,.2f}<extra></extra>`,
      })
    }
  }
  const scene = sceneLayout(t)
  return {
    data,
    layout: {
      ...base,
      margin: { l: 0, r: 0, t: 0, b: 0 },
      legend: { ...base.legend, orientation: 'h', y: 0, x: 0.02 },
      scene: {
        ...scene,
        aspectmode: 'manual',
        aspectratio: { x: 1.5, y: 1.1, z: 0.55 },
        camera: CAMERA_PRESETS.iso,
        xaxis: { ...scene.xaxis, title: { ...scene.xaxis.title, text: 'Trading days ahead' } },
        yaxis: { ...scene.yaxis, title: { ...scene.yaxis.title, text: priceTitle } },
        zaxis: { ...scene.zaxis, title: { ...scene.zaxis.title, text: 'Probability density' }, rangemode: 'tozero' },
      },
    },
  }
}
