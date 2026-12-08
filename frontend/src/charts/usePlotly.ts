import { useEffect, useRef, useState, type RefObject } from 'react'

/** The loaded Plotly module (the dist-min bundle is a lazy chunk, never in the entry bundle). */
export type PlotlyApi = typeof import('plotly.js-dist-min').default

let plotlyLoaded: PlotlyApi | null = null
let plotlyPromise: Promise<PlotlyApi> | null = null

/** Plotly methods that read `gd._fullLayout` and throw ("reading '_guiEditing'") on a div that was purged or never drawn. */
const LIVE_METHODS = ['relayout', 'restyle', 'update', 'redraw', 'extendTraces', 'prependTraces', 'addTraces', 'deleteTraces', 'moveTraces', 'animate']

/**
 * Wraps Plotly so every call that needs a drawn plot quietly does nothing when the element has no live plot
 * (never drawn, purged, or released while its view is hidden). Real browsers only: jsdom mocks have no _fullLayout.
 * `react` and `purge` are untouched; `Plots.resize` is guarded the same way.
 */
function guardLive(api: PlotlyApi): PlotlyApi {
  const live = (el: unknown) => !!el && !!(el as { _fullLayout?: unknown })._fullLayout
  return new Proxy(api, {
    get(target, prop, recv) {
      const v = Reflect.get(target, prop, recv)
      if (typeof prop === 'string' && LIVE_METHODS.includes(prop) && typeof v === 'function') {
        return (el: unknown, ...rest: unknown[]) => (hasLayout() && !live(el) ? Promise.resolve(el) : (v as (...a: unknown[]) => unknown).call(target, el, ...rest))
      }
      if (prop === 'Plots' && v && typeof (v as { resize?: unknown }).resize === 'function') {
        return new Proxy(v as object, {
          get(t, k, r) {
            const f = Reflect.get(t, k, r)
            if (k === 'resize' && typeof f === 'function') return (el: unknown) => (hasLayout() && !live(el) ? Promise.resolve(el) : (f as (e: unknown) => unknown).call(t, el))
            return f
          },
        })
      }
      return v
    },
  }) as PlotlyApi
}

/** Loads plotly.js once (cached dynamic import). Safe to call from anywhere, any number of times. */
export function loadPlotly(): Promise<PlotlyApi> {
  if (!plotlyPromise) {
    plotlyPromise = import('plotly.js-dist-min')
      .then((m) => {
        const api = ((m as { default?: PlotlyApi }).default ?? (m as unknown as PlotlyApi)) as PlotlyApi
        plotlyLoaded = guardLive(api)
        return plotlyLoaded
      })
      .catch((e) => {
        plotlyPromise = null // allow a retry after a failed chunk fetch
        throw e
      })
  }
  return plotlyPromise
}

/** Plotly if the chunk has already loaded, else null (synchronous, for event handlers). */
export function plotlyIfLoaded(): PlotlyApi | null {
  return plotlyLoaded
}

/** Starts loading plotly in browser idle time so the first chart does not wait for the chunk. */
export function prefetchPlotly(): void {
  if (typeof window === 'undefined' || plotlyPromise) return
  const run = () => void loadPlotly().catch(() => undefined)
  const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback
  if (typeof ric === 'function') ric(run, { timeout: 2000 })
  else window.setTimeout(run, 200)
}

// Prefetch after first paint. Under vitest the (mocked) module is loaded eagerly at import time instead,
// so the first render in a test file draws synchronously like every later one.
if (typeof window !== 'undefined') {
  if (import.meta.env.MODE === 'test') void loadPlotly().catch(() => undefined)
  else if (document.readyState === 'complete') prefetchPlotly()
  else window.addEventListener('load', prefetchPlotly, { once: true })
}

