/**
 * The simulator's main figure (design-system 5.1 to 5.3): percentile bands in one hue, the median, optional individual
 * paths, the start price and the target and stop levels. Pure functions: the component only draws what they return.
 *
 * Geometry is deterministic on purpose (fixed margins, no automargin, explicit axis ranges, no Plotly hover), so the
 * chart can turn a pointer position into a step and a price itself and drive the HTML tooltip and crosshair from it.
 */
import { fmtPrice } from '../../lib/format'
import { plotBaseLayout, withAlpha, type ThemeTokens, fullTokens, fanColors } from '../plotTheme'
import type { PlotSpec } from '../usePlotly'

export type FanMode = 'fan' | 'paths'

/** Plot margins in px (design-system 5.1). */
export const FAN_MARGIN = { l: 56, r: 16, t: 16, b: 40 } as const

/** In Paths mode the bands fade to this share of their opacity (5.3). */
export const PATHS_BAND_SCALE = 0.4
/** More than this many paths are drawn with WebGL. */
export const GL_PATH_THRESHOLD = 50

export interface FanInput {
  futureDates: string[]
  /** Price quantiles per step, keys "p01" ... "p99". */
  quantiles: Record<string, number[]>
  /** Display paths, each as long as futureDates. */
  paths: number[][]
  S0?: number | null
  historyDates?: string[]
  historyClose?: number[]
  target?: number | null
  stop?: number | null
}

export interface FanGeometry {
  /** Milliseconds of every step (index 0 is the last data day). */
  ms: Float64Array
  xMin: number
  xMax: number
  yMin: number
  yMax: number
  /** Index of the trace holding all paths, or -1. */
  pathTrace: number
}

export interface FanFigure extends PlotSpec {
  geometry: FanGeometry
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** ISO dates to milliseconds since the epoch (UTC). Unreadable dates become NaN. */
export function datesToMs(dates: string[]): Float64Array {
  const out = new Float64Array(dates.length)
  for (let i = 0; i < dates.length; i++) out[i] = Date.parse(dates[i])
  return out
}

/** The nearest step to a time, by binary search. -1 when there are no steps. */
export function nearestStep(ms: ArrayLike<number>, t: number): number {
  const n = ms.length
  if (n === 0 || !Number.isFinite(t)) return -1
  let lo = 0
  let hi = n - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (ms[mid] < t) lo = mid + 1
    else hi = mid
  }
  if (lo > 0 && Math.abs(ms[lo - 1] - t) <= Math.abs(ms[lo] - t)) return lo - 1
  return lo
}

/** Drawn points per path: about one per pixel column of a wide plot. Values read elsewhere always use the full paths. */
export const PATH_DRAW_POINTS = 1000

/** Step indices to draw: every k-th step, always including the first and the last. */
export function drawIndices(len: number, maxPoints: number = PATH_DRAW_POINTS): number[] {
  if (len <= maxPoints || maxPoints < 2) return Array.from({ length: len }, (_, i) => i)
  const stride = Math.ceil((len - 1) / (maxPoints - 1))
  const idx: number[] = []
  for (let i = 0; i < len - 1; i += stride) idx.push(i)
  idx.push(len - 1)
  return idx
}

/**
 * Every path in ONE trace: paths one after another, a gap (NaN) between them. Typed arrays keep the build cheap. x is
 * milliseconds, so the axis must be of type date. Each path is decimated to at most `maxPoints` drawn points (first and
 * last always kept); pass Infinity to draw every step.
 */
export function pathsXY(ms: Float64Array, paths: number[][], maxPoints: number = PATH_DRAW_POINTS): { x: Float64Array; y: Float64Array } {
  const n = paths.length
  const len = ms.length
  if (n === 0 || len === 0) return { x: new Float64Array(0), y: new Float64Array(0) }
  const idx = drawIndices(len, maxPoints)
  const m = idx.length
  const total = n * m + (n - 1)
  const x = new Float64Array(total)
  const y = new Float64Array(total)
  const xs = new Float64Array(m)
  for (let j = 0; j < m; j++) xs[j] = ms[idx[j]]
  let k = 0
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      x[k] = NaN
      y[k] = NaN
      k++
    }
    x.set(xs, k)
    const p = paths[i]
    for (let j = 0; j < m; j++) {
      const v = p[idx[j]]
      y[k + j] = v === undefined ? NaN : v
    }
    k += m
  }
  return { x, y }
}

