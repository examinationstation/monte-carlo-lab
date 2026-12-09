import { crosshairX, dashFor, fullTokens, lerpColor, plotBaseLayout, readThemeTokens, sequentialScale, type ThemeTokens } from '../plotTheme'
import { cellAnnotations, rowsToCsv } from '../common'
import { regimeColor, regimeName, stateSegment } from '../RegimeChart'
import type { PlotSpec } from '../usePlotly'

export interface RegimeInfo {
  labels: string[]
  transition_matrix: number[][]
  history_states: number[]
  state_means: number[]
  state_vols: number[]
  regime_share: number[][]
  history_dates?: string[] | null
}

/** Narrow the API's loosely typed `regimes` dict. Returns null when it is not a usable HMM payload. */
export function parseRegimes(raw: Record<string, unknown> | null | undefined): RegimeInfo | null {
  if (!raw) return null
  const labels = raw.labels
  if (!Array.isArray(labels) || labels.length === 0) return null
  const nums = (v: unknown): number[] => (Array.isArray(v) ? v.map((x) => Number(x)) : [])
  const mat = (v: unknown): number[][] => (Array.isArray(v) ? v.map(nums) : [])
  return {
    labels: labels.map(String),
    transition_matrix: mat(raw.transition_matrix),
    history_states: nums(raw.history_states),
    state_means: nums(raw.state_means),
    state_vols: nums(raw.state_vols),
    regime_share: mat(raw.regime_share),
    history_dates: Array.isArray(raw.history_dates) ? raw.history_dates.map(String) : null,
  }
}

export interface AlignedHistory {
  dates: string[]
  close: number[]
  states: number[]
}

/**
 * Align states, dates and close prices on their common tail. The API sends the full fitted state
 * sequence but at most 500 history points, and regimes.history_dates ends on the same last bar.
 */
export function alignHistory(info: RegimeInfo, historyDates: string[], historyClose: number[]): AlignedHistory {
  const dates = info.history_dates && info.history_dates.length > 0 ? info.history_dates : historyDates
  const m = Math.min(info.history_states.length, dates.length, historyClose.length)
  if (m === 0) return { dates: [], close: [], states: [] }
  return {
    dates: dates.slice(dates.length - m),
    close: historyClose.slice(historyClose.length - m),
    states: info.history_states.slice(info.history_states.length - m),
  }
}

export interface StateRow {
  label: string
  /** Mean log return per bar, annualised: mean * periodsPerYear. */
  meanAnn: number | null
  /** Volatility annualised: vol * sqrt(periodsPerYear). */
  volAnn: number | null
  /** Fraction of fitted history bars in this state. */
  historyShare: number | null
  /** Fraction of simulated paths in this state at the last step. */
  endShare: number | null
}

export function stateRows(info: RegimeInfo, periodsPerYear: number): StateRow[] {
  const n = info.history_states.length
  const fin = (v: number | undefined) => (v !== undefined && Number.isFinite(v) ? v : null)
  return info.labels.map((label, s) => {
    const m = fin(info.state_means[s])
    const v = fin(info.state_vols[s])
    const last = info.regime_share[s]?.[info.regime_share[s].length - 1]
    return {
      label,
      meanAnn: m === null ? null : m * periodsPerYear,
      volAnn: v === null ? null : v * Math.sqrt(periodsPerYear),
      historyShare: n > 0 ? info.history_states.filter((x) => x === s).length / n : null,
      endShare: fin(last),
    }
  })
}

export function regimePriceFigure(h: AlignedHistory, labels: string[], tokens: ThemeTokens = readThemeTokens()): PlotSpec | null {
  if (h.dates.length === 0 || labels.length === 0) return null
  const t = fullTokens(tokens)
  const base = plotBaseLayout(t)
  const colors = labels.map((l, i) => regimeColor(l, i, t))
  const names = labels.map(regimeName)
  const data = names.map((l, s) => ({
    type: 'scatter', mode: 'lines', name: l, x: h.dates, y: stateSegment(h.close, h.states, s), connectgaps: false,
    // dash pattern as well as colour, so state is never encoded by colour alone
    line: { color: colors[s], width: 2, dash: dashFor(s) },
    hovertemplate: `${l}: %{y:,.2f}<extra></extra>`,
  }))
  const layout = {
    ...base, autosize: true, hovermode: 'x unified', showlegend: true,
    legend: { ...base.legend, orientation: 'h', x: 0, y: 1.12 },
    xaxis: { ...base.xaxis, ...crosshairX(t), type: 'date', hoverformat: '%d %B %Y' },
    yaxis: { ...base.yaxis, tickprefix: '$', tickformat: ',.0f', title: { text: 'Adjusted close price', font: { color: t.textDim } } },
    uirevision: 'regime-price',
  }
  return { data, layout }
}

export function transitionFigure(matrix: number[][], labels: string[], tokens: ThemeTokens = readThemeTokens()): PlotSpec | null {
  if (matrix.length === 0 || labels.length === 0) return null
  const t = fullTokens(tokens)
  const base = plotBaseLayout(t)
  const fill = (v: number) => lerpColor(t.surface2, t.accent, v)
  const names = labels.map(regimeName)
  const data = [{
    type: 'heatmap', name: 'transition', x: names, y: names, z: matrix, zmin: 0, zmax: 1, showscale: false,
    colorscale: sequentialScale(t), xgap: 2, ygap: 2,
    hovertemplate: 'from %{y} to %{x}: %{z:.3f}<extra></extra>',
  }]
  const layout = {
    ...base, autosize: true,
    margin: { l: 90, r: 16, t: 24, b: 56 },
    annotations: cellAnnotations(matrix, names, names, 'x', 'y', fill, t),
    xaxis: { ...base.xaxis, type: 'category', side: 'bottom', title: { text: 'to', font: { color: t.textDim } } },
    yaxis: { ...base.yaxis, type: 'category', autorange: 'reversed', title: { text: 'from', font: { color: t.textDim } } },
    uirevision: 'regime-transition',
  }
  return { data, layout }
}

export function regimePriceCsv(h: AlignedHistory, labels: string[]): string {
  return rowsToCsv([['date', 'close', 'state'], ...h.dates.map((d, i) => [d, h.close[i], labels[h.states[i]] ?? h.states[i]])])
}

export function transitionCsv(matrix: number[][], labels: string[]): string {
  return rowsToCsv([['from \\ to', ...labels], ...matrix.map((row, i) => [labels[i], ...row])])
}
