import { useEffect, useRef, useState } from 'react'
import { loadPlotly, plotConfig, plotlyIfLoaded, usePlotly, type PlotSpec } from './usePlotly'
import { downloadText } from './common'
import { Download, ImageDown } from 'lucide-react'
import { SampleBadge } from '../components/Badge'
import { IconButton } from '../components/Button'
import { ALIGNED_MARGIN, fanXRange } from './common'
import { plotBaseLayout, readThemeTokens, useThemeVersion, withAlpha, type ThemeTokens } from './plotTheme'

export interface PathFanProps {
  futureDates: string[]
  /** Price-level quantiles per step, keys like "p01","p05","p25","p50","p75","p95","p99" */
  quantiles: Record<string, number[]>
  /** Display paths, each length futureDates.length */
  paths: number[][]
  historyDates?: string[]
  historyClose?: number[]
  target?: number | null
  stop?: number | null
  isSample?: boolean
  title?: string
  animate?: boolean
  height?: number
}

const ANIM_MS = 800

/** Full word names of the quantile keys for hover text. */
const PERCENTILE_NAME: Record<string, string> = {
  p01: '1st percentile', p05: '5th percentile', p25: '25th percentile', p50: 'Median', p75: '75th percentile', p95: '95th percentile', p99: '99th percentile',
}

export type FanGroup = 'paths' | 'band50' | 'band90' | 'tails' | 'median'
export const FAN_GROUPS: { id: FanGroup; label: string }[] = [
  { id: 'paths', label: 'Paths' },
  { id: 'band50', label: '50% band' },
  { id: 'band90', label: '90% band' },
  { id: 'tails', label: 'Extreme tails' },
  { id: 'median', label: 'Median' },
]

/** Quantile table as CSV: header `date,p01,...`, one row per future date. Keys sorted by percentile. */
export function quantilesToCsv(futureDates: string[], quantiles: Record<string, number[]>): string {
  const keys = Object.keys(quantiles).sort((a, b) => parseFloat(a.slice(1)) - parseFloat(b.slice(1)))
  const lines = [['date', ...keys].join(',')]
  for (let i = 0; i < futureDates.length; i++) {
    lines.push([futureDates[i], ...keys.map((k) => (quantiles[k]?.[i] ?? '').toString())].join(','))
  }
  return lines.join('\n') + '\n'
}

/**
 * Path cloud as ONE trace: paths concatenated with a null separator between them.
 * Length = nPaths*(steps) + (nPaths-1) where steps = upTo+1 points per path.
 */
export function pathCloudXY(
  dates: string[],
  paths: number[][],
  upTo = dates.length - 1,
): { x: (string | null)[]; y: (number | null)[] } {
  const len = Math.max(1, Math.min(upTo + 1, dates.length))
  const n = paths.length
  const x: (string | null)[] = new Array(n > 0 ? n * len + (n - 1) : 0)
  const y: (number | null)[] = new Array(x.length)
  let k = 0
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      x[k] = null
      y[k] = null
      k++
    }
    const p = paths[i]
    for (let t = 0; t < len; t++) {
      x[k] = dates[t]
      y[k] = p[t]
      k++
    }
  }
  return { x, y }
}

interface BuildOpts {
  webgl: boolean
  tokens: ThemeTokens
  /** When set, the path cloud is truncated to this many steps and bands are hidden (draw-in start frame). */
  intro?: boolean
  /** Groups the user switched off */
  hidden?: ReadonlySet<FanGroup>
}

