import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { ChartTooltip, FOCUS, useReducedMotion } from '../../components'
import { IS_TEST } from '../../components/hooks'
import { readThemeTokens, useThemeVersion } from '../plotTheme'
import { plotlyIfLoaded, usePlotly } from '../usePlotly'
import { drawInEnabledInTest } from './drawIn'
import { FAN_MARGIN, PATH_DRAW_POINTS, buildFanFigure, datesToMs, fanGeometry, type FanGeometry, type FanInput, type FanMode } from './fanFigure'
import { pathNear, readoutText, stepAtPx, stepHeader, stepRows, xToPx, yToPx, type Box } from './readout'

export interface SimChartProps extends FanInput {
  /** A new value starts a new draw in (the run id). */
  runId: string
  mode: FanMode
  height: number
  /** A run is in flight: show the previous figure at 60 percent. */
  stale?: boolean
}

/** The draw in is skipped when the figure draws more points than this (it would only delay the first paint). */
const DRAW_IN_MAX_POINTS = 600_000

interface Hover {
  step: number
  /** Pointer position in px inside the chart box (the keyboard uses the median's position). */
  x: number
  y: number
  path: number | null
  /** What moved it: only keyboard driven changes are announced. */
  source: 'pointer' | 'key'
}

const clampStep = (s: number, n: number) => Math.max(0, Math.min(n - 1, s))

/**
 * The main chart: a Fan or Paths view of the simulation. Plotly draws the figure; the crosshair, the dot on the median,
 * the highlighted path and the tooltip are HTML on top of it, driven by the pointer or the keyboard. Hovering never
 * redraws the figure.
 */
