import { useState } from 'react'
import { usePlotly, type PlotSpec } from '../usePlotly'
import { crosshairX, plotBaseLayout, readThemeTokens, useThemeVersion, withAlpha, type ThemeTokens } from '../plotTheme'
import { PlotFrame } from '../common'
import { modelName } from '../../lib/words'
import {
  crpsHorizonCsv, modelsVsActualCsv, originLossCsv, pitCsv,
  type OriginsPage, type Score, type Series,
} from './helpers'

const DASHES = ['solid', 'dash', 'dot', 'dashdot', 'longdash', 'longdashdot']

/** Palette slots free of meaning: c3 (good), c4 (caution) and c6 (bad) are reserved for outcomes, so models never use them. */
const MODEL_SLOTS = [0, 1, 4, 6, 7] as const

/** Stable colour + dash per model (neutral categorical slots; the dash style is the non-colour cue). */
export function modelStyle(model: string, all: readonly string[], t: ThemeTokens): { color: string; dash: string } {
  const sorted = [...all].sort()
  const i = Math.max(0, sorted.indexOf(model))
  return { color: t.c[MODEL_SLOTS[i % MODEL_SLOTS.length] % t.c.length], dash: DASHES[i % DASHES.length] }
}

export interface ModelsVsActualProps {
  actualDates: string[]
  actual: number[]
  series: Series[]
  holdoutStart?: string
  /** other models in the run (colours stay stable across charts) */
  models?: string[]
  /** true = whole history; default zooms to the last ~60 bars through the last forecast date */
  fullHistory?: boolean
}

/** Zoomed x/y range (last ~60 bars + forecast) so the final-origin bands are visible, not a sliver. null = autorange. */
export function zoomView(p: ModelsVsActualProps): { x: [string, string]; y: [number, number] } | null {
  if (p.fullHistory || !p.holdoutStart || p.actualDates.length === 0) return null
  const lastFc = p.series.flatMap((s) => s.dates).sort().pop()
  if (!lastFc) return null
  const hi = p.actualDates.length - 1 // the final-origin forecast starts at the last bar
  const i0 = Math.max(0, hi - 60)
  const x0 = p.actualDates[i0]
  const vals: number[] = []
  p.actualDates.forEach((d, i) => d >= x0 && Number.isFinite(p.actual[i]) && vals.push(p.actual[i]))
  for (const s of p.series) for (const k of ['lo90', 'hi90'] as const) s[k].forEach((v) => Number.isFinite(v) && vals.push(v))
  if (vals.length === 0) return null
  const lo = Math.min(...vals)
  const hiV = Math.max(...vals)
  const pad = (hiV - lo) * 0.05 || 1
  return { x: [x0, lastFc], y: [lo - pad, hiV + pad] }
}

export function modelsVsActualFigure(p: ModelsVsActualProps, t: ThemeTokens = readThemeTokens(), webgl = false): PlotSpec | null {
  if (p.actual.length === 0 && p.series.length === 0) return null
  const base = plotBaseLayout(t)
  const names = p.models ?? p.series.map((s) => s.model)
  const view = zoomView(p)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data: any[] = [
    {
      type: p.actual.length > 1000 && webgl ? 'scattergl' : 'scatter',
      mode: 'lines',
      name: 'Actual price',
      x: p.actualDates,
      y: p.actual,
      line: { color: t.text, width: 2 },
      hovertemplate: 'Actual price %{y:,.2f}<extra></extra>',
    },
  ]
  for (const s of p.series) {
    const { color, dash } = modelStyle(s.model, names, t)
    const group = { legendgroup: s.model, showlegend: false, hoverinfo: 'skip', mode: 'lines', type: 'scatter', x: s.dates }
    data.push({ ...group, name: `${modelName(s.model)} upper 90 percent`, y: s.hi90, line: { width: 0.8, color: withAlpha(color, 0.7) } })
    data.push({ ...group, name: `${modelName(s.model)} lower 90 percent`, y: s.lo90, line: { width: 0.8, color: withAlpha(color, 0.7) }, fill: 'tonexty', fillcolor: withAlpha(color, 0.24) })
    data.push({ ...group, name: `${modelName(s.model)} upper 50 percent`, y: s.hi50, line: { width: 0, color } })
    data.push({ ...group, name: `${modelName(s.model)} lower 50 percent`, y: s.lo50, line: { width: 0, color }, fill: 'tonexty', fillcolor: withAlpha(color, 0.42) })
    data.push({
      type: 'scatter', mode: 'lines', name: modelName(s.model), legendgroup: s.model, showlegend: true, x: s.dates, y: s.point,
      line: { color, width: 2.5, dash },
      hovertemplate: `${modelName(s.model)} %{y:,.2f}<extra></extra>`,
    })
  }
  return {
    data,
    layout: {
      ...base,
      autosize: true,
      hovermode: 'x unified',
      margin: { l: 64, r: 24, t: 24, b: 80 },
      legend: { ...base.legend, orientation: 'h', y: -0.18 },
      xaxis: { ...base.xaxis, ...crosshairX(t), type: 'date', hoverformat: '%d %B %Y', ...(view ? { range: view.x } : {}) },
      yaxis: { ...base.yaxis, title: { text: 'Price (adjusted close)', font: { color: t.textDim } }, ...(view ? { range: view.y, autorange: false } : {}) },
      shapes: p.holdoutStart
        ? [{ type: 'line', xref: 'x', yref: 'paper', x0: p.holdoutStart, x1: p.holdoutStart, y0: 0, y1: 1, line: { color: withAlpha(t.text, 0.4), width: 1, dash: 'dot' } }]
        : [],
      annotations: p.holdoutStart ? [{ xref: 'x', yref: 'paper', x: p.holdoutStart, y: 1, text: 'holdout start', showarrow: false, xanchor: 'left', font: { color: t.textDim, size: 12 } }] : [],
      uirevision: view ? 'forecast-zoom' : 'forecast-full',
    },
  }
}