/** Tick format that keeps small prices readable. */
export function priceTickFormat(span: number): string {
  return span < 5 ? ',.2f' : span < 50 ? ',.1f' : ',.0f'
}

/** The last `k` points of the history: enough context without squeezing the forecast. */
function historyTail(input: FanInput, steps: number): { x: Float64Array; y: number[] } | null {
  const d = input.historyDates
  const c = input.historyClose
  if (!d || !c || d.length === 0 || d.length !== c.length) return null
  const k = Math.min(d.length, Math.max(30, Math.ceil(steps * 0.5)))
  const dates = d.slice(d.length - k)
  return { x: datesToMs(dates), y: c.slice(c.length - k) }
}

const QUANTILE_KEYS = ['p01', 'p05', 'p25', 'p50', 'p75', 'p95', 'p99']

/** Number of band pairs (p99/p01, p95/p05, p75/p25) that have data. */
function bandPairs(q: Record<string, number[]>, n: number): number {
  const has = (k: string) => Array.isArray(q[k]) && q[k].length === n && n > 0
  return [['p99', 'p01'], ['p95', 'p05'], ['p75', 'p25']].filter(([hi, lo]) => has(hi) && has(lo)).length
}

function startPrice(input: FanInput): number | undefined {
  return finite(input.S0) ? input.S0 : (input.paths[0]?.[0] ?? input.quantiles.p50?.[0])
}

/** Axis ranges (x: history start to forecast end; y: everything drawn, padded 5%) and the index of the paths trace. */
export function fanGeometry(input: FanInput, o: { mode: FanMode; ms?: Float64Array }): FanGeometry {
  const q = input.quantiles
  const ms = o.ms ?? datesToMs(input.futureDates)
  const n = ms.length
  const showPaths = o.mode === 'paths' && input.paths.length > 0
  const hist = historyTail(input, n - 1)
  const xMin = hist ? hist.x[0] : ms[0]
  const xMax = n > 0 ? ms[n - 1] : xMin
  let lo = Infinity
  let hi = -Infinity
  const take = (v: number) => {
    if (v < lo) lo = v
    if (v > hi) hi = v
  }
  for (const k of QUANTILE_KEYS) if (Array.isArray(q[k]) && q[k].length === n) for (const v of q[k]) if (finite(v)) take(v)
  if (showPaths) {
    // Plain comparisons: NaN fails both, so gaps are skipped without a call per point.
    let pl = lo
    let ph = hi
    for (let j = 0; j < input.paths.length; j++) {
      const p = input.paths[j]
      for (let i = 0; i < p.length; i++) {
        const v = p[i]
        if (v < pl) pl = v
        if (v > ph) ph = v
      }
    }
    if (Number.isFinite(pl)) take(pl)
    if (Number.isFinite(ph)) take(ph)
  }
  if (hist) for (const v of hist.y) if (finite(v)) take(v)
  for (const v of [startPrice(input), input.target, input.stop]) if (finite(v)) take(v)
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    lo = 0
    hi = 1
  }
  const span = hi - lo
  const pad = span > 0 ? span * 0.05 : Math.max(Math.abs(hi) * 0.02, 0.5)
  return { ms, xMin, xMax, yMin: lo - pad, yMax: hi + pad, pathTrace: showPaths ? bandPairs(q, n) * 2 : -1 }
}

