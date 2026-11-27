import type { BacktestResult } from '../../api/client'
import { lerpColor, plotBaseLayout, readableOn, sequentialScale, surfaceLighting, withAlpha, type ThemeTokens } from '../plotTheme'
import { bandTraces } from '../common'
import { minus } from '../../lib/words'
import type { PlotSpec } from '../usePlotly'

type SharpeKind = BacktestResult['sharpe_distribution_kind']
type Series = { dates: string[]; values: number[] }

/** Title for the Sharpe distribution chart, by what the API says the values are. */
export const DISTRIBUTION_TITLES: Record<Exclude<SharpeKind, ''>, string> = {
  cpcv_paths: 'Cross validation path Sharpes',
  mc_paths: 'Synthetic path Sharpes',
  bootstrap: 'Bootstrap Sharpes',
  permutation_null: 'Null distribution (shuffled)',
}

export function distributionTitle(kind: SharpeKind | undefined | null): string {
  return kind ? DISTRIBUTION_TITLES[kind] : 'Sharpe distribution'
}

export type PboZoneKey = 'low' | 'moderate' | 'overfit'
export interface PboZone {
  key: PboZoneKey
  label: string
}
/** <0.2 low, 0.2 to 0.5 moderate, >0.5 likely overfit. null/NaN gives null. */
export function pboZone(pbo: number | null | undefined): PboZone | null {
  if (pbo == null || !Number.isFinite(pbo)) return null
  if (pbo < 0.2) return { key: 'low', label: 'Low' }
  if (pbo <= 0.5) return { key: 'moderate', label: 'Moderate' }
  return { key: 'overfit', label: 'Likely overfit' }
}
export const PBO_ZONES: { key: PboZoneKey; label: string; range: string; from: number; to: number }[] = [
  { key: 'low', label: 'Low', range: 'under 0.2', from: 0, to: 0.2 },
  { key: 'moderate', label: 'Moderate', range: '0.2 to 0.5', from: 0.2, to: 0.5 },
  { key: 'overfit', label: 'Likely overfit', range: 'over 0.5', from: 0.5, to: 1 },
]

