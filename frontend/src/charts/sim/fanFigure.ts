/**
 * The simulator's main figure (design-system 5.1 to 5.3): percentile bands in one hue, the median, optional individual
 * paths, the start price and the target and stop levels. Pure functions: the component only draws what they return.
 *
 * Geometry is deterministic on purpose (fixed margins, no automargin, explicit axis ranges, no Plotly hover), so the
 * chart can turn a pointer position into a step and a price itself and drive the HTML tooltip and crosshair from it.
 */
import { fmtPrice } from '../../lib/format'
import type { CompareOverlay } from '../../state/scenarios'
import { plotBaseLayout, withAlpha, bandFill, categorical, type ThemeTokens, fullTokens, fanColors } from '../plotTheme'
import type { PlotSpec } from '../usePlotly'
import { dateTicks } from './axis'
import { bandLabelAnnotations } from './bandLabels'

export type FanMode = 'fan' | 'paths'

/** Plot margins in px (design-system 5.1). */
export const FAN_MARGIN = { l: 56, r: 16, t: 16, b: 40 } as const

/** Margins for the options: the right margin holds the band labels, the top holds the legend when a scenario is compared. */
export function fanMargin(o: { bandLabels?: boolean; compact?: boolean; compare?: boolean }): { l: number; r: number; t: number; b: number } {
  const labels = o.bandLabels !== false
  return { l: FAN_MARGIN.l, r: labels ? (o.compact ? 76 : 104) : FAN_MARGIN.r, t: o.compare ? 34 : FAN_MARGIN.t, b: FAN_MARGIN.b }
}

/** In Paths mode the bands fade to this share of their opacity (5.3). */
export const PATHS_BAND_SCALE = 0.4
/** More than this many paths are drawn with WebGL. */
export const GL_PATH_THRESHOLD = 50

/** The Paths view draws at most this many paths: more only turns into haze (design review D2) and costs a long draw. Reads and selections use every path. */
export const PATHS_DRAWN_MAX = 200

/** Points per path in the Paths view cloud: thin 1 px lines at low ink lose nothing visible below one point per two pixels, and halving them halves the WebGL upload. */
export const PATHS_CLOUD_POINTS = 126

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
  /** A saved scenario drawn as a dashed median plus p05 and p95 outline. */
  compare?: CompareOverlay | null
  /** Display path indices to highlight (accent, 1.5 px); the other paths dim. */
  selected?: number[] | null
  /** History bars to draw; default min(len, max(252, 2 x horizon)). */
  historyBars?: number
}

export interface FanOptions {
  mode: FanMode
  ms?: Float64Array
  /** Zoom, in ms. The y axis autoscales to what is visible. */
  xRange?: [number, number] | null
  /** Mobile: at most 5 horizontal short date ticks; band labels are median, 5th and 95th only. */
  compact?: boolean
  /** Default true: price labels at the right margin. */
  bandLabels?: boolean
  /** Chart width in px, used only to choose date ticks (default 900, or 375 when compact). */
  widthPx?: number
  /** Chart height in px, used only to place band labels (default 360). */
  heightPx?: number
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
  bandTraces: { key: 'p01' | 'p05' | 'p25' | 'p50' | 'p75' | 'p95' | 'p99'; trace: number }[]
  medianTrace: number
  /** -1 when absent. */
  selectedTrace: number
  compareTraces: number[]
  margin: { l: number; r: number; t: number; b: number }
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

/** Default number of history bars shown: three quarters of the horizon, at least half a year (126 bars), never more than the history. */
export function defaultHistoryBars(len: number, horizon: number): number {
  return Math.min(len, Math.max(126, Math.round(0.75 * Math.max(0, horizon))))
}

function historyTail(input: FanInput, steps: number): { x: Float64Array; y: number[] } | null {
  const d = input.historyDates
  const c = input.historyClose
  if (!d || !c || d.length === 0 || d.length !== c.length) return null
  const want = finite(input.historyBars) ? Math.max(1, Math.floor(input.historyBars)) : defaultHistoryBars(d.length, steps)
  const k = Math.min(d.length, want)
  const dates = d.slice(d.length - k)
  return { x: datesToMs(dates), y: c.slice(c.length - k) }
}

const QUANTILE_KEYS = ['p01', 'p05', 'p25', 'p50', 'p75', 'p95', 'p99'] as const

/** Number of band pairs (p99/p01, p95/p05, p75/p25) that have data. */
function bandPairs(q: Record<string, number[]>, n: number): number {
  const has = (k: string) => Array.isArray(q[k]) && q[k].length === n && n > 0
  return [['p99', 'p01'], ['p95', 'p05'], ['p75', 'p25']].filter(([hi, lo]) => has(hi) && has(lo)).length
}

function startPrice(input: FanInput): number | undefined {
  return finite(input.S0) ? input.S0 : (input.paths[0]?.[0] ?? input.quantiles.p50?.[0])
}

/** First index with ms[i] >= t. */
function lowerBound(ms: ArrayLike<number>, t: number): number {
  let lo = 0
  let hi = ms.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (ms[mid] < t) lo = mid + 1
    else hi = mid
  }
  return lo
}