export function buildFanFigure(p: PathFanProps, o: BuildOpts): PlotSpec {
  const t = o.tokens
  const q = p.quantiles
  const dates = p.futureDates
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data: any[] = []

  // 0: path cloud (single trace)
  const off = (g: FanGroup) => !!o.hidden?.has(g)
  const cloudAlpha = Math.min(0.08, Math.max(0.015, 6 / Math.max(1, p.paths.length)))
  const cloud = pathCloudXY(dates, p.paths, o.intro ? 0 : dates.length - 1)
  data.push({
    type: o.webgl ? 'scattergl' : 'scatter',
    mode: 'lines',
    name: 'paths',
    x: cloud.x,
    y: cloud.y,
    connectgaps: false,
    line: { color: withAlpha(t.accent, cloudAlpha), width: 0.75 },
    visible: !off('paths'),
    hoverinfo: 'skip',
    showlegend: false,
  })

  const bandVisible = !o.intro
  const has = (k: string) => Array.isArray(q[k]) && q[k].length > 0
  const hoverTpl = (k: string) => `${PERCENTILE_NAME[k] ?? k} (${k}): %{y:,.2f}<extra></extra>`
  const line = (k: string, g: FanGroup, extra: Record<string, unknown>) => ({
    type: 'scatter',
    mode: 'lines',
    name: k,
    x: dates,
    y: q[k],
    visible: bandVisible && !off(g),
    showlegend: false,
    ...extra,
  })

  const tail = { color: withAlpha(t.accent, 0.55), width: 1, dash: 'dash' }
  const edge90 = { color: withAlpha(t.accent, 0.55), width: 0.75 }
  const edge50 = { color: withAlpha(t.accent, 0.8), width: 0.75 }
  if (has('p01')) data.push(line('p01', 'tails', { line: tail, hoverinfo: 'skip' }))
  if (has('p95') && has('p05')) {
    data.push(line('p95', 'band90', { line: edge90, hovertemplate: hoverTpl('p95') }))
    data.push(line('p05', 'band90', { line: edge90, fill: 'tonexty', fillcolor: withAlpha(t.accent, 0.18), hovertemplate: hoverTpl('p05') }))
  }
  if (has('p75') && has('p25')) {
    data.push(line('p75', 'band50', { line: edge50, hovertemplate: hoverTpl('p75') }))
    data.push(line('p25', 'band50', { line: edge50, fill: 'tonexty', fillcolor: withAlpha(t.accent, 0.3), hovertemplate: hoverTpl('p25') }))
  }
  if (has('p99')) data.push(line('p99', 'tails', { line: tail, hoverinfo: 'skip' }))
  if (has('p50')) data.push(line('p50', 'median', { line: { color: t.text, width: 2.5 }, hovertemplate: hoverTpl('p50') }))

  const hist = p.historyDates && p.historyClose && p.historyDates.length > 0
  // Join history to the fan at t0 so there is no gap.
  const joinX = hist ? [...p.historyDates!] : []
  const joinY = hist ? [...p.historyClose!] : []
  if (hist && dates.length > 0 && joinX[joinX.length - 1] !== dates[0]) {
    const s0 = p.paths[0]?.[0] ?? q.p50?.[0]
    if (s0 != null) {
      joinX.push(dates[0])
      joinY.push(s0)
    }
  }
  if (hist) {
    data.push({
      type: 'scatter',
      mode: 'lines',
      name: 'history',
      x: joinX,
      y: joinY,
      line: { color: t.textDim, width: 2 },
      hovertemplate: 'Closing price: %{y:,.2f}<extra></extra>',
      showlegend: false,
    })
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const annotations: any[] = []
  const xStart = hist ? p.historyDates![0] : dates[0]
  const xEnd = dates[dates.length - 1]
  const level = (v: number | null | undefined, name: string, color: string) => {
    if (v == null || !Number.isFinite(v) || !xEnd) return
    data.push({
      type: 'scatter',
      mode: 'lines',
      name,
      x: [xStart, xEnd],
      y: [v, v],
      line: { color, width: 1.5, dash: 'dash' },
      hoverinfo: 'skip',
      showlegend: false,
      visible: bandVisible,
    })
    annotations.push({
      xref: 'paper', x: 1, xanchor: 'right', y: v, yanchor: 'bottom', yref: 'y',
      text: `${name} ${v.toLocaleString(undefined, { maximumFractionDigits: 2 })}`,
      showarrow: false, font: { color, size: 11 },
    })
  }
  level(p.target, 'Target', t.c[2])
  level(p.stop, 'Stop', t.c[5])

  const base = plotBaseLayout(t)
  const layout = {
    ...base,
    title: p.title ? { text: p.title, font: { color: t.text, size: 15 }, x: 0.02, xanchor: 'left' } : undefined,
    autosize: true,
    hovermode: 'x unified',
    showlegend: false,
    annotations,
    margin: ALIGNED_MARGIN,
    xaxis: { ...base.xaxis, type: 'date', hoverformat: '%d %B %Y', range: fanXRange(p.historyDates, dates), showspikes: true, spikecolor: withAlpha(t.text, 0.4), spikethickness: 1, spikemode: 'across' },
    yaxis: { ...base.yaxis, automargin: false, tickformat: ',.0f', title: { text: 'Price', font: { color: t.textDim } } },
    uirevision: 'fan',
  }
  return { data, layout, config: { responsive: false } }
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false
}

export function PathFan(props: PathFanProps) {
  const { futureDates, quantiles, paths, historyDates, historyClose, target, stop, isSample, title, animate = false, height = 420 } = props
  const hasData = paths.length > 0 || Object.values(quantiles).some((v) => v.length > 0)
  const themeVersion = useThemeVersion()
  const animFor = useRef<unknown>(null)
  const pendingIntro = useRef(false)
  const [hidden, setHidden] = useState<ReadonlySet<FanGroup>>(() => new Set())
  const hiddenRef = useRef(hidden)
  hiddenRef.current = hidden

  const { ref, webgl, drawCount } = usePlotly(
    (gl) => {
      if (!hasData) return null
      if (animate && paths.length > 0 && animFor.current !== paths && !prefersReducedMotion()) {
        animFor.current = paths
        pendingIntro.current = true
      }
      return buildFanFigure(props, { webgl: gl, tokens: readThemeTokens(), intro: pendingIntro.current, hidden })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hasData, futureDates, quantiles, paths, historyDates, historyClose, target, stop, title, animate, themeVersion, hidden],
  )

  // Progressive draw-in: grow visible steps on the single path trace, then reveal bands.
  useEffect(() => {
    const el = ref.current
    if (!el || drawCount === 0 || !pendingIntro.current || paths.length === 0) return
    let raf = 0
    let cancelled = false
    const start = performance.now()
    const horizon = futureDates.length - 1
    const frame = (now: number) => {
      if (cancelled) return
      const pr = Math.min(1, (now - start) / ANIM_MS)
      const eased = 1 - Math.pow(1 - pr, 3)
      if (pr < 1) {
        const { x, y } = pathCloudXY(futureDates, paths, Math.max(1, Math.round(eased * horizon)))
        void Promise.resolve(plotlyIfLoaded()?.restyle(el, { x: [x], y: [y] }, 0))
        raf = requestAnimationFrame(frame)
      } else {
        pendingIntro.current = false
        const fig = buildFanFigure(props, { webgl, tokens: readThemeTokens(), hidden: hiddenRef.current })
        void Promise.resolve(plotlyIfLoaded()?.react(el, fig.data, fig.layout, plotConfig()))
      }
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasData, futureDates, paths, webgl, themeVersion, animate, drawCount])

  const hiddenHtml = !hasData
  return (
    <div style={{ position: 'relative' }} data-testid={hasData ? 'path-fan' : 'path-fan-empty'}>
      {hiddenHtml && (
        <div style={{ height, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-dim)' }}>
          No simulation yet
        </div>
      )}
      {hasData && !webgl && (
        <div role="status" style={{ fontSize: 12, color: 'var(--text-dim)', padding: '4px 8px' }}>
          WebGL unavailable: using slower SVG rendering. Path cloud may be less smooth.
        </div>
      )}
      {hasData && (
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 6, padding: '4px 8px' }}>
          <div role="group" aria-label="Fan layers" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', flex: '1 1 260px' }}>
            {FAN_GROUPS.map((g) => {
              const on = !hidden.has(g.id)
              return (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={on}
                  className={`inline-flex min-h-7 cursor-pointer items-center rounded-full border px-3 text-xs font-semibold transition-colors ${on ? 'border-cyan/60 bg-cyan/15 text-accent' : 'border-line-strong text-muted line-through decoration-1 hover:text-ink'}`}
                  onClick={() =>
                    setHidden((h) => {
                      const n = new Set(h)
                      if (n.has(g.id)) n.delete(g.id)
                      else n.add(g.id)
                      return n
                    })
                  }
                >
                  {g.label}
                </button>
              )
            })}
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginLeft: 'auto' }}>
            {isSample && (
              <SampleBadge />
            )}
            <IconButton
              icon={ImageDown}
              size="sm"
              label="Export PNG"
              tip="Save the chart as a PNG image"
              onClick={() => {
                const el = ref.current
                if (el) void loadPlotly().then((P) => P.downloadImage(el, { format: 'png', filename: 'path-fan', width: 1400, height: 700 }))
              }}
            />
            <IconButton
              icon={Download}
              size="sm"
              label="Export CSV"
              tip="Download the quantile table as CSV"
              onClick={() => downloadText(quantilesToCsv(futureDates, quantiles), 'path-fan-quantiles.csv', 'text/csv')}
            />
          </div>
        </div>
      )}
      <div ref={ref} style={{ width: '100%', height, display: hasData ? 'block' : 'none' }} />
    </div>
  )
}