/** True once plotly.js has loaded (triggers the load if nobody has). Charts show a skeleton until then. */
export function usePlotlyReady(): boolean {
  const [ready, setReady] = useState<boolean>(() => plotlyLoaded !== null)
  useEffect(() => {
    if (ready) return
    let alive = true
    loadPlotly().then(
      () => alive && setReady(true),
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [ready])
  return ready
}

export interface PlotSpec {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any[]
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  layout: any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  config?: any
}

/** Privacy-safe defaults: never offer Chart Studio upload, no logo link. Always applied last. */
export const PLOT_CONFIG = {
  responsive: false,
  displaylogo: false,
  displayModeBar: 'hover',
  showSendToCloud: false,
  showEditInChartStudio: false,
  // Wave 13: the modebar (shown on hover) keeps only download PNG and reset axes; full screen is the chart card's own button.
  // The 3D camera reset buttons stay until the last gl3d chart is gone (13c).
  modeBarButtonsToRemove: [
    'sendDataToCloud', 'editInChartStudio', 'zoom2d', 'pan2d', 'select2d', 'lasso2d', 'zoomIn2d', 'zoomOut2d', 'autoScale2d',
    'hoverClosestCartesian', 'hoverCompareCartesian', 'toggleSpikelines', 'zoom3d', 'pan3d', 'orbitRotation', 'tableRotation', 'hoverClosest3d',
  ],
} as const

/** Merge caller config under the privacy defaults (callers cannot re-enable cloud upload). */
export function plotConfig(extra?: Record<string, unknown>) {
  return { ...extra, ...PLOT_CONFIG, modeBarButtonsToRemove: [...PLOT_CONFIG.modeBarButtonsToRemove] }
}

/** Move a gl3d scene's camera (Plotly `scene.camera`); no-op until plotly has loaded and the plot exists. */
export function setSceneCamera(el: HTMLElement | null, camera: unknown, scene = 'scene'): void {
  const P = plotlyIfLoaded()
  if (!el || !P) return
  void Promise.resolve(P.relayout(el, { [`${scene}.camera`]: camera })).catch(() => undefined)
}

/**
 * Plotly's gl3d scene restarts itself after a WebGL context loss with a requestAnimationFrame loop that reads
 * scene.glplot.gl. If the plot is purged while that loop runs, glplot is null and the page throws
 * "Cannot read properties of null (reading 'gl')". We handle context loss ourselves (fall back to SVG), so
 * switch Plotly's recovery off for every scene of this plot before it can start.
 */
export function disarmGlRecovery(el: HTMLElement | null): void {
  const fl = (el as (HTMLElement & { _fullLayout?: Record<string, unknown> }) | null)?._fullLayout
  if (!fl) return
  for (const k of Object.keys(fl)) {
    if (!/^scene\d*$/.test(k)) continue
    const scene = (fl[k] as { _scene?: { recoverContext?: () => void } } | undefined)?._scene
    if (scene) scene.recoverContext = () => undefined
  }
}

/** Purge without ever throwing (a gl scene may already be torn down). */
export function safePurge(P: PlotlyApi, el: HTMLElement): void {
  try {
    disarmGlRecovery(el)
    P.purge(el)
  } catch {
    /* already gone */
  }
}

/** Real layout exists (false in jsdom, where every box is 0x0 and nothing may be deferred). */
function hasLayout(): boolean {
  return typeof navigator === 'undefined' || !/jsdom/i.test(navigator.userAgent)
}

/** Hidden (display:none view), detached or 0x0: Plotly must not size a gl canvas against it. */
/** Retries of a lost or failed gl draw before falling back to SVG. */
export const GL_MAX_RETRIES = 3
/** Losses inside this window count towards GL_MAX_RETRIES. */
export const GL_LOSS_WINDOW_MS = 10_000

export function isHiddenForGl(el: HTMLElement): boolean {
  return hasLayout() && (!el.isConnected || el.getClientRects().length === 0 || el.offsetWidth === 0 || el.offsetHeight === 0)
}

const GL_TYPES = /^(scatter3d|surface|mesh3d|cone|streamtube|isosurface|volume|scattergl|heatmapgl|pointcloud|splom)$/

/** True when the figure needs a WebGL context. */
export function specNeedsGl(spec: PlotSpec): boolean {
  return Array.isArray(spec.data) && spec.data.some((d) => d && GL_TYPES.test(String(d.type)))
}

/** True when WebGL can be created in this browser. */
export function detectWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas')
    const gl = (canvas.getContext('webgl2') || canvas.getContext('webgl')) as WebGLRenderingContext | null
    // Free the probe context at once: browsers keep only ~16 live contexts, and every one counts.
    gl?.getExtension?.('WEBGL_lose_context')?.loseContext?.()
    return !!gl
  } catch {
    return false
  }
}

export interface UsePlotly {
  ref: RefObject<HTMLDivElement | null>
  /** false => caller should use 'scatter' instead of 'scattergl' and show a banner */
  webgl: boolean
  /** Number of completed draws. Effects that touch the live plot (restyle, relayout, .on) depend on it. */
  drawCount: number
}

/**
 * Renders a Plotly figure into `ref` with Plotly.react (no react-plotly.js).
 * `build(webgl)` returns the figure, or null to render nothing (the plot is purged).
 * Re-renders whenever `deps` or the webgl flag change. Handles resize, WebGL loss and cleanup.
 */
