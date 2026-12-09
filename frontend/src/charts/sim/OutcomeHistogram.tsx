import { useMemo, useRef, useState, type PointerEvent } from 'react'
import { ChartTooltip } from '../../components'
import type { Hist } from '../distribution/histMath'
import { readThemeTokens, useThemeVersion } from '../plotTheme'
import { usePlotly } from '../usePlotly'
import { HIST_MARGIN, binAt, binRows, buildHistFigure } from './histFigure'

export interface OutcomeHistogramProps {
  hist: Hist | null
  S0: number | null
  target: number | null
  percentile: number
  percentileValue: number | null
  height: number
}

/** Histogram of the final prices. Plotly draws the bars; the tooltip is HTML, driven by the pointer. */
export function OutcomeHistogram({ hist, S0, target, percentile, percentileValue, height }: OutcomeHistogramProps) {
  const themeVersion = useThemeVersion()
  const box = useRef<HTMLDivElement | null>(null)
  const [hover, setHover] = useState<{ bin: number; x: number; y: number } | null>(null)

  const fig = useMemo(
    () => (hist ? buildHistFigure(hist, { tokens: readThemeTokens(), S0, target, percentile, percentileValue }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hist, S0, target, percentile, percentileValue, themeVersion],
  )
  const { ref } = usePlotly(() => fig, [fig])

  if (!hist) {
    return (
      <div className="flex items-center justify-center text-sm text-muted" style={{ height }}>
        No histogram in this result
      </div>
    )
  }

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const g = fig?.geometry
    const el = box.current
    if (!g || !el) return
    const r = el.getBoundingClientRect()
    const px = e.clientX - r.left
    const py = e.clientY - r.top
    const w = r.width - HIST_MARGIN.l - HIST_MARGIN.r
    if (px < HIST_MARGIN.l || px > HIST_MARGIN.l + w || py < HIST_MARGIN.t || py > r.height - HIST_MARGIN.b) {
      setHover(null)
      return
    }
    const x = g.xMin + ((px - HIST_MARGIN.l) / w) * (g.xMax - g.xMin)
    const bin = binAt(g.edges, x)
    setHover(bin < 0 || x < g.edges[0] || x > g.edges[g.edges.length - 1] ? null : { bin, x: px, y: py })
  }

  const info = hover && fig ? binRows(fig.geometry, hover.bin) : null
  return (
    <div ref={box} data-testid="outcome-histogram" className="relative min-w-0" style={{ height }} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
      <div ref={ref} role="img" aria-label="Histogram of final prices across all paths. The percentile table beside it lists the values." style={{ width: '100%', height }} />
      <ChartTooltip x={hover?.x ?? 0} y={hover?.y ?? 0} header={info?.header ?? ''} rows={info?.rows ?? []} visible={info != null} containerRef={box} />
    </div>
  )
}
