import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { ChartTooltip, FOCUS } from '../../components'
import { IS_TEST } from '../../components/hooks'
import { MOTION, useMotionPrefs } from '../../components/motion'
import type { SelectedRange } from '../../state/simStore'
import type { CompareOverlay } from '../../state/scenarios'
import { readThemeTokens, useThemeVersion } from '../plotTheme'
import { plotlyIfLoaded, usePlotly } from '../usePlotly'
import { drawInEnabledInTest } from './drawIn'
import { FAN_MARGIN, PATH_DRAW_POINTS, buildFanFigure, datesToMs, fanGeometry, type FanGeometry, type FanInput, type FanMode } from './fanFigure'
import { runTween, tweenQuantiles, type Quantiles } from './morph'
import { innerBox, pathNear, readoutText, stepAtPx, stepHeader, stepRows, xToPx, yToPx, type Box } from './readout'
import { pathsEndingIn } from './selection'
import { useZoom } from './useZoom'

export interface SimChartProps extends FanInput {
  /** A new value starts a new draw in (the run id). */
  runId: string
  mode: FanMode
  height: number
  /** A run is in flight: show the previous figure at 60 percent. */
  stale?: boolean
  /** The scenario chosen for comparison, drawn as a dashed median and a p05 to p95 outline. */
  compare?: CompareOverlay | null
  /** Highlights the paths that end in this price range (Fan and Paths). */
  selectedRange?: SelectedRange | null
  /** Mobile layout: fewer ticks and labels, no hint line. */
  compact?: boolean
  /** Reports whether the time axis is zoomed. */
  onZoomChange?: (zoomed: boolean) => void
}

/** What the morph needs to know about the run on screen. */
interface Track {
  runId: string
  q: Quantiles
  n: number
  /** The previous run's quantiles when this run morphs from them, else null. */
  from: Quantiles | null
  done: boolean
  /** When this run arrived (performance.now()). */
  at: number
}

/** A run that lands sooner than this after the previous one (a live slider drag) swaps in without the morph: each morph
 * frame restyles the whole figure, and back to back morphs kept the main thread busy for most of a drag. */
export const MORPH_MIN_GAP_MS = 1000
const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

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
 * the highlighted path, the zoom rectangle and the tooltip are HTML on top of it, driven by the pointer or the keyboard.
 * Hovering never redraws the figure. A zoom redraws it once (the y axis rescales to what is visible).
 */