function validRange(r: [number, number] | null | undefined): r is [number, number] {
  return !!r && Number.isFinite(r[0]) && Number.isFinite(r[1]) && r[1] > r[0]
}

/** Trace layout of the figure, shared by geometry and the builder so the indices always agree. */
function traceLayout(input: FanInput, n: number, showPaths: boolean) {
  const q = input.quantiles
  const pairs = bandPairs(q, n)
  const has = (k: string) => Array.isArray(q[k]) && q[k].length === n && n > 0
  const bandTraces: FanGeometry['bandTraces'] = []
  let idx = 0
  for (const [hi, lo] of [['p99', 'p01'], ['p95', 'p05'], ['p75', 'p25']] as const) {
    if (has(hi) && has(lo)) {
      bandTraces.push({ key: hi, trace: idx }, { key: lo, trace: idx + 1 })
      idx += 2
    }
  }
  const pathTrace = showPaths ? idx : -1
  if (showPaths) idx++
  const sel = (input.selected ?? []).some((i) => Array.isArray(input.paths[i]))
  const selectedTrace = sel && input.paths.length > 0 ? idx : -1
  if (selectedTrace >= 0) idx++
  let medianTrace = -1
  if (has('p50')) {
    medianTrace = idx
    bandTraces.push({ key: 'p50', trace: idx })
    idx++
  }
  return { pairs, pathTrace, selectedTrace, medianTrace, bandTraces, next: idx }
}

/** Axis ranges (x: history start to forecast end, or the zoom range; y: everything visible, padded 5%) and the trace indices. */
export function fanGeometry(input: FanInput, o: Pick<FanOptions, 'mode' | 'ms' | 'xRange' | 'compact' | 'bandLabels'>): FanGeometry {
  const q = input.quantiles
  const ms = o.ms ?? datesToMs(input.futureDates)
  const n = ms.length
  const showPaths = o.mode === 'paths' && input.paths.length > 0
  const hist = historyTail(input, n - 1)
  let xMin = hist ? hist.x[0] : n > 0 ? ms[0] : 0
  let xMax = n > 0 ? ms[n - 1] : hist ? hist.x[hist.x.length - 1] : 1
  if (!Number.isFinite(xMin)) xMin = 0
  if (!Number.isFinite(xMax)) xMax = xMin + 1
  if (xMax <= xMin) xMax = xMin + 86_400_000
  const zoom = validRange(o.xRange) ? o.xRange : null
  if (zoom) {
    xMin = zoom[0]
    xMax = zoom[1]
  }
  const i0 = zoom ? lowerBound(ms, xMin) : 0
  const i1 = zoom ? Math.min(n, lowerBound(ms, xMax + 1)) : n // exclusive
  let lo = Infinity
  let hi = -Infinity
  const take = (v: number) => {
    if (v < lo) lo = v
    if (v > hi) hi = v
  }
  const takeRange = (arr: ArrayLike<number>, a: number, b: number) => {
    // Plain comparisons: NaN fails both, so gaps are skipped without a call per point.
    let pl = Infinity
    let ph = -Infinity
    for (let i = a; i < b; i++) {
      const v = arr[i]
      if (v < pl) pl = v
      if (v > ph) ph = v
    }
    if (Number.isFinite(pl)) take(pl)
    if (Number.isFinite(ph)) take(ph)
  }
  const collect = (visibleOnly: boolean) => {
    const a = visibleOnly ? i0 : 0
    const b = visibleOnly ? i1 : n
    for (const k of QUANTILE_KEYS) if (Array.isArray(q[k]) && q[k].length === n) takeRange(q[k], a, b)
    if (showPaths) for (let j = 0; j < input.paths.length; j++) takeRange(input.paths[j], a, Math.min(b, input.paths[j].length))
    else if (input.selected) for (const j of input.selected) if (input.paths[j]) takeRange(input.paths[j], a, Math.min(b, input.paths[j].length))
    if (hist) {
      const h0 = visibleOnly ? lowerBound(hist.x, xMin) : 0
      const h1 = visibleOnly ? lowerBound(hist.x, xMax + 1) : hist.x.length
      takeRange(hist.y, h0, h1)
    }
    const cmp = input.compare
    if (cmp) {
      const cms = datesToMs(cmp.futureDates)
      const c0 = visibleOnly ? lowerBound(cms, xMin) : 0
      const c1 = visibleOnly ? lowerBound(cms, xMax + 1) : cms.length
      for (const arr of [cmp.p05, cmp.p50, cmp.p95]) takeRange(arr, c0, Math.min(c1, arr.length))
    }
  }
  collect(zoom !== null)
  if (zoom && !Number.isFinite(lo)) collect(false) // the range shows nothing: autoscale to the whole figure
  for (const v of [startPrice(input), input.target, input.stop]) if (finite(v)) take(v)
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    lo = 0
    hi = 1
  }
  const span = hi - lo
  const pad = span > 0 ? span * 0.05 : Math.max(Math.abs(hi) * 0.02, 0.5)
  const tl = traceLayout(input, n, showPaths)
  return {
    ms, xMin, xMax, yMin: lo - pad, yMax: hi + pad,
    pathTrace: tl.pathTrace,
    bandTraces: tl.bandTraces,
    medianTrace: tl.medianTrace,
    selectedTrace: tl.selectedTrace,
    compareTraces: [], // filled by buildFanFigure, which adds those traces
    margin: fanMargin({ bandLabels: o.bandLabels, compact: o.compact, compare: !!input.compare }),
  }
}

