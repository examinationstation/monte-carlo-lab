import { usePlotly, type PlotSpec } from './usePlotly'
import { plainWords } from '../lib/words'
import { categorical, crosshairX, dashFor, hoverLabel, lerpColor, plotBaseLayout, readThemeTokens, sequentialScale, useThemeVersion, withAlpha, type ThemeTokens } from './plotTheme'
import { PlotFrame, rowsToCsv } from './common'
import { cellLabels } from './CorrelationHeatmap'

export interface RegimeChartProps {
  historyDates: string[]
  historyClose: number[]
  /** State index per history date (index into labels) */
  historyStates: number[]
  labels: string[]
  futureDates: string[]
  /** regimeShare[state][step]: fraction of paths in each state */
  regimeShare: number[][]
  /** transitionMatrix[from][to] */
  transitionMatrix: number[][]
  height?: number
}

const REGIME_WORDS: Record<string, string> = {
  'high-vol': 'high volatility', 'low-vol': 'low volatility', high_vol: 'high volatility', low_vol: 'low volatility',
}

/** Full word display name of a regime label from the API ("high-vol" reads "high volatility"). */
export function regimeName(label: string): string {
  return REGIME_WORDS[label.trim().toLowerCase()] ?? plainWords(label, false)
}

/** Stable label -> colour mapping from palette tokens: crisis rose, bear amber, bull mint. */
export function regimeColor(label: string, index: number, t: ThemeTokens): string {
  const l = label.toLowerCase()
  if (/crisis|stress|turbul|panic|high.?vol/.test(l)) return t.c[5]
  if (/bear|down|decline/.test(l)) return t.c[3]
  if (/bull|\bup\b|calm|low.?vol|growth/.test(l)) return t.c[2]
  const fallback = [1, 4, 6, 7, 0]
  return categorical(t, fallback[index % fallback.length])
}

/** y for state s: value where state==s, plus the first point after a run so segments join. */
export function stateSegment(close: number[], states: number[], s: number): (number | null)[] {
  return close.map((v, i) => (states[i] === s || (i > 0 && states[i - 1] === s) ? v : null))
}

export function regimeFigure(p: RegimeChartProps): PlotSpec | null {
  const k = p.labels.length
  if (k === 0 || (p.historyDates.length === 0 && p.regimeShare.length === 0)) return null
  const t = readThemeTokens()
  const base = plotBaseLayout(t)
  const colors = p.labels.map((l, i) => regimeColor(l, i, t))
  const names = p.labels.map(regimeName)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data: any[] = []

  // One price trace per state
  names.forEach((l, s) => {
    data.push({
      type: 'scatter', mode: 'lines', name: l, legendgroup: l,
      x: p.historyDates, y: stateSegment(p.historyClose, p.historyStates, s),
      connectgaps: false, line: { color: colors[s], width: 2, dash: dashFor(s) },
      hovertemplate: `${l}: %{y:,.2f}<extra></extra>`,
    })
  })
  // One stacked area per state
  names.forEach((l, s) => {
    data.push({
      type: 'scatter', mode: 'lines', name: l, legendgroup: l, showlegend: false,
      x: p.futureDates, y: p.regimeShare[s] ?? [],
      xaxis: 'x2', yaxis: 'y2', stackgroup: 'regime',
      line: { color: colors[s], width: 0.5 }, fillcolor: withAlpha(colors[s], 0.65),
      hovertemplate: `${l}: %{y:.0%}<extra></extra>`,
    })
  })
  // Transition matrix heatmap
  data.push({
    type: 'heatmap', name: 'transition', xaxis: 'x3', yaxis: 'y3',
    x: names, y: names, z: p.transitionMatrix,
    zmin: 0, zmax: 1, showscale: false,
    colorscale: sequentialScale(t),
    hovertemplate: 'from %{y} to %{x}: %{z:.3f}<extra></extra>',
    xgap: 2, ygap: 2,
  })

  const layout = {
    ...base,
    autosize: true,
    hovermode: 'x',
    hoverlabel: hoverLabel(t),
    showlegend: true,
    annotations: cellLabels(p.transitionMatrix, names, names, 'x3', 'y3', (v) => lerpColor(t.surface2, t.accent, Math.min(1, Math.max(0, v))), t),
    legend: { ...base.legend, orientation: 'h', x: 0, y: 1.08 },
    margin: { l: 56, r: 24, t: 40, b: 36 },
    xaxis: { ...base.xaxis, ...crosshairX(t), domain: [0, 0.64], anchor: 'y', type: 'date', hoverformat: '%d %B %Y' },
    yaxis: { ...base.yaxis, domain: [0.5, 1], anchor: 'x', tickformat: ',.0f' },
    xaxis2: { ...base.xaxis, ...crosshairX(t), domain: [0, 0.64], anchor: 'y2', type: 'date', hoverformat: '%d %B %Y' },
    yaxis2: { ...base.yaxis, domain: [0, 0.38], anchor: 'x2', range: [0, 1], tickformat: '.0%', title: { text: 'Regime share', font: { color: t.textDim, size: 12 } } },
    xaxis3: { ...base.xaxis, domain: [0.74, 1], anchor: 'y3', type: 'category', side: 'bottom', title: { text: 'to', font: { color: t.textDim } } },
    yaxis3: { ...base.yaxis, domain: [0.5, 1], anchor: 'x3', type: 'category', autorange: 'reversed', title: { text: 'from', font: { color: t.textDim } } },
    uirevision: 'regime',
  }
  return { data, layout }
}