export function SimChart(props: SimChartProps) {
  const { futureDates, quantiles, paths, S0, historyDates, historyClose, target, stop, runId, mode, height, stale = false } = props
  const reduced = useReducedMotion()
  const themeVersion = useThemeVersion()
  const hasData = futureDates.length > 0 && Object.values(quantiles).some((v) => v.length > 0)
  const ms = useMemo(() => datesToMs(futureDates), [futureDates])
  const box = useRef<HTMLDivElement | null>(null)
  const [hover, setHover] = useState<Hover | null>(null)
  const [focused, setFocused] = useState(false)
  const [size, setSize] = useState<Box>({ w: 0, h: height })

  const input = useMemo<FanInput>(
    () => ({ futureDates, quantiles, paths, S0, historyDates, historyClose, target, stop }),
    [futureDates, quantiles, paths, S0, historyDates, historyClose, target, stop],
  )
  // The axis ranges are part of the figure and of the pointer maths: computed once, shared by both.
  const geometry = useMemo(() => (hasData ? fanGeometry(input, { mode, ms }) : null), [hasData, input, mode, ms])

  const { ref, webgl, drawCount } = usePlotly(
    (gl) => (hasData && geometry ? buildFanFigure(input, { webgl: gl, tokens: readThemeTokens(), mode, ms, geometry }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hasData, input, geometry, mode, themeVersion, ms],
  )

  // Measure the chart box (the pointer maths and the overlays need its size).
  useEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight || height })
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [height, hasData])

  // Draw in: the plot is revealed from left to right over --dur-slow. Skipped under reduced motion, in tests and for
  // very large figures. `revealedFor` is the run whose draw in has finished.
  const heavy = paths.length * Math.min(futureDates.length, PATH_DRAW_POINTS) > DRAW_IN_MAX_POINTS
  const animate = !reduced && !heavy && (!IS_TEST || drawInEnabledInTest())
  const [revealedFor, setRevealedFor] = useState<string | null>(null)
  const revealed = !animate || revealedFor === runId
  useEffect(() => {
    if (!animate) return
    let inner = 0
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setRevealedFor(runId))
    })
    return () => {
      cancelAnimationFrame(outer)
      cancelAnimationFrame(inner)
    }
  }, [runId, animate])

  // The hovered path: the others dim to half opacity (one restyle when it starts or ends, never per move).
  const dimmed = hover?.path != null
  useEffect(() => {
    const el = ref.current
    if (!el || !geometry || geometry.pathTrace < 0 || drawCount === 0) return
    void Promise.resolve(plotlyIfLoaded()?.restyle?.(el, { opacity: dimmed ? 0.5 : 1 }, [geometry.pathTrace])).catch(() => undefined)
  }, [dimmed, drawCount, ref, geometry])

  const n = futureDates.length
  const at = (step: number, path: number | null, px?: { x: number; y: number }, source: Hover['source'] = 'key'): Hover => {
    const g = geometry
    const s = clampStep(step, n)
    const b: Box = { w: size.w || box.current?.clientWidth || 0, h: size.h }
    const med = quantiles.p50?.[s]
    return {
      step: s,
      path,
      source,
      x: px?.x ?? (g ? xToPx(g, b, g.ms[s]) : FAN_MARGIN.l),
      y: px?.y ?? (g && typeof med === 'number' ? yToPx(g, b, med) : FAN_MARGIN.t),
    }
  }

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const g = geometry
    const el = box.current
    if (!g || !el) return
    const r = el.getBoundingClientRect()
    const px = e.clientX - r.left
    const py = e.clientY - r.top
    const b: Box = { w: r.width, h: r.height }
    const hit = stepAtPx(g, b, px, py)
    if (!hit) {
      setHover(null)
      return
    }
    const path = mode === 'paths' ? pathNear(paths, hit.step, hit.price, g, b) : null
    setHover({ step: hit.step, path, x: px, y: py, source: 'pointer' })
  }

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (n === 0) return
    const big = e.shiftKey ? 10 : 1
    const cur = hover?.step ?? null
    let next: number | null = null
    if (e.key === 'ArrowRight') next = cur == null ? 1 : cur + big
    else if (e.key === 'ArrowLeft') next = cur == null ? n - 1 : cur - big
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = n - 1
    else if (e.key === 'Escape') {
      if (hover) {
        e.preventDefault()
        e.stopPropagation()
        setHover(null)
      }
      return
    }
    if (next == null) return
    e.preventDefault()
    setHover(at(next, null))
  }

  const pathPoints = useHighlight(hover?.path ?? null, paths, geometry, size.w, size.h)

  if (!hasData) {
    return (
      <div data-testid="sim-chart" className="flex items-center justify-center text-sm text-muted" style={{ height }}>
        No simulation yet
      </div>
    )
  }

  const rows = hover ? stepRows(quantiles, paths, hover.step, hover.path) : []
  const last = n - 1
  const lastRows = stepRows(quantiles, paths, last, null)
  const readout = hover ? readoutText(futureDates, rows, hover.step) : `End of horizon. ${readoutText(futureDates, lastRows, last)}`
  const g = geometry
  const b: Box = { w: size.w, h: size.h }
  const crossX = hover && g && size.w > 0 ? xToPx(g, b, g.ms[hover.step]) : null
  const medianV = hover ? quantiles.p50?.[hover.step] : undefined
  const medianY = hover && g && typeof medianV === 'number' && size.w > 0 ? yToPx(g, b, medianV) : null
  return (
    <div data-testid="sim-chart" className="min-w-0">
      <p data-testid="chart-readout" aria-live={hover?.source === 'pointer' ? 'off' : 'polite'} className={focused ? 'num mb-2 min-h-5 text-xs text-ink-2' : 'sr-only'}>
        {readout}
      </p>
      {!webgl && mode === 'paths' && (
        <p role="status" className="mb-2 text-xs text-muted">
          WebGL unavailable: using slower SVG rendering.
        </p>
      )}
      <div
        ref={box}
        tabIndex={0}
        role="group"
        aria-label="Simulation chart. Use the left and right arrow keys to read values day by day."
        data-mode={mode}
        data-stale={stale || undefined}
        className={`relative min-w-0 rounded-sm ${FOCUS}`}
        style={{ height, opacity: stale ? 0.6 : 1, transition: 'opacity var(--dur-base) var(--ease-out)' }}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        onKeyDown={onKey}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      >
        <div
          ref={ref}
          style={{
            width: '100%',
            height,
            clipPath: revealed ? 'inset(0 0 0 0)' : 'inset(0 100% 0 0)',
            transition: animate && revealed ? 'clip-path var(--dur-slow) var(--ease-out)' : 'none',
          }}
        />
        {hover && crossX != null && (
          <div aria-hidden="true" data-testid="chart-crosshair" className="pointer-events-none absolute inset-0 overflow-hidden">
            <div className="absolute border-0 border-l border-dotted border-line-strong" style={{ left: crossX, top: FAN_MARGIN.t, bottom: FAN_MARGIN.b }} />
            {pathPoints && (
              <svg className="absolute inset-0" width={size.w} height={size.h} data-testid="path-highlight">
                <polyline points={pathPoints} fill="none" strokeWidth={2} className="stroke-accent" />
              </svg>
            )}
            {medianY != null && <div className="absolute size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent" style={{ left: crossX, top: medianY }} />}
          </div>
        )}
        <ChartTooltip
          x={hover?.x ?? 0}
          y={hover?.y ?? 0}
          header={hover ? stepHeader(futureDates, hover.step) : ''}
          rows={rows.map((r) => ({ label: r.label, value: r.value, swatch: r.swatch ? 'var(--accent)' : undefined }))}
          visible={hover != null}
          containerRef={box}
        />
      </div>
    </div>
  )
}

const r1 = (v: number) => Math.round(v * 10) / 10

/** SVG points of one path in px, or null. Recomputed only when the highlighted path or the box changes. */
function useHighlight(path: number | null, paths: number[][], g: FanGeometry | null, w: number, h: number): string | null {
  return useMemo(() => {
    const b: Box = { w, h }
    if (path == null || !g || w <= 0 || !paths[path]) return null
    const p = paths[path]
    const out: string[] = []
    for (let i = 0; i < p.length && i < g.ms.length; i++) {
      if (!Number.isFinite(p[i])) continue
      out.push(`${r1(xToPx(g, b, g.ms[i]))},${r1(yToPx(g, b, p[i]))}`)
    }
    return out.join(' ')
  }, [path, paths, g, w, h])
}