/** The figure of the main chart. Pass `geometry` (from fanGeometry) to share it with the pointer maths. */
export function buildFanFigure(input: FanInput, o: { webgl: boolean; tokens: ThemeTokens; mode: FanMode; ms?: Float64Array; geometry?: FanGeometry }): FanFigure {
  const t = fullTokens(o.tokens)
  const fc = fanColors(t)
  const q = input.quantiles
  const geometry = o.geometry ?? fanGeometry(input, { mode: o.mode, ms: o.ms })
  const ms = geometry.ms
  const n = ms.length
  const showPaths = o.mode === 'paths' && input.paths.length > 0
  const bandScale = o.mode === 'paths' ? PATHS_BAND_SCALE : 1
  const has = (k: string) => Array.isArray(q[k]) && q[k].length === n && n > 0

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data: any[] = []
  const edge = (name: string, y: number[]) => ({ type: 'scatter', mode: 'lines', name, x: ms, y, line: { width: 0 }, hoverinfo: 'none', showlegend: false })
  const band = (hi: string, lo: string, alpha: number) => {
    if (!has(hi) || !has(lo)) return
    data.push(edge(hi, q[hi]))
    data.push({ ...edge(lo, q[lo]), fill: 'tonexty', fillcolor: withAlpha(t.accent, alpha * bandScale) })
  }
  band('p99', 'p01', t.bandAlpha.tail)
  band('p95', 'p05', t.bandAlpha.outer)
  band('p75', 'p25', t.bandAlpha.inner)

  if (showPaths) {
    const { x, y } = pathsXY(ms, input.paths)
    data.push({
      type: o.webgl && input.paths.length > GL_PATH_THRESHOLD ? 'scattergl' : 'scatter',
      mode: 'lines',
      name: 'paths',
      x,
      y,
      connectgaps: false,
      line: { color: fc.path, width: 1 },
      hoverinfo: 'none',
      showlegend: false,
    })
  }

  if (has('p50')) data.push({ ...edge('p50', q.p50), line: { color: fc.median, width: 2 } })

  const hist = historyTail(input, n - 1)
  if (hist) data.push({ type: 'scatter', mode: 'lines', name: 'history', x: hist.x, y: hist.y, line: { color: fc.history, width: 1.5 }, hoverinfo: 'none', showlegend: false })

  // Reference levels: start (dotted), target (dashed gain), stop (dashed warning).
  const { xMin, xMax, yMin, yMax } = geometry
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const annotations: any[] = []
  const level = (v: number | null | undefined, name: string, color: string, dash: string) => {
    if (!finite(v) || n === 0) return
    data.push({ type: 'scatter', mode: 'lines', name, x: [xMin, xMax], y: [v, v], line: { color, width: 1, dash }, hoverinfo: 'none', showlegend: false })
    // Start sits at the left end of its line, on the plot background; Target and Stop stay at the right end.
    const left = name === 'Start'
    annotations.push({
      xref: 'paper', x: left ? 0 : 1, xanchor: left ? 'left' : 'right', xshift: left ? 4 : 0, y: v, yref: 'y', yanchor: left ? 'top' : 'bottom', yshift: left ? -6 : 0,
      text: `${name} ${fmtPrice(v)}`, showarrow: false, font: { color: t.text3, size: 12, family: t.fontSans },
      ...(left ? { bgcolor: withAlpha(t.surface, 0.9), borderpad: 2 } : {}),
    })
  }
  level(startPrice(input), 'Start', fc.start, 'dot')
  level(input.target, 'Target', fc.target, 'dash')
  level(input.stop, 'Stop', fc.stop, 'dash')

  const base = plotBaseLayout(t)
  const layout = {
    paper_bgcolor: base.paper_bgcolor,
    plot_bgcolor: base.plot_bgcolor,
    font: base.font,
    colorway: base.colorway,
    modebar: base.modebar,
    showlegend: false,
    hovermode: false,
    dragmode: false,
    autosize: true,
    margin: { ...FAN_MARGIN },
    xaxis: { ...base.xaxis, automargin: false, type: 'date', range: [xMin, xMax], fixedrange: true },
    yaxis: { ...base.yaxis, automargin: false, range: [yMin, yMax], fixedrange: true, tickprefix: '$', tickformat: priceTickFormat(yMax - yMin) },
    annotations,
  }
  return { data, layout, config: { responsive: false }, geometry }
}

/** Step, then price levels of the five rows of the tooltip (top to bottom as on the chart). */
export const TOOLTIP_KEYS: { key: string; percentile: number }[] = [
  { key: 'p95', percentile: 95 },
  { key: 'p75', percentile: 75 },
  { key: 'p50', percentile: 50 },
  { key: 'p25', percentile: 25 },
  { key: 'p05', percentile: 5 },
]