export function SimChart(props: SimChartProps) {
  const { futureDates, quantiles, paths, S0, historyDates, historyClose, target, stop, runId, mode, height, stale = false, compare = null, selectedRange = null, compact = false, onZoomChange } = props
  const { enabled: motionOn, reduced } = useMotionPrefs()
  const themeVersion = useThemeVersion()
  const hasData = futureDates.length > 0 && Object.values(quantiles).some((v) => v.length > 0)
  const ms = useMemo(() => datesToMs(futureDates), [futureDates])
  const box = useRef<HTMLDivElement | null>(null)
  const [hover, setHover] = useState<Hover | null>(null)
  const [focused, setFocused] = useState(false)
  const [size, setSize] = useState<Box>({ w: 0, h: height })
  const fullExtent = useRef<[number, number] | null>(null)
  const zoom = useZoom({ ms, getFull: () => fullExtent.current, onChange: onZoomChange })
  const { xRange } = zoom

  const selected = useMemo(() => (selectedRange ? pathsEndingIn(paths, selectedRange) : null), [paths, selectedRange])
  const input = useMemo<FanInput>(
    () => ({ futureDates, quantiles, paths, S0, historyDates, historyClose, target, stop, compare, selected }),
    [futureDates, quantiles, paths, S0, historyDates, historyClose, target, stop, compare, selected],
  )
  // The axis ranges are part of the figure and of the pointer maths: computed once, shared by both.
  const geometry = useMemo(() => (hasData ? fanGeometry(input, { mode, ms, xRange, compact }) : null), [hasData, input, mode, ms, xRange, compact])
  useEffect(() => {
    if (!xRange && geometry) fullExtent.current = [geometry.xMin, geometry.xMax]
  }, [xRange, geometry])

  const heavy = paths.length * Math.min(futureDates.length, PATH_DRAW_POINTS) > DRAW_IN_MAX_POINTS
  const n = futureDates.length

  // Run to run morph: a rerun with the same number of steps draws the previous bands first, then tweens them to the new.
  const [track, setTrack] = useState<Track>(() => ({ runId, q: quantiles, n, from: null, done: true, at: clock() }))
  if (track.runId !== runId) {
    const at = clock()
    const morph = motionOn && !heavy && hasData && track.n === n && Object.keys(track.q).length > 0 && at - track.at >= MORPH_MIN_GAP_MS
    setTrack({ runId, q: quantiles, n, from: morph ? track.q : null, done: !morph, at })
  } else if (track.done && track.q !== quantiles) {
    setTrack({ ...track, q: quantiles, n })
  }
  const morphRun = track.from != null
  const plan = useMemo(() => (track.from && !track.done ? { from: track.from, to: track.q } : null), [track])
  const figInput = useMemo<FanInput>(() => (plan ? { ...input, quantiles: plan.from } : input), [input, plan])

  const { ref, webgl, drawCount } = usePlotly(
    (gl) => (hasData && geometry ? buildFanFigure(figInput, { webgl: gl, tokens: readThemeTokens(), mode, ms, geometry, xRange, compact }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hasData, figInput, geometry, mode, themeVersion, ms, xRange, compact],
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

  // Draw in: the plot is revealed from left to right over --dur-draw. Skipped under reduced motion, in tests, for
  // very large figures and for a morph (same step count). `revealedFor` is the run whose draw in has finished.
  // motionOn already includes reduced motion and html[data-motion=off]; tests opt in to the draw in separately.
  const drawInOk = IS_TEST ? drawInEnabledInTest() && !reduced : motionOn
  const animate = drawInOk && !heavy && !morphRun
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

  // One tween at a time (morph or cross fade); the latest wins and unmount stops it.
  // The morph and the view swap fade keep separate slots: a fade must never cancel a running morph, whose end (done) would
  // then never fire and the fan would keep drawing the previous run's bands.
  const stopTween = useRef<(() => void) | null>(null)
  const stopFade = useRef<(() => void) | null>(null)
  useEffect(
    () => () => {
      stopTween.current?.()
      stopFade.current?.()
    },
    [],
  )

  // Morph: once the old bands are on screen, tween the band and median traces (y only) to the new run, and fade the
  // new paths in. At the end the figure is redrawn once with the real data.
  const armed = useRef<{ runId: string; base: number; started: boolean } | null>(null)
  useEffect(() => {
    if (!plan || !geometry) {
      armed.current = null
      return
    }
    const a = armed.current
    if (!a || a.runId !== runId) {
      armed.current = { runId, base: drawCount, started: false }
      return
    }
    if (a.started || drawCount <= a.base) return
    a.started = true
    const el = ref.current
    const g = geometry
    const idx = [...g.bandTraces.map((b) => b.trace), g.medianTrace]
    const P = plotlyIfLoaded()
    stopTween.current?.()
    if (!el || !P) {
      setTrack((t) => (t.runId === runId ? { ...t, done: true } : t))
      return
    }
    const fadePaths = g.pathTrace >= 0
    if (fadePaths) void Promise.resolve(P.restyle?.(el, { opacity: 0 }, [g.pathTrace])).catch(() => undefined)
    stopTween.current = runTween(
      MOTION.slow,
      'inOut',
      (e) => {
        const q = tweenQuantiles(plan.from, plan.to, e)
        const y = [...g.bandTraces.map((b) => q[b.key] ?? []), q.p50 ?? []]
        void Promise.resolve(P.restyle?.(el, { y }, idx)).catch(() => undefined)
        if (fadePaths) void Promise.resolve(P.restyle?.(el, { opacity: e }, [g.pathTrace])).catch(() => undefined)
      },
      () => setTrack((t) => (t.runId === runId ? { ...t, done: true } : t)),
    )
  }, [plan, geometry, drawCount, runId, ref])

  // View swap: the incoming layer fades in over --dur-base inside the same figure (opacity restyle only).
  const lastMode = useRef(mode)
  const fadeBase = useRef<number | null>(null)
  useEffect(() => {
    if (lastMode.current !== mode) {
      lastMode.current = mode
      fadeBase.current = motionOn && !heavy ? drawCount : null
      return
    }
    if (fadeBase.current == null || drawCount <= fadeBase.current || !geometry) return
    fadeBase.current = null
    const el = ref.current
    const P = plotlyIfLoaded()
    if (!el || !P) return
    const g = geometry
    const idx = mode === 'paths' ? (g.pathTrace >= 0 ? [g.pathTrace] : []) : [...g.bandTraces.map((b) => b.trace), g.medianTrace]
    if (idx.length === 0) return
    stopFade.current?.()
    void Promise.resolve(P.restyle?.(el, { opacity: 0 }, idx)).catch(() => undefined)
    stopFade.current = runTween(MOTION.base, 'out', (e) => {
      void Promise.resolve(P.restyle?.(el, { opacity: e }, idx)).catch(() => undefined)
    })
  }, [mode, drawCount, geometry, heavy, motionOn, ref])

  // The hovered path: the others dim to half opacity (one restyle when it starts or ends, never per move).
  const dimmed = hover?.path != null
  useEffect(() => {
    const el = ref.current
    if (!el || !geometry || geometry.pathTrace < 0 || drawCount === 0) return
    void Promise.resolve(plotlyIfLoaded()?.restyle?.(el, { opacity: dimmed ? 0.5 : 1 }, [geometry.pathTrace])).catch(() => undefined)
  }, [dimmed, drawCount, ref, geometry])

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

  const dragFrom = useRef<number | null>(null)
  const dragging = useRef(false)

  const pxOf = (e: PointerEvent<HTMLDivElement>) => {
    const r = box.current?.getBoundingClientRect()
    return r ? { px: e.clientX - r.left, py: e.clientY - r.top, b: { w: r.width, h: r.height } as Box } : null
  }

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    const g = geometry
    const p = pxOf(e)
    if (!g || !p || e.button !== 0) return
    if (!stepAtPx(g, p.b, p.px, p.py)) return
    dragFrom.current = p.px
    dragging.current = false
    try {
      box.current?.setPointerCapture?.(e.pointerId)
    } catch {
      /* not capturable: the drag still ends on pointer up inside the box */
    }
  }

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const g = geometry
    const p = pxOf(e)
    if (!g || !p) return
    const { px, py, b } = p
    if (dragFrom.current != null && Math.abs(px - dragFrom.current) > 4) {
      dragging.current = true
      zoom.setDrag({ x0: dragFrom.current, x1: px })
    }
    const hit = stepAtPx(g, b, px, py)
    if (!hit) {
      setHover(null)
      return
    }
    const path = mode === 'paths' ? pathNear(paths, hit.step, hit.price, g, b) : null
    setHover({ step: hit.step, path, x: px, y: py, source: 'pointer' })
  }

  const endDrag = (e: PointerEvent<HTMLDivElement>, apply: boolean) => {
    const g = geometry
    const from = dragFrom.current
    const was = dragging.current
    dragFrom.current = null
    dragging.current = false
    zoom.setDrag(null)
    try {
      box.current?.releasePointerCapture?.(e.pointerId)
    } catch {
      /* not captured */
    }
    const p = pxOf(e)
    if (!apply || !was || from == null || !g || !p) return
    const ib = innerBox(p.b, g.margin)
    const toT = (x: number) => g.xMin + (Math.min(ib.left + ib.w, Math.max(ib.left, x) ) - ib.left) / ib.w * (g.xMax - g.xMin)
    zoom.zoomTo(toT(from), toT(p.px))
  }

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (n === 0) return
    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      const centre = hover ? (ms[hover.step] ?? null) : null
      if (e.key === '+' || e.key === '=') {
        e.preventDefault()
        zoom.zoomBy(0.5, centre)
        return
      }
      if (e.key === '-' || e.key === '−' || e.key === '_') {
        e.preventDefault()
        zoom.zoomBy(2, centre)
        return
      }
      if (e.key === '0') {
        e.preventDefault()
        zoom.reset()
        return
      }
    }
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
  const m = g?.margin ?? FAN_MARGIN
  const b: Box = { w: size.w, h: size.h }
  const crossX = hover && g && size.w > 0 ? xToPx(g, b, g.ms[hover.step]) : null
  const medianV = hover ? quantiles.p50?.[hover.step] : undefined
  const medianY = hover && g && typeof medianV === 'number' && size.w > 0 ? yToPx(g, b, medianV) : null
  return (
    <div data-testid="sim-chart" className="min-w-0">
      <p data-testid="chart-readout" aria-live={hover?.source === 'pointer' ? 'off' : 'polite'} className={focused ? 'num mb-2 min-h-5 text-xs text-ink-2' : 'sr-only'}>
        {readout}
      </p>
      <p data-testid="zoom-announce" role="status" aria-live="polite" className="sr-only">
        {zoom.announcement}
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
        aria-label="Simulation chart. Use the left and right arrow keys to read values day by day, plus and minus to zoom, zero to reset."
        data-mode={mode}
        data-stale={stale || undefined}
        data-zoomed={xRange ? 'true' : undefined}
        className={`relative min-w-0 rounded-sm ${FOCUS}`}
        style={{ height, opacity: stale ? 0.6 : 1, transition: 'opacity var(--dur-base) var(--ease-out)', touchAction: 'pan-y' }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={(e) => endDrag(e, true)}
        onPointerCancel={(e) => endDrag(e, false)}
        onPointerLeave={() => setHover(null)}
        onDoubleClick={zoom.reset}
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
            transition: animate && revealed ? 'clip-path var(--dur-draw) var(--ease-out)' : 'none',
          }}
        />
        {zoom.drag && (
          <div
            aria-hidden="true"
            data-testid="zoom-rect"
            className="pointer-events-none absolute border border-accent bg-accent-soft"
            style={{ left: Math.min(zoom.drag.x0, zoom.drag.x1), width: Math.abs(zoom.drag.x1 - zoom.drag.x0), top: m.t, bottom: m.b }}
          />
        )}
        {hover && crossX != null && (
          <div aria-hidden="true" data-testid="chart-crosshair" className="pointer-events-none absolute inset-0 overflow-hidden">
            <div className="absolute border-0 border-l border-dotted border-line-strong" style={{ left: crossX, top: m.t, bottom: m.b }} />
            {pathPoints && (
              <svg className="absolute inset-0" width={size.w} height={size.h} data-testid="path-highlight">
                <polyline points={pathPoints} fill="none" strokeWidth={2} className="stroke-accent" />
              </svg>
            )}
            {medianY != null && <div className="absolute size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent" style={{ left: crossX, top: medianY }} />}
          </div>
        )}
        {xRange && (
          <button
            type="button"
            data-testid="reset-zoom"
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={zoom.reset}
            className={`absolute right-2 top-2 z-10 min-h-8 cursor-pointer rounded-md border border-line bg-surface px-3 text-xs font-medium text-ink-2 hover:bg-surface-2 [@media(pointer:coarse)]:min-h-11 ${FOCUS}`}
          >
            Reset zoom
          </button>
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