export function ModelsVsActualChart(rawProps: ModelsVsActualProps & { isSample?: boolean; height?: number }) {
  const [full, setFull] = useState(false)
  const props = { ...rawProps, fullHistory: full }
  const themeVersion = useThemeVersion()
  const { height = 440 } = props
  const hasData = modelsVsActualFigure(props) !== null
  const { ref } = usePlotly((webgl) => modelsVsActualFigure(props, readThemeTokens(), webgl), [props.actualDates, props.actual, props.series, props.holdoutStart, full, themeVersion])
  return (
    <div role="img" aria-label={`Actual price with final origin forecast bands for ${props.series.map((s) => modelName(s.model)).join(', ') || 'no models'}. Click a legend entry to hide a model.`}>
      <PlotFrame
        plotRef={ref} height={height} hasData={hasData} emptyText="No price data" testId="models-vs-actual" isSample={props.isSample}
        pngName="models-vs-actual" csvName="models-vs-actual.csv"
        left={<label className="flex items-center gap-2 text-xs text-ink-2"><input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} />Show full history</label>}
        csv={() => modelsVsActualCsv({ actual_dates: props.actualDates, actual: props.actual, series: props.series })}
      />
    </div>
  )
}

// ------------------------------------------------------------------ PIT histogram
export function pitFigure(score: Score | undefined, models: readonly string[], t: ThemeTokens = readThemeTokens()): PlotSpec | null {
  const h = score?.pit_hist ?? []
  if (!score || h.length === 0) return null
  const base = plotBaseLayout(t)
  const nb = h.length
  const total = h.reduce((a, b) => a + b, 0)
  const { color } = modelStyle(score.model, models, t)
  const centres = h.map((_, i) => (i + 0.5) / nb)
  return {
    data: [{
      type: 'bar', name: modelName(score.model), x: centres, y: h, width: 1 / nb * 0.92,
      marker: { color: withAlpha(color, 0.85), line: { color, width: 1 } },
      hovertemplate: 'Probability integral transform %{x:.2f}: %{y} origins<extra></extra>',
    }],
    layout: {
      ...base, autosize: true, showlegend: false, bargap: 0.05,
      margin: { l: 56, r: 24, t: 32, b: 48 },
      xaxis: { ...base.xaxis, range: [0, 1], title: { text: 'Probability integral transform value', font: { color: t.textDim } } },
      yaxis: { ...base.yaxis, rangemode: 'tozero', title: { text: 'Origins', font: { color: t.textDim } } },
      shapes: [{ type: 'line', xref: 'paper', yref: 'y', x0: 0, x1: 1, y0: total / nb, y1: total / nb, line: { color: t.text, width: 1.5, dash: 'dash' } }],
      annotations: [{ xref: 'paper', yref: 'y', x: 1, y: total / nb, text: 'uniform (calibrated)', showarrow: false, xanchor: 'right', yanchor: 'bottom', font: { color: t.textDim, size: 12 } }],
      uirevision: `pit-${score.model}`,
    },
  }
}

export function PitChart({ scores, height = 280 }: { scores: Score[]; height?: number }) {
  const themeVersion = useThemeVersion()
  const withHist = scores.filter((s) => (s.pit_hist?.length ?? 0) > 0)
  const [sel, setSel] = useState<string>('')
  const model = withHist.find((s) => s.model === sel)?.model ?? withHist[0]?.model ?? ''
  const score = withHist.find((s) => s.model === model)
  const names = scores.map((s) => s.model)
  const { ref } = usePlotly(() => pitFigure(score, names), [score, themeVersion])
  return (
    <div role="img" aria-label={`Probability integral transform histogram for ${model ? modelName(model) : 'no model'}, 10 bins with a uniform reference line`}>
      <PlotFrame
        plotRef={ref} height={height} hasData={!!score} emptyText="No probability integral transform values" testId="pit-chart"
        pngName={`pit-${model}`} csvName="pit-histogram.csv" csv={() => pitCsv(scores)}
        left={
          <label className="flex items-center gap-2 text-xs text-ink-2">
            Model
            <select className="field !w-auto !py-1 text-sm" value={model} onChange={(e) => setSel(e.target.value)}>
              {withHist.map((s) => (
                <option key={s.model} value={s.model}>{modelName(s.model)}</option>
              ))}
            </select>
          </label>
        }
      />
    </div>
  )
}