/** The figure of the main chart. Pass `geometry` (from fanGeometry) to share it with the pointer maths. */
export function buildFanFigure(input: FanInput, o: { webgl: boolean; tokens: ThemeTokens; mode: FanMode; ms?: Float64Array; geometry?: FanGeometry } & Omit<FanOptions, 'mode' | 'ms'>): FanFigure {
  const t = fullTokens(o.tokens)
  const fc = fanColors(t)
  const q = input.quantiles
  const geometry0 = o.geometry ?? fanGeometry(input, { mode: o.mode, ms: o.ms, xRange: o.xRange, compact: o.compact, bandLabels: o.bandLabels })
  const ms = geometry0.ms
  const n = ms.length
  const showPaths = o.mode === 'paths' && input.paths.length > 0
  const bandScale = o.mode === 'paths' ? PATHS_BAND_SCALE : 1
  const has = (k: string) => Array.isArray(q[k]) && q[k].length === n && n > 0
  const selectedIdx = (input.selected ?? []).filter((i) => Array.isArray(input.paths[i]))
  const dimmed = selectedIdx.length > 0
  const scaledTokens = { ...t, bandAlpha: { tail: t.bandAlpha.tail * bandScale, outer: t.bandAlpha.outer * bandScale, inner: t.bandAlpha.inner * bandScale } }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data: any[] = []
  const edge = (name: string, y: number[]) => ({ type: 'scatter', mode: 'lines', name, x: ms, y, line: { width: 0, shape: 'linear' }, hoverinfo: 'none', showlegend: false })
  const band = (hi: string, lo: string, level: 'tail' | 'outer' | 'inner') => {
    if (!has(hi) || !has(lo)) return
    data.push(edge(hi, q[hi]))
    data.push({ ...edge(lo, q[lo]), fill: 'tonexty', ...bandFill(scaledTokens, level) })
  }
  band('p99', 'p01', 'tail')
  band('p95', 'p05', 'outer')
  band('p75', 'p25', 'inner')

  const glType = (count: number) => (o.webgl && count > GL_PATH_THRESHOLD ? 'scattergl' : 'scatter')
  if (showPaths) {
    const drawn = input.paths.length > PATHS_DRAWN_MAX ? input.paths.slice(0, PATHS_DRAWN_MAX) : input.paths
    const { x, y } = pathsXY(ms, drawn, PATHS_CLOUD_POINTS)
    data.push({
      type: glType(drawn.length),
      mode: 'lines',
      name: 'paths',
      x,
      y,
      connectgaps: false,
      // Paths are drawn in the accent family at low ink so the median (drawn after them, thicker) stays clearly on top.
      line: { color: dimmed ? withAlpha(t.textDim, t.pathAlpha * 0.35) : withAlpha(t.accent, Math.min(t.pathAlpha, 0.14)), width: 1 },
      hoverinfo: 'none',
      showlegend: false,
    })
  }
  if (selectedIdx.length > 0) {
    const { x, y } = pathsXY(ms, selectedIdx.map((i) => input.paths[i]))
    data.push({ type: o.webgl ? 'scattergl' : 'scatter', mode: 'lines', name: 'selected', x, y, connectgaps: false, line: { color: fc.pathHover, width: 1.5 }, hoverinfo: 'none', showlegend: false })
  }

  if (has('p50')) data.push({ ...edge('p50', q.p50), line: { color: fc.median, width: o.mode === 'paths' ? 3 : 2, shape: 'linear' } })

  const hist = historyTail(input, n - 1)
  if (hist) data.push({ type: 'scatter', mode: 'lines', name: 'history', x: hist.x, y: hist.y, line: { color: fc.history, width: 1.5, shape: 'linear' }, hoverinfo: 'none', showlegend: false })

  // Compare overlay: dashed median plus a thin dotted p05 and p95 outline, one colour, one legend entry.
  const compareTraces: number[] = []
  const cmp = input.compare
  if (cmp && cmp.futureDates.length > 0) {
    const cms = datesToMs(cmp.futureDates)
    const color = categorical(t, 1)
    const legend = `${cmp.label}${cmp.isSample ? ' (SAMPLE)' : ''}${cmp.scaled ? " (scaled to today's start price)" : ''}`
    const cline = (name: string, y: number[], dash: string, width: number, showlegend: boolean) => {
      compareTraces.push(data.length)
      data.push({ type: 'scatter', mode: 'lines', name, legendgroup: 'compare', x: cms, y, line: { color, width, dash, shape: 'linear' }, hoverinfo: 'none', showlegend })
    }
    cline(legend, cmp.p50, 'dash', 1.5, true)
    cline(`${cmp.label} 5th`, cmp.p05, 'dot', 1, false)
    cline(`${cmp.label} 95th`, cmp.p95, 'dot', 1, false)
  }

  // Reference levels: start (dotted), target (dashed gain), stop (dashed warning).
  const { xMin, xMax, yMin, yMax } = geometry0
  const geometry: FanGeometry = { ...geometry0, compareTraces }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const annotations: any[] = []
  const level = (v: number | null | undefined, name: string, color: string, dash: string) => {
    if (!finite(v) || n === 0) return
    data.push({ type: 'scatter', mode: 'lines', name, x: [xMin, xMax], y: [v, v], line: { color, width: 1, dash }, hoverinfo: 'none', showlegend: false })
    // Start sits at the left end of its line, on the plot background; Target and Stop stay at the right end.
    const left = name === 'Start'
    annotations.push({
      xref: 'paper', x: left ? 0 : 1, xanchor: left ? 'left' : 'right', xshift: left ? 4 : 0, y: v, yref: 'y', yanchor: left ? 'top' : 'bottom', yshift: left ? -6 : 0,
      text: `${name} ${fmtPrice(v)}`, showarrow: false, font: { color: t.text3, size: o.compact ? 11 : 12, family: t.fontSans },
      ...(left ? { bgcolor: withAlpha(t.surface, 0.9), borderpad: 2 } : {}),
    })
  }
  level(startPrice(input), 'Start', fc.start, 'dot')
  level(input.target, 'Target', fc.target, 'dash')
  level(input.stop, 'Stop', fc.stop, 'dash')

  const margin = geometry.margin
  if (o.bandLabels !== false && n > 0) {
    // Quantile values at the last visible step.
    const last = Math.max(0, Math.min(n - 1, lowerBound(ms, xMax + 1) - 1))
    const values: Record<string, number> = {}
    for (const k of ['p95', 'p75', 'p50', 'p25', 'p05']) if (has(k)) values[k] = q[k][last]
    const plotHeightPx = (o.heightPx ?? 360) - margin.t - margin.b
    annotations.push(...bandLabelAnnotations({ values, yMin, yMax, plotHeightPx, compact: !!o.compact, tokens: t }))
  }

  const tickFont = { color: t.text3, size: o.compact ? 11 : 12, family: t.fontSans }
  const ticks = dateTicks([xMin, xMax], o.widthPx ?? (o.compact ? 375 : 900), !!o.compact)
  const base = plotBaseLayout(t)
  const layout = {
    paper_bgcolor: base.paper_bgcolor,
    plot_bgcolor: base.plot_bgcolor,
    font: base.font,
    colorway: base.colorway,
    modebar: base.modebar,
    showlegend: compareTraces.length > 0,
    legend: { ...base.legend, x: 0, y: 1.02, font: { ...base.legend.font, size: o.compact ? 11 : 12 } },
    hovermode: false,
    dragmode: false,
    autosize: true,
    margin: { ...margin },
    xaxis: {
      ...base.xaxis, automargin: false, type: 'date', range: [xMin, xMax], fixedrange: true, showgrid: false,
      tickmode: 'array', tickvals: ticks.tickvals, ticktext: ticks.ticktext, tickangle: 0, tickfont: tickFont,
    },
    yaxis: { ...base.yaxis, automargin: false, range: [yMin, yMax], fixedrange: true, tickprefix: '$', tickformat: priceTickFormat(yMax - yMin), tickfont: tickFont, showgrid: true, gridcolor: t.grid },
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