export function usePlotly(
  build: (webgl: boolean) => PlotSpec | null,
  deps: readonly unknown[],
): UsePlotly {
  const ref = useRef<HTMLDivElement | null>(null)
  const [webgl, setWebgl] = useState<boolean>(() => detectWebGL())
  const webglRef = useRef(webgl)
  webglRef.current = webgl
  /** The figure on screen holds a WebGL context (released when its view is hidden). */
  const glActive = useRef(false)
  /** Timestamps of recent context losses / failed gl draws (a sliding window, so thrashing is detected). */
  const glLosses = useRef<number[]>([])
  /** Record a loss; true while we are still allowed to retry GL. */
  const mayRetryGl = () => {
    const now = Date.now()
    glLosses.current = [...glLosses.current.filter((t) => now - t < GL_LOSS_WINDOW_MS), now]
    return glLosses.current.length <= GL_MAX_RETRIES
  }
  const drawn = useRef(false)
  const [drawCount, setDrawCount] = useState(0)
  /** A gl figure waited for its box to become visible; the resize observer bumps this to draw it. */
  const deferred = useRef(false)
  const [visibleTick, setVisibleTick] = useState(0)
  /** Set on unmount: no draw, resize or purge-race may touch the element afterwards. */
  const disposed = useRef(false)
  /** Number of Plotly.react calls still running (gl scenes initialise asynchronously). */
  const inflight = useRef(0)
  /** Draws still running; purge waits for all of them so it never races a gl scene that is initialising. */
  const pending = useRef(new Set<Promise<unknown>>())
  const settled = () => Promise.allSettled([...pending.current])
  const buildRef = useRef(build)
  buildRef.current = build

  /** Throw the current gl figure away and draw it again on the next visible size (fresh context). */
  const retryGl = () => {
    const el = ref.current
    const P = plotlyIfLoaded()
    drawn.current = false
    glActive.current = false
    deferred.current = true
    void settled().then(() => {
      if (disposed.current || !el) return
      if (P) safePurge(P, el)
      setTimeout(() => !disposed.current && setVisibleTick((n) => n + 1), 250)
    })
  }

  useEffect(() => {
    const el = ref.current
    if (!el) return
    disposed.current = false // (StrictMode re-runs effects after running the unmount cleanup)
    const spec = buildRef.current(webgl)
    if (!spec) {
      if (drawn.current) {
        const P0 = plotlyIfLoaded()
        drawn.current = false
        // wait for an in-flight draw so purge never races a gl scene that is still initialising
        void settled().then(() => {
          if (!disposed.current && !drawn.current && P0) safePurge(P0, el)
        })
      }
      return
    }
    let cancelled = false
    const draw = (P: PlotlyApi) => {
      if (cancelled || disposed.current) return
      if (specNeedsGl(spec) && isHiddenForGl(el)) {
        deferred.current = true // drawn when the resize observer sees a real size
        return
      }
      deferred.current = false
      drawn.current = true
      glActive.current = specNeedsGl(spec)
      const run = new Promise<unknown>((res) => res(P.react(el, spec.data, spec.layout, plotConfig(spec.config))))
      pending.current.add(run)
      inflight.current += 1
      const done = () => {
        pending.current.delete(run)
        inflight.current -= 1
      }
      void run.then(
        () => {
          done()
          if (!disposed.current) disarmGlRecovery(el)
          if (!cancelled && !disposed.current) setDrawCount((c) => c + 1)
        },
        () => {
          done()
          // A failed GL draw on a visible element: retry GL a couple of times (the browser may just have been at its
          // context limit), and only then fall back to SVG.
          if (disposed.current) return
          if (glActive.current && mayRetryGl()) retryGl()
          else setWebgl((w) => (w ? false : w))
        },
      )
    }
    const P = plotlyIfLoaded()
    if (P) draw(P)
    else void loadPlotly().then(draw, () => undefined)
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [webgl, visibleTick, ...deps])

  // Resize + WebGL-loss listeners + unmount cleanup (attached once).
  useEffect(() => {
    const el = ref.current
    if (!el) return
    disposed.current = false
    let raf = 0
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            cancelAnimationFrame(raf)
            raf = requestAnimationFrame(() => {
              const live = el as HTMLElement & { _fullLayout?: unknown }
              if (disposed.current) return
              if (isHiddenForGl(el)) {
                // A hidden view must not hold a WebGL context (browsers cap them at ~16 and drop the oldest):
                // release it now, the next visible size redraws.
                if (glActive.current && drawn.current) {
                  const P = plotlyIfLoaded()
                  drawn.current = false
                  glActive.current = false
                  deferred.current = true
                  void settled().then(() => {
                    if (disposed.current || !P) return
                    if (isHiddenForGl(el)) safePurge(P, el)
                    else setVisibleTick((n) => n + 1)
                  })
                }
                return
              }
              if (deferred.current) {
                if (!webglRef.current) setWebgl(detectWebGL()) // a fresh visible draw may have WebGL again
                setVisibleTick((n) => n + 1)
                return
              }
              if (!drawn.current || inflight.current > 0 || !el.isConnected || !live._fullLayout) return
              void Promise.resolve(plotlyIfLoaded()?.Plots.resize(el)).catch(() => undefined)
            })
          })
        : null
    ro?.observe(el)
    const onLost = () => {
      // The browser dropped our context (usually the ~16 live-context cap). Not permanent: redraw with a new context,
      // and only fall back to SVG when repeated fresh draws keep losing it.
      disarmGlRecovery(el)
      if (disposed.current || !glActive.current) return
      if (mayRetryGl()) retryGl()
      else setWebgl(false)
    }
    el.addEventListener('webglcontextlost', onLost, true)
    return () => {
      disposed.current = true
      cancelAnimationFrame(raf)
      ro?.disconnect()
      el.removeEventListener('webglcontextlost', onLost, true)
      const P = plotlyIfLoaded()
      drawn.current = false
      if (P) {
        // Purge now when nothing is drawing; otherwise right after the in-flight draw settles.
        if (inflight.current === 0) safePurge(P, el)
        else void settled().then(() => disposed.current && safePurge(P, el))
      }
    }
  }, [])

  return { ref, webgl, drawCount }
}

