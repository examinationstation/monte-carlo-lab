/** The outcome histogram's figure (design-system 5.4): grey bars, loss tint at or below start, gain tint at or above target. */
import { fmtPct, fmtPrice, fmtPercentile } from '../../lib/format'
import { plotBaseLayout, fullTokens, histColors, withAlpha, type ThemeTokens } from '../plotTheme'
import type { Hist } from '../distribution/histMath'
import type { PlotSpec } from '../usePlotly'
import { priceTickFormat } from './fanFigure'

/** Lines closer than this many plot pixels stagger their labels. */
export const CLOSE_PX = 120

/** The histogram's sizes: panel (the default), main (the chart card) and compact (beside the fan on wide screens). */
export type HistVariant = 'panel' | 'compact' | 'main'

export const HIST_MARGIN = { l: 56, r: 16, t: 48, b: 40 } as const
export const HIST_MARGINS: Record<HistVariant, { l: number; r: number; t: number; b: number }> = {
  panel: HIST_MARGIN,
  main: { l: 64, r: 20, t: 52, b: 44 },
  compact: { l: 40, r: 10, t: 10, b: 28 },
}

export interface HistGeometry {
  xMin: number
  xMax: number
  edges: number[]
  counts: number[]
  total: number
  margin: { l: number; r: number; t: number; b: number }
}

export interface HistFigure extends PlotSpec {
  geometry: HistGeometry
  /** The full bar heights (shares of paths). Grow-in scales these; the figure itself holds them at full size. */
  barY: number[]
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

export interface HistOpts {
  tokens: ThemeTokens
  S0: number | null
  target: number | null
  /** The marked percentile (5 to 95) and its price. */
  percentile: number
  percentileValue: number | null
  /** Estimated chart width in px, for label placement (default 560). */
  plotWidth?: number
  /** Size of the figure (default panel). Compact drops the line labels and shows four ticks. */
  variant?: HistVariant
  /** The bin to highlight: it takes the accent and the other bars dim. */
  selectedBin?: number | null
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
  const variant: HistVariant = o.variant ?? 'panel'
  const margin = HIST_MARGINS[variant]
  const compact = variant === 'compact'
  const edges = h.bin_edges
  const counts = h.counts
  const total = counts.reduce((a, b) => a + b, 0) || 1
  const n = counts.length
  const sel = o.selectedBin != null && Number.isInteger(o.selectedBin) && o.selectedBin >= 0 && o.selectedBin < n ? o.selectedBin : null

  // A single price (sigma 0) has no width: give the bar a visible one.
  const tiny = Math.max(Math.abs(edges[0]) * 0.01, 0.5)
  const x = new Array<number>(n)
  const w = new Array<number>(n)
  const y = new Array<number>(n)
  const colors = new Array<string>(n)
  const lineColors = new Array<string>(n)
  const lineWidths = new Array<number>(n)
  // Dimmed bars keep their hue family (loss, gain, neutral) at a quarter opacity.
  const dimmed = {
    bar: withAlpha(t.text3, 0.25),
    below: withAlpha(t.loss, 0.25),
    above: withAlpha(t.gain, 0.25),
  }
  for (let i = 0; i < n; i++) {
    const a = edges[i]
    const b = edges[i + 1]
    const width = b - a > 0 ? b - a : tiny
    x[i] = a + width / 2
    w[i] = width
    y[i] = counts[i] / total
    const right = a + width
    const base = o.S0 != null && right <= o.S0 ? hc.below : o.target != null && a >= o.target ? hc.above : hc.bar
    lineColors[i] = i === sel ? hc.percentile : t.surface
    lineWidths[i] = i === sel ? 2 : 1
    if (sel == null) colors[i] = base
    // The chosen bar is a lighter tint with an accent outline, so it does not compete with the solid percentile line.
    else if (i === sel) colors[i] = withAlpha(t.accent, 0.5)
    else colors[i] = base === hc.below ? dimmed.below : base === hc.above ? dimmed.above : dimmed.bar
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
  // Start labels sit left of their line, Target and percentile labels right of theirs. Lines closer than CLOSE_PX on the plot
  // put their labels at different heights, 16 px apart, so the label boxes never overlap.
  const plotW = Math.max(120, (o.plotWidth ?? 560) - margin.l - margin.r)
  const span = xMax - xMin || 1
  const marks: { v: number; text: string; color: string; dash: string; width: number; anchor: 'left' | 'right'; level: number; order: number }[] = []
  // Compact figures draw the lines without text: the numbers sit in the card beside them.
  const add = (v: number | null, text: string, color: string, dash: string, width: number, anchor: 'left' | 'right') => {
    if (finite(v)) marks.push({ v, text: compact ? '' : text, color, dash, width, anchor, level: 0, order: marks.length })
  }
  add(o.S0, `Start ${fmtPrice(o.S0)}`, hc.start, 'dot', 1, 'right')
  add(o.target, `Target ${fmtPrice(o.target)}`, hc.target, 'dash', 1, 'left')
  add(o.percentileValue, `${fmtPercentile(o.percentile)}, ${fmtPrice(o.percentileValue)}`, hc.percentile, 'solid', 2, 'left')
  const byX = [...marks].sort((p, q) => p.v - q.v)
  byX.forEach((m, i) => {
    const prev = byX[i - 1]
    if (prev && ((m.v - prev.v) / span) * plotW < CLOSE_PX) m.level = prev.level + 1
  })
  for (const m of marks) {
    shapes.push({ type: 'line', xref: 'x', yref: 'paper', x0: m.v, x1: m.v, y0: 0, y1: 1, line: { color: m.color, width: m.width, dash: m.dash } })
    if (m.text === '') continue
    annotations.push({
      xref: 'x', yref: 'paper', x: m.v, y: 1, xanchor: m.anchor, yanchor: 'bottom', xshift: m.anchor === 'left' ? 4 : -4, yshift: 16 * m.level, text: m.text, showarrow: false,
      font: { color: t.text3, size: 12, family: t.fontSans },
    })
  }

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
    margin: { ...margin },
    shapes,
    annotations,
    xaxis: {
      ...base.xaxis,
      automargin: false,
      range: [xMin, xMax],
      fixedrange: true,
      tickprefix: '$',
      tickformat: priceTickFormat(xMax - xMin),
      ...(compact ? { nticks: 4 } : {}),
    },
    yaxis: { ...base.yaxis, automargin: false, range: [0, yMax], fixedrange: true, tickformat: '.0%' },
  }
  const data = [
    {
      type: 'bar',
      name: 'Final prices',
      x,
      y,
      width: w,
      marker: { color: colors, line: { color: lineColors, width: lineWidths } },
      hoverinfo: 'none',
      showlegend: false,
    },
  ]
  return { data, layout, config: { responsive: false }, geometry: { xMin, xMax, edges, counts, total, margin: { ...margin } }, barY: [...y] }
}

/** The figure with its bars scaled to `k` (0 to 1) of their height: the grow-in draws the same figure at each step. */
export function scaleBars(fig: HistFigure, k: number): HistFigure {
  if (k >= 1) return fig
  const trace = fig.data[0] as Record<string, unknown>
  return { ...fig, data: [{ ...trace, y: fig.barY.map((v) => v * k) }, ...fig.data.slice(1)] }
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
