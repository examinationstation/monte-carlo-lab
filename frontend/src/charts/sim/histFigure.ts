/** The outcome histogram's figure (design-system 5.4): grey bars, loss tint at or below start, gain tint at or above target. */
import { fmtPct, fmtPrice, fmtPercentile } from '../../lib/format'
import { plotBaseLayout, fullTokens, histColors, type ThemeTokens } from '../plotTheme'
import type { Hist } from '../distribution/histMath'
import type { PlotSpec } from '../usePlotly'
import { priceTickFormat } from './fanFigure'

export const HIST_MARGIN = { l: 56, r: 16, t: 48, b: 40 } as const

export interface HistGeometry {
  xMin: number
  xMax: number
  edges: number[]
  counts: number[]
  total: number
}

export interface HistFigure extends PlotSpec {
  geometry: HistGeometry
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

export interface HistOpts {
  tokens: ThemeTokens
  S0: number | null
  target: number | null
  /** The marked percentile (5 to 95) and its price. */
  percentile: number
  percentileValue: number | null
}

/** The bin under a price (clamped to the first and last bin), or -1. */
export function binAt(edges: number[], x: number): number {
  const n = edges.length - 1
  if (n < 1 || !Number.isFinite(x)) return -1
  let lo = 0
  let hi = n - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (edges[mid] <= x) lo = mid
    else hi = mid - 1
  }
  return lo
}

export function buildHistFigure(h: Hist, o: HistOpts): HistFigure {
  const t = fullTokens(o.tokens)
  const hc = histColors(t)
  const edges = h.bin_edges
  const counts = h.counts
  const total = counts.reduce((a, b) => a + b, 0) || 1
  const n = counts.length

  // A single price (sigma 0) has no width: give the bar a visible one.
  const tiny = Math.max(Math.abs(edges[0]) * 0.01, 0.5)
  const x = new Array<number>(n)
  const w = new Array<number>(n)
  const y = new Array<number>(n)
  const colors = new Array<string>(n)
  for (let i = 0; i < n; i++) {
    const a = edges[i]
    const b = edges[i + 1]
    const width = b - a > 0 ? b - a : tiny
    x[i] = a + width / 2
    w[i] = width
    y[i] = counts[i] / total
    const right = a + width
    colors[i] = o.S0 != null && right <= o.S0 ? hc.below : o.target != null && a >= o.target ? hc.above : hc.bar
  }

  let lo = edges[0]
  let hi = edges[n] > edges[0] ? edges[n] : edges[0] + tiny
  for (const v of [o.S0, o.target, o.percentileValue]) {
    if (finite(v)) {
      lo = Math.min(lo, v)
      hi = Math.max(hi, v)
    }
  }
  const pad = (hi - lo) * 0.02
  const xMin = lo - pad
  const xMax = hi + pad

  const shapes: object[] = []
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const annotations: any[] = []
  // Labels that would overlap (same side, close together) stack upwards, 16 px apart.
  const placed: { v: number; right: boolean }[] = []
  const mark = (v: number | null, text: string, color: string, dash: string, width: number, side?: 'left' | 'right') => {
    if (!finite(v)) return
    shapes.push({ type: 'line', xref: 'x', yref: 'paper', x0: v, x1: v, y0: 0, y1: 1, line: { color, width, dash } })
    // Start sits left of its line and the percentile right of its line, so the two labels can never collide.
    const right = side ? side === 'right' : v > (xMin + xMax) / 2
    const shift = 16 * placed.filter((q) => q.right === right && Math.abs(q.v - v) < (xMax - xMin) * 0.3).length
    placed.push({ v, right })
    annotations.push({
      xref: 'x', yref: 'paper', x: v, y: 1, xanchor: right ? 'right' : 'left', yanchor: 'bottom', xshift: right ? -4 : 4, yshift: shift, text, showarrow: false,
      font: { color: t.text3, size: 12, family: t.fontSans },
    })
  }
  mark(o.S0, `Start ${fmtPrice(o.S0)}`, hc.start, 'dot', 1, 'left')
  mark(o.target, `Target ${fmtPrice(o.target)}`, hc.target, 'dash', 1)
  mark(o.percentileValue, `${fmtPercentile(o.percentile)}, ${fmtPrice(o.percentileValue)}`, hc.percentile, 'solid', 2, 'right')

  const base = plotBaseLayout(t)
  const yMax = Math.max(...y, 0.001) * 1.05
  const layout = {
    paper_bgcolor: base.paper_bgcolor,
    plot_bgcolor: base.plot_bgcolor,
    font: base.font,
    modebar: base.modebar,
    showlegend: false,
    hovermode: false,
    dragmode: false,
    autosize: true,
    bargap: 0,
    margin: { ...HIST_MARGIN },
    shapes,
    annotations,
    xaxis: { ...base.xaxis, automargin: false, range: [xMin, xMax], fixedrange: true, tickprefix: '$', tickformat: priceTickFormat(xMax - xMin) },
    yaxis: { ...base.yaxis, automargin: false, range: [0, yMax], fixedrange: true, tickformat: '.0%' },
  }
  const data = [
    {
      type: 'bar',
      name: 'Final prices',
      x,
      y,
      width: w,
      marker: { color: colors, line: { color: t.surface, width: 1 } },
      hoverinfo: 'none',
      showlegend: false,
    },
  ]
  return { data, layout, config: { responsive: false }, geometry: { xMin, xMax, edges, counts, total } }
}

/** Tooltip text of one bin. */
export function binRows(g: HistGeometry, i: number): { header: string; rows: { label: string; value: string }[] } {
  const a = g.edges[i]
  const b = g.edges[i + 1]
  const share = g.counts[i] / g.total
  return {
    header: 'Final price',
    rows: [
      { label: 'From', value: fmtPrice(a) },
      { label: 'To', value: fmtPrice(b) },
      { label: 'Share of paths', value: fmtPct(share) },
    ],
  }
}