export function regimeCsv(p: Pick<RegimeChartProps, 'labels' | 'futureDates' | 'regimeShare'>): string {
  return rowsToCsv([
    ['date', ...p.labels],
    ...p.futureDates.map((d, i) => [d, ...p.labels.map((_, s) => p.regimeShare[s]?.[i])]),
  ])
}

export interface RegimeShareChartProps {
  labels: string[]
  futureDates: string[]
  regimeShare: number[][]
  height?: number
}

/** Forward regime share only: stacked areas of the share of simulated paths in each state. */
export function regimeShareFigure(p: Pick<RegimeChartProps, 'labels' | 'futureDates' | 'regimeShare'>): PlotSpec | null {
  if (p.labels.length === 0 || p.regimeShare.length === 0 || p.futureDates.length === 0) return null
  const t = readThemeTokens()
  const base = plotBaseLayout(t)
  const colors = p.labels.map((l, i) => regimeColor(l, i, t))
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data: any[] = p.labels.map(regimeName).map((l, s) => ({
    type: 'scatter', mode: 'lines', name: l, legendgroup: l,
    x: p.futureDates, y: p.regimeShare[s] ?? [], stackgroup: 'regime',
    line: { color: colors[s], width: 0.5 }, fillcolor: withAlpha(colors[s], 0.65),
    hovertemplate: `${l}: %{y:.0%}<extra></extra>`,
  }))
  const layout = {
    ...base,
    autosize: true,
    hovermode: 'x',
    hoverlabel: hoverLabel(t),
    showlegend: true,
    legend: { ...base.legend, orientation: 'h', x: 0, y: 1.1 },
    margin: { l: 56, r: 24, t: 40, b: 36 },
    xaxis: { ...base.xaxis, ...crosshairX(t), type: 'date', hoverformat: '%d %B %Y' },
    yaxis: { ...base.yaxis, range: [0, 1], tickformat: '.0%', title: { text: 'Regime share', font: { color: t.textDim } } },
    uirevision: 'regime-share',
  }
  return { data, layout }
}

export function RegimeShareChart(props: RegimeShareChartProps) {
  const { height = 360 } = props
  const themeVersion = useThemeVersion()
  const fig = regimeShareFigure(props)
  const { ref } = usePlotly(
    () => regimeShareFigure(props),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.labels, props.futureDates, props.regimeShare, themeVersion],
  )
  return (
    <div role="img" aria-label="Stacked area chart: share of simulated paths in each hidden Markov model state over the forecast horizon">
      <PlotFrame
        plotRef={ref}
        height={height}
        hasData={fig !== null}
        emptyText="No forward regime share to draw"
        testId="regime-share-chart"
        pngName="regime-share"
        csv={() => regimeCsv(props)}
        csvName="regime-share.csv"
      />
    </div>
  )
}

export function RegimeChart(props: RegimeChartProps) {
  const { height = 520 } = props
  const themeVersion = useThemeVersion()
  const fig = regimeFigure(props)
  const { ref } = usePlotly(
    () => regimeFigure(props),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.historyDates, props.historyClose, props.historyStates, props.labels, props.futureDates, props.regimeShare, props.transitionMatrix, themeVersion],
  )
  return (
    <PlotFrame
      plotRef={ref}
      height={height}
      hasData={fig !== null}
      emptyText="No regime model fitted. Use the Hidden Markov Regimes engine."
      testId="regime-chart"
      pngName="regimes"
      csv={() => regimeCsv(props)}
      csvName="regime-share.csv"
    />
  )
}