/** Which period the headline metrics and equity curve describe. */
export function headlineLabel(mode: string, nPaths?: number | null): string {
  switch (mode) {
    case 'walk_forward':
    case 'purged_kfold':
      return 'Out of sample folds joined end to end'
    case 'cpcv':
      return `Path 0 of Combinatorial Purged Cross Validation (one of ${nPaths && nPaths > 0 ? nPaths : 'several'} paths)`
    case 'split':
      return 'Test segment only (after the train and test cut)'
    default:
      return 'Full sample'
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const signedPct = (v: number, digits = 1) => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(digits)}%`

export function equityFigure(
  r: { equity: Series; drawdown: Series; benchmark_equity?: Series | null },
  showBenchmark: boolean,
  title: string,
  t: ThemeTokens,
  webgl = false,
): PlotSpec {
  const base = plotBaseLayout(t)
  const line = webgl && r.equity.dates.length > 1000 ? 'scattergl' : 'scatter'
  const data: PlotSpec['data'] = [
    { type: line, mode: 'lines', name: 'Strategy', x: r.equity.dates, y: r.equity.values, xaxis: 'x', yaxis: 'y', line: { color: t.accent, width: 2 }, hovertemplate: 'Equity %{y:.3f}<extra>Strategy</extra>' },
  ]
  if (showBenchmark && r.benchmark_equity) {
    data.push({ type: line, mode: 'lines', name: 'Benchmark', x: r.benchmark_equity.dates, y: r.benchmark_equity.values, xaxis: 'x', yaxis: 'y', line: { color: t.c[0], width: 1.5, dash: 'dash' }, hovertemplate: 'Equity %{y:.3f}<extra>Benchmark</extra>' })
  }
  data.push({
    type: 'scatter', mode: 'lines', name: 'Drawdown', x: r.drawdown.dates, y: r.drawdown.values.map((v) => -v * 100),
    xaxis: 'x', yaxis: 'y2', fill: 'tozeroy', line: { color: t.c[5], width: 1 }, fillcolor: withAlpha(t.c[5], 0.35),
    hovertemplate: 'Drawdown %{y:.1f}%<extra></extra>',
  })
  return {
    data,
    layout: {
      ...base,
      autosize: true,
      hovermode: 'x unified',
      title: { text: title, font: { color: t.textDim, size: 12 }, x: 0.02, xanchor: 'left' },
      legend: { ...base.legend, orientation: 'h', y: 1.08 },
      xaxis: { ...base.xaxis, type: 'date', anchor: 'y2', hoverformat: '%d %B %Y' },
      yaxis: { ...base.yaxis, domain: [0.32, 1], title: { text: 'Equity (start = 1)', font: { color: t.textDim } } },
      yaxis2: { ...base.yaxis, domain: [0, 0.26], ticksuffix: '%', title: { text: 'Drawdown', font: { color: t.textDim } }, rangemode: 'tozero' },
      uirevision: 'bt-equity',
    },
  }
}

export function candleFigure(
  candles: NonNullable<BacktestResult['candles']>,
  trades: BacktestResult['trades'],
  t: ThemeTokens,
): PlotSpec {
  const base = plotBaseLayout(t)
  const up = t.c[2]
  const down = t.c[5]
  const buys = trades.filter((x) => x.side === 'buy')
  const sells = trades.filter((x) => x.side === 'sell')
  const mk = (side: 'buy' | 'sell', rows: typeof trades) => ({
    type: 'scatter', mode: 'markers', name: side === 'buy' ? 'Buy ▲' : 'Sell ▼',
    x: rows.map((x) => x.date), y: rows.map((x) => x.price),
    marker: {
      symbol: side === 'buy' ? 'triangle-up' : 'triangle-down', size: 11,
      color: side === 'buy' ? t.c[1] : t.c[0], line: { color: t.text, width: 1 },
    },
    text: rows.map((x) => `${side} ${x.qty}`),
    hovertemplate: '%{text} @ %{y:.2f}<extra></extra>',
  })
  return {
    data: [
      {
        type: 'candlestick', name: 'Price', x: candles.dates, open: candles.open, high: candles.high, low: candles.low, close: candles.close,
        increasing: { line: { color: up }, fillcolor: withAlpha(up, 0.15) },
        decreasing: { line: { color: down }, fillcolor: down },
      },
      mk('buy', buys),
      mk('sell', sells),
    ],
    layout: {
      ...base,
      autosize: true,
      title: { text: 'Price and trades (hollow candle = up, filled = down)', font: { color: t.textDim, size: 12 }, x: 0.02, xanchor: 'left' },
      xaxis: { ...base.xaxis, type: 'date', hoverformat: '%d %B %Y', rangeslider: { visible: false } },
      yaxis: { ...base.yaxis, title: { text: 'Adjusted price', font: { color: t.textDim } } },
      legend: { ...base.legend, orientation: 'h', x: 1, xanchor: 'right', y: -0.12, yanchor: 'top' },
      margin: { ...base.margin, b: 70 },
      uirevision: 'bt-candles',
    },
  }
}

/** year x month grid in return fractions (null = no data). */
export function monthlyGrid(monthly: Record<string, Record<string, number>>): { years: string[]; z: (number | null)[][] } {
  const years = Object.keys(monthly).sort()
  const z = years.map((y) =>
    MONTHS.map((_, i) => {
      const v = monthly[y]?.[String(i + 1).padStart(2, '0')]
      return v == null || !Number.isFinite(v) ? null : v
    }),
  )
  return { years, z }
}

/** Diverging fill, centred at 0: negative orange, zero neutral, positive blue. Same stops as the heatmap colorscale. */
export function divergingColors(t: ThemeTokens) {
  return { neg: t.c[5], mid: lerpColor(t.bg, t.text, 0.12), pos: t.c[4] }
}
function divergingFill(v: number, m: number, t: ThemeTokens): string {
  const { neg, mid, pos } = divergingColors(t)
  const f = m > 0 ? Math.max(-1, Math.min(1, v / m)) : 0
  return f < 0 ? lerpColor(mid, neg, -f) : lerpColor(mid, pos, f)
}

export function monthlyFigure(monthly: Record<string, Record<string, number>>, t: ThemeTokens): PlotSpec | null {
  const { years, z } = monthlyGrid(monthly)
  if (years.length === 0) return null
  const base = plotBaseLayout(t)
  const m = Math.max(1e-9, ...z.flat().map((v) => (v == null ? 0 : Math.abs(v))))
  const { neg, mid, pos } = divergingColors(t)
  const annotations = z.flatMap((row, i) =>
    row.flatMap((v, j) =>
      v == null ? [] : [{ xref: 'x', yref: 'y', x: j, y: i, text: signedPct(v), showarrow: false, font: { color: readableOn(divergingFill(v, m, t), t), size: 11 } }],
    ),
  )
  return {
    data: [
      {
        type: 'heatmap', x: MONTHS, y: years, z: z.map((r) => r.map((v) => (v == null ? null : v * 100))),
        zmid: 0, zmin: -m * 100, zmax: m * 100, xgap: 2, ygap: 2,
        colorscale: [[0, neg], [0.5, mid], [1, pos]],
        colorbar: { ticksuffix: '%', tickfont: { color: t.textDim }, thickness: 12 },
        hovertemplate: '%{y} %{x}: %{z:+.2f}%<extra></extra>',
      },
    ],
    layout: {
      ...base, autosize: true, annotations,
      margin: { ...base.margin, t: 36 },
      xaxis: { ...base.xaxis, type: 'category', side: 'top' },
      yaxis: { ...base.yaxis, type: 'category', autorange: 'reversed' },
      uirevision: 'bt-monthly',
    },
  }
}

export function rollingSharpeFigure(s: Series, t: ThemeTokens, webgl = false): PlotSpec | null {
  if (s.dates.length === 0) return null
  const base = plotBaseLayout(t)
  return {
    data: [{ type: webgl && s.dates.length > 1000 ? 'scattergl' : 'scatter', mode: 'lines', name: 'Rolling Sharpe', x: s.dates, y: s.values, line: { color: t.accent, width: 1.5 }, hovertemplate: 'Sharpe %{y:.2f}<extra></extra>' }],
    layout: {
      ...base, autosize: true, showlegend: false,
      title: { text: 'Rolling Sharpe (annualised)', font: { color: t.textDim, size: 12 }, x: 0.02, xanchor: 'left' },
      xaxis: { ...base.xaxis, type: 'date', hoverformat: '%d %B %Y' }, yaxis: { ...base.yaxis, zeroline: true },
      shapes: [{ type: 'line', xref: 'paper', x0: 0, x1: 1, yref: 'y', y0: 0, y1: 0, line: { color: withAlpha(t.text, 0.4), dash: 'dot', width: 1 } }],
      uirevision: 'bt-rolling',
    },
  }
}

export function pboGaugeFigure(pbo: number, t: ThemeTokens): PlotSpec {
  const zc: Record<PboZoneKey, string> = { low: t.c[2], moderate: t.c[3], overfit: t.c[5] }
  return {
    data: [{
      type: 'indicator', mode: 'gauge+number', value: pbo, number: { font: { color: t.text }, valueformat: '.2f' },
      gauge: {
        axis: { range: [0, 1], tickvals: [0, 0.2, 0.5, 1], tickfont: { color: t.textDim } },
        bar: { color: t.text, thickness: 0.25 },
        steps: PBO_ZONES.map((z) => ({ range: [z.from, z.to], color: withAlpha(zc[z.key], 0.55) })),
        bgcolor: 'rgba(0,0,0,0)',
      },
    }],
    layout: { paper_bgcolor: 'rgba(0,0,0,0)', font: { color: t.text }, margin: { l: 24, r: 24, t: 24, b: 8 }, autosize: true },
  }
}

export function histogram(values: number[], nBins = 20): { centers: number[]; counts: number[]; width: number } {
  const v = values.filter(Number.isFinite)
  if (v.length === 0) return { centers: [], counts: [], width: 0 }
  const lo = Math.min(...v)
  const hi = Math.max(...v)
  if (hi === lo) return { centers: [lo], counts: [v.length], width: 1 }
  const width = (hi - lo) / nBins
  const counts = new Array<number>(nBins).fill(0)
  for (const x of v) counts[Math.min(nBins - 1, Math.floor((x - lo) / width))]++
  return { centers: counts.map((_, i) => lo + (i + 0.5) * width), counts, width }
}

export function pboHistogramFigure(logits: number[], t: ThemeTokens): PlotSpec | null {
  const h = histogram(logits)
  if (h.centers.length === 0) return null
  const base = plotBaseLayout(t)
  const over = h.centers.map((c) => c <= 0)
  return {
    data: [{
      type: 'bar', x: h.centers, y: h.counts, width: h.centers.length === 1 ? 0.5 : h.width * 0.95,
      marker: {
        color: over.map((o) => (o ? t.c[5] : t.c[4])),
        pattern: { shape: over.map((o) => (o ? '/' : '')), fgcolor: t.text, size: 6, solidity: 0.3 },
      },
      hovertemplate: 'Logit %{x:.2f}: %{y} splits<extra></extra>',
    }],
    layout: {
      ...base, autosize: true, showlegend: false,
      title: { text: 'Probability of Backtest Overfitting logits (hatched: at or below zero is the overfit side)', font: { color: t.textDim, size: 12 }, x: 0.02, xanchor: 'left' },
      xaxis: { ...base.xaxis, title: { text: 'Logit of the out of sample rank', font: { color: t.textDim } } },
      yaxis: { ...base.yaxis, title: { text: 'Splits', font: { color: t.textDim } } },
      shapes: [{ type: 'line', xref: 'x', x0: 0, x1: 0, yref: 'paper', y0: 0, y1: 1, line: { color: t.text, width: 1.5, dash: 'dash' } }],
      annotations: [{ xref: 'x', yref: 'paper', x: 0, y: 1, text: '← overfit side | healthy side →', showarrow: false, font: { color: t.textDim, size: 11 }, yanchor: 'bottom' }],
      uirevision: 'bt-pbo',
    },
  }
}

export function sharpeDistributionFigure(
  values: number[], kind: SharpeKind, t: ThemeTokens, observed?: number | null, pValue?: number | null,
): PlotSpec | null {
  if (values.length === 0) return null
  const base = plotBaseLayout(t)
  const isNull = kind === 'permutation_null'
  const title = distributionTitle(kind) + (isNull && pValue != null && Number.isFinite(pValue) ? ` (p = ${pValue.toFixed(3)})` : '')
  const shapes: unknown[] = []
  const annotations: unknown[] = []
  if (isNull && observed != null && Number.isFinite(observed)) {
    shapes.push({ type: 'line', xref: 'x', x0: observed, x1: observed, yref: 'paper', y0: 0, y1: 1, line: { color: t.c[0], width: 3 } })
    annotations.push({ xref: 'x', yref: 'paper', x: observed, y: 1, text: `Observed ${minus(observed.toFixed(2))}`, showarrow: false, yanchor: 'bottom', font: { color: t.c[0], size: 12 } })
  }
  return {
    data: [
      values.length < 20
        ? {
            type: 'box', orientation: 'h', x: values, name: 'Sharpe', boxpoints: 'all', jitter: 0.5, pointpos: 0,
            marker: { color: t.accent, size: 9, line: { color: t.text, width: 1 } }, line: { color: t.accent }, fillcolor: withAlpha(t.accent, 0.25),
            boxmean: true, hovertemplate: 'Sharpe %{x:.2f}<extra></extra>',
          }
        : {
            type: 'violin', orientation: 'h', x: values, name: 'Sharpe', box: { visible: true }, meanline: { visible: true },
            points: values.length <= 300 ? 'all' : false, jitter: 0.4, line: { color: t.accent }, fillcolor: withAlpha(t.accent, 0.25),
            hovertemplate: 'Sharpe %{x:.2f}<extra></extra>',
          },
    ],
    layout: {
      ...base, autosize: true, showlegend: false, shapes, annotations,
      title: { text: title, font: { color: t.textDim, size: 12 }, x: 0.02, xanchor: 'left' },
      xaxis: { ...base.xaxis, title: { text: 'Annualised Sharpe', font: { color: t.textDim } } },
      yaxis: { ...base.yaxis, showticklabels: false },
      uirevision: 'bt-dist',
    },
  }
}

export function bandsFigure(bands: Record<string, number[]>, x: number[], t: ThemeTokens): PlotSpec | null {
  if (x.length === 0 || Object.keys(bands).length === 0) return null
  const base = plotBaseLayout(t)
  return {
    data: bandTraces(x as unknown as string[], bands, t, 1, '.3f'),
    layout: {
      ...base, autosize: true, hovermode: 'x unified', showlegend: false,
      title: { text: 'Equity bands from the 5th to the 95th percentile (start = 1)', font: { color: t.textDim, size: 12 }, x: 0.02, xanchor: 'left' },
      xaxis: { ...base.xaxis, type: 'linear', title: { text: 'bars from start', font: { color: t.textDim } } },
      yaxis: { ...base.yaxis, title: { text: 'Equity', font: { color: t.textDim } } },
      uirevision: 'bt-bands',
    },
  }
}

// ---------------------------------------------------------------- 3D equity-band terrain
export interface BandsTerrain {
  /** Bars from start (downsampled; first and last are always kept). */
  x: number[]
  /** Quantile levels in percent (5, 25, 50, ...), ascending. */
  levels: number[]
  /** API keys in the same order as `levels` (p05, p25, ...). */
  keys: string[]
  /** z[levelIndex][barIndex] = equity at that quantile and bar; null where the API value is not finite. */
  z: (number | null)[][]
}

/** Evenly spaced column indices (always includes 0 and n-1) when there are more than `max` columns. */
export function sampleColumns(n: number, max: number): number[] {
  if (n <= 0) return []
  if (n <= max || max < 2) return Array.from({ length: n }, (_, i) => i)
  const out = new Set<number>()
  for (let i = 0; i < max; i++) out.add(Math.round((i * (n - 1)) / (max - 1)))
  return [...out].sort((a, b) => a - b)
}

/**
 * Reshapes the API's equity quantile bands into a (quantile level x bar) grid for a 3D surface.
 * Pure reshaping: every z comes from `bands`; nothing is interpolated or invented.
 * Returns null with fewer than two quantiles or two bars.
 */
export function bandsTerrain(bands: Record<string, number[]>, x: number[], maxCols = 120): BandsTerrain | null {
  const entries = Object.keys(bands)
    .map((k) => ({ k, level: parseFloat(k.slice(1)) }))
    .filter((e) => Number.isFinite(e.level) && Array.isArray(bands[e.k]) && bands[e.k].length === x.length)
    .sort((a, b) => a.level - b.level)
  if (entries.length < 2 || x.length < 2) return null
  const cols = sampleColumns(x.length, maxCols)
  const fin = (v: number) => (Number.isFinite(v) ? v : null)
  return {
    x: cols.map((i) => x[i]),
    levels: entries.map((e) => e.level),
    keys: entries.map((e) => e.k),
    z: entries.map((e) => cols.map((i) => fin(bands[e.k][i]))),
  }
}

/** Sr-only numbers for the terrain: final-bar equity at the lowest, median-ish and highest quantile. */
export function bandsTerrainSummary(b: BandsTerrain): string {
  const last = b.x.length - 1
  const at = (i: number) => {
    const v = b.z[i][last]
    return v == null ? 'undefined' : v.toFixed(2)
  }
  const mid = b.levels.indexOf(50)
  const nth = (k: string) => `the ${Number(k.slice(1))}th percentile`
  return (
    `Equity band terrain over ${b.x[last]} bars. At the last bar, equity at ${nth(b.keys[0])} is ${at(0)}` +
    (mid >= 0 ? `, at ${nth(b.keys[mid])} ${at(mid)}` : '') +
    ` and at ${nth(b.keys[b.keys.length - 1])} ${at(b.keys.length - 1)}.`
  )
}

/** 3D surface of equity over bars x quantile level, with the median ridge. Real API quantiles only. */
export function bandsTerrainFigure(b: BandsTerrain, t: ThemeTokens): PlotSpec {
  const base = plotBaseLayout(t)
  const scene = base.scene
  const mid = b.levels.indexOf(50)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data: any[] = [
    {
      type: 'surface', name: 'equity', x: b.x, y: b.levels, z: b.z,
      colorscale: sequentialScale(t),
      showscale: true,
      colorbar: { thickness: 10, len: 0.55, tickfont: { color: t.textDim, size: 10 }, title: { text: 'equity', font: { color: t.textDim, size: 11 } } },
      ...surfaceLighting(t),
      contours: { z: { show: true, usecolormap: true, project: { z: true }, width: 1 } },
      hovertemplate: 'bar %{x}<br>percentile %{y:.0f}<br>equity %{z:.3f}<extra></extra>',
    },
  ]
  if (mid >= 0) {
    data.push({
      type: 'scatter3d', mode: 'lines', name: 'median', x: b.x, y: b.x.map(() => 50), z: b.z[mid],
      line: { color: t.text, width: 5 },
      hovertemplate: 'median<br>bar %{x}<br>equity %{z:.3f}<extra></extra>',
    })
  }
  return {
    data,
    layout: {
      ...base,
      autosize: true,
      margin: { l: 0, r: 0, t: 0, b: 0 },
      showlegend: false,
      scene: {
        ...scene,
        aspectmode: 'manual',
        aspectratio: { x: 1.5, y: 1, z: 0.85 },
        xaxis: { ...scene.xaxis, title: { ...scene.xaxis.title, text: 'Bars from start' } },
        yaxis: { ...scene.yaxis, title: { ...scene.yaxis.title, text: 'Percentile' } },
        zaxis: { ...scene.zaxis, title: { ...scene.zaxis.title, text: 'Equity (start = 1)' } },
      },
      uirevision: 'bt-bands3d',
    },
  }
}
