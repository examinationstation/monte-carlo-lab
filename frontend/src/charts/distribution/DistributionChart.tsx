import { useEffect, useRef } from 'react'
import { plotlyIfLoaded, usePlotly, type PlotSpec } from '../usePlotly'
import { fullTokens, histColors, plotBaseLayout, readThemeTokens, useThemeVersion, type ThemeTokens } from '../plotTheme'
import { PlotFrame, rowsToCsv } from '../common'
import { histTotal, histCdf, type Hist } from './histMath'

export interface DistributionChartProps {
  hist: Hist
  kde?: { x: number[]; y: number[] } | null
  S0: number
  varPrice: number
  cvarPrice: number
  /** Confidence as a fraction, e.g. 0.95 */
  confidence: number
  /** Called with the new confidence when the VaR line is dragged */
  onConfidenceChange?: (c: number) => void
  height?: number
}

export const VAR_SHAPE_INDEX = 1

/** Densities (count / (n * width)) so the KDE and the bars share a y scale. */
export function histDensity(h: Hist): number[] {
  const tot = histTotal(h)
  return h.counts.map((c, i) => {
    const w = h.bin_edges[i + 1] - h.bin_edges[i]
    return tot > 0 && w > 0 ? c / (tot * w) : 0
  })
}

function vline(x: number, color: string, dash: string, editable = false) {
  return {
    type: 'line', xref: 'x', yref: 'paper', x0: x, x1: x, y0: 0, y1: 1,
    line: { color, width: 2, dash }, editable,
  }
}

export function distributionFigure(p: DistributionChartProps, tokens: ThemeTokens = readThemeTokens()): PlotSpec | null {
  const t = fullTokens(tokens)
  if (!p.hist || p.hist.counts.length === 0) return null
  const base = plotBaseLayout(t)
  const hc = histColors(t)
  const mid = p.hist.counts.map((_, i) => (p.hist.bin_edges[i] + p.hist.bin_edges[i + 1]) / 2)
  const width = p.hist.counts.map((_, i) => p.hist.bin_edges[i + 1] - p.hist.bin_edges[i])
  const dens = histDensity(p.hist)
  const pct = Math.round(p.confidence * 1000) / 10
  const data: PlotSpec['data'] = [
    {
      type: 'bar', name: 'Terminal price (histogram)', x: mid, width, y: dens,
      marker: { color: hc.bar },
      hovertemplate: 'price %{x:,.2f}<br>density %{y:.4g}<extra></extra>',
    },
  ]
  if (p.kde && p.kde.x.length > 0) {
    data.push({ type: 'scatter', mode: 'lines', name: 'Smoothed density', x: p.kde.x, y: p.kde.y, line: { color: t.accent, width: 2 }, hoverinfo: 'skip' })
  }
  const ymax = Math.max(...dens, ...(p.kde?.y ?? [0])) * 1.12
  const ann = (x: number, text: string, shift: number) => ({
    x, y: 1, yref: 'paper', xref: 'x', text, showarrow: false, yanchor: 'bottom', xanchor: 'center',
    font: { color: t.text, size: 12 }, yshift: shift,
  })
  return {
    data,
    layout: {
      ...base,
      autosize: true,
      bargap: 0,
      hovermode: 'closest',
      showlegend: true,
      legend: { ...base.legend, orientation: 'h', y: -0.2 },
      margin: { l: 56, r: 24, t: 52, b: 56 },
      xaxis: { ...base.xaxis, tickprefix: '$', tickformat: ',.0f', title: { text: 'Terminal price', font: { color: t.textDim } } },
      yaxis: { ...base.yaxis, title: { text: 'Relative frequency', font: { color: t.textDim } }, showticklabels: false, range: [0, ymax], rangemode: 'tozero' },
      shapes: [vline(p.S0, t.borderStrong, 'dot'), vline(p.varPrice, t.loss, 'dash', true), vline(p.cvarPrice, t.warning, 'longdash')],
      annotations: [ann(p.S0, 'Today', 0), ann(p.varPrice, `Value at risk (${pct}%)`, 14), ann(p.cvarPrice, `Expected shortfall (${pct}%)`, 0)],
      uirevision: 'dist',
    },
  }
}

export function distributionCsv(hist: Hist, kde?: { x: number[]; y: number[] } | null): string {
  const dens = histDensity(hist)
  const rows: unknown[][] = [['bin_lo', 'bin_hi', 'count', 'density']]
  hist.counts.forEach((c, i) => rows.push([hist.bin_edges[i], hist.bin_edges[i + 1], c, dens[i]]))
  if (kde && kde.x.length > 0) {
    rows.push([], ['kde_x', 'kde_y'])
    kde.x.forEach((x, i) => rows.push([x, kde.y[i]]))
  }
  return rowsToCsv(rows)
}

/** Confidence implied by a dragged VaR line at `price`, clamped to 80..99.9 %. */
export function confidenceFromPrice(h: Hist, price: number): number {
  const c = 1 - histCdf(h, price)
  if (!Number.isFinite(c)) return 0.95
  return Math.min(0.999, Math.max(0.8, Math.round(c * 1000) / 1000))
}

type PlotlyDiv = HTMLDivElement & {
  on?: (n: string, f: (e: Record<string, number>) => void) => void
  removeAllListeners?: (n: string) => void
}

export function DistributionChart(props: DistributionChartProps) {
  const { height = 380, hist, kde, onConfidenceChange } = props
  const themeVersion = useThemeVersion()
  const fig = distributionFigure(props)
  const { ref, drawCount } = usePlotly(() => distributionFigure(props), [hist, kde, props.S0, themeVersion])
  const drawn = fig !== null

  // Slider / drag changes only move the three lines: relayout shapes+annotations (no trace rebuild),
  // coalesced to one update per animation frame. A full redraw (data/theme change) already used the latest props.
  const fullKey = useRef<unknown[]>([])
  const raf = useRef(0)
  useEffect(() => {
    const key = [hist, kde, props.S0, themeVersion, drawn, drawCount]
    const same = key.every((v, i) => v === fullKey.current[i])
    fullKey.current = key
    const el = ref.current
    const P = plotlyIfLoaded()
    if (!same || !drawn || !el || !P || typeof P.relayout !== 'function') return
    cancelAnimationFrame(raf.current)
    raf.current = requestAnimationFrame(() => {
      const f = distributionFigure(props)
      if (f && ref.current) void Promise.resolve(P.relayout(ref.current, { shapes: f.layout.shapes, annotations: f.layout.annotations })).catch(() => undefined)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.varPrice, props.cvarPrice, props.confidence, hist, kde, props.S0, themeVersion, drawn, drawCount])
  useEffect(() => () => cancelAnimationFrame(raf.current), [])

  useEffect(() => {
    const el = ref.current as PlotlyDiv | null
    if (!el || typeof el.on !== 'function' || !onConfidenceChange) return
    el.on('plotly_relayout', (e) => {
      const x = e[`shapes[${VAR_SHAPE_INDEX}].x0`]
      if (typeof x === 'number' && Number.isFinite(x)) onConfidenceChange(confidenceFromPrice(hist, x))
    })
    return () => el.removeAllListeners?.('plotly_relayout')
  }, [ref, hist, onConfidenceChange, drawn, drawCount])

  return (
    <PlotFrame
      plotRef={ref}
      height={height}
      hasData={drawn}
      emptyText="No terminal histogram"
      testId="distribution-chart"
      pngName="terminal-distribution"
      csv={() => distributionCsv(hist, kde)}
      csvName="terminal-distribution.csv"
    />
  )
}