// ------------------------------------------------------------------ CRPS by horizon
export function crpsHorizonFigure(scores: readonly Score[], t: ThemeTokens = readThemeTokens()): PlotSpec | null {
  const withH = scores.filter((s) => (s.crps_by_horizon?.length ?? 0) > 0)
  if (withH.length === 0) return null
  const base = plotBaseLayout(t)
  const names = scores.map((s) => s.model)
  return {
    data: withH.map((s) => {
      const { color, dash } = modelStyle(s.model, names, t)
      return {
        type: 'scatter', mode: 'lines+markers', name: modelName(s.model),
        x: s.crps_by_horizon!.map((_, i) => i + 1), y: s.crps_by_horizon,
        line: { color, dash, width: 2 }, marker: { color, size: 4 },
        hovertemplate: `${modelName(s.model)} at day %{x}: %{y:.5f}<extra></extra>`,
      }
    }),
    layout: {
      ...base, autosize: true, hovermode: 'x unified',
      margin: { l: 64, r: 24, t: 24, b: 72 },
      legend: { ...base.legend, orientation: 'h', y: -0.25 },
      xaxis: { ...base.xaxis, title: { text: 'Horizon in trading days ahead', font: { color: t.textDim } }, dtick: undefined },
      yaxis: { ...base.yaxis, rangemode: 'tozero', title: { text: 'Continuous Ranked Probability Score (cumulative log return)', font: { color: t.textDim } } },
      uirevision: 'crps-h',
    },
  }
}

export function CrpsHorizonChart({ scores, height = 320 }: { scores: Score[]; height?: number }) {
  const themeVersion = useThemeVersion()
  const { ref } = usePlotly(() => crpsHorizonFigure(scores), [scores, themeVersion])
  return (
    <div role="img" aria-label={`Continuous Ranked Probability Score by forecast horizon, one line per model: ${scores.map((s) => modelName(s.model)).join(', ')}`}>
      <PlotFrame
        plotRef={ref} height={height} hasData={crpsHorizonFigure(scores) !== null} emptyText="No per horizon scores" testId="crps-horizon"
        pngName="crps-by-horizon" csvName="crps-by-horizon.csv" csv={() => crpsHorizonCsv(scores)}
      />
    </div>
  )
}

// ------------------------------------------------------------------ per-origin losses
export function originLossFigure(losses: OriginsPage['losses'] | undefined, model: string, t: ThemeTokens = readThemeTokens()): PlotSpec | null {
  if (!losses || losses.origin.length === 0) return null
  const base = plotBaseLayout(t)
  const color = t.accent
  return {
    data: [{
      type: 'scatter', mode: 'lines+markers', name: `${modelName(model)} Continuous Ranked Probability Score`,
      x: losses.origin.map((o) => o.slice(0, 10)), y: losses.crps.map((v) => (Number.isFinite(v) ? v : null)),
      line: { color, width: 1.5 }, marker: { color, size: 5, symbol: 'circle' },
      hovertemplate: '%{x|%d %B %Y}: score %{y:.5f}<extra></extra>',
    }],
    layout: {
      ...base, autosize: true, showlegend: false, margin: { l: 64, r: 24, t: 24, b: 48 },
      xaxis: { ...base.xaxis, ...crosshairX(t), type: 'date', hoverformat: '%d %B %Y', title: { text: 'Forecast origin', font: { color: t.textDim } } },
      yaxis: { ...base.yaxis, rangemode: 'tozero', title: { text: 'Continuous Ranked Probability Score per origin', font: { color: t.textDim } } },
      uirevision: `origins-${model}`,
    },
  }
}

export function OriginLossChart({ losses, model, height = 220 }: { losses: OriginsPage['losses'] | undefined; model: string; height?: number }) {
  const themeVersion = useThemeVersion()
  const { ref } = usePlotly(() => originLossFigure(losses, model), [losses, model, themeVersion])
  return (
    <div role="img" aria-label={`Score at each forecast origin for ${modelName(model)}`}>
      <PlotFrame
        plotRef={ref} height={height} hasData={!!losses && losses.origin.length > 0} emptyText="No losses per origin" testId="origin-loss"
        pngName={`origin-crps-${model}`} csvName={`origin-losses-${model}.csv`} csv={() => originLossCsv(losses ?? { origin: [], crps: [], pit: [] })}
      />
    </div>
  )
}
