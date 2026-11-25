import { useEffect, useRef, useState, type RefObject } from 'react'

/** The loaded Plotly module (the dist-min bundle is a lazy chunk, never in the entry bundle). */
export type PlotlyApi = typeof import('plotly.js-dist-min').default

let plotlyLoaded: PlotlyApi | null = null
let plotlyPromise: Promise<PlotlyApi> | null = null

/** Loads plotly.js once (cached dynamic import). Safe to call from anywhere, any number of times. */
export function loadPlotly(): Promise<PlotlyApi> {
  if (!plotlyPromise) {
    plotlyPromise = import('plotly.js-dist-min')
      .then((m) => {
        const api = ((m as { default?: PlotlyApi }).default ?? (m as unknown as PlotlyApi)) as PlotlyApi
        plotlyLoaded = api
        return api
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
  modeBarButtonsToRemove: ['sendDataToCloud', 'editInChartStudio', 'toImage', 'lasso2d', 'select2d'],
} as const

/** Merge caller config under the privacy defaults (callers cannot re-enable cloud upload). */
export function plotConfig(extra?: Record<string, unknown>) {
  return { ...extra, ...PLOT_CONFIG, modeBarButtonsToRemove: [...PLOT_CONFIG.modeBarButtonsToRemove] }
}

/** True when a WebGL context can be created in this browser. */
export function detectWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas')
    return !!(canvas.getContext('webgl2') || canvas.getContext('webgl'))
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
  const drawn = useRef(false)
  const [drawCount, setDrawCount] = useState(0)
  /** Set on unmount: no draw, resize or purge-race may touch the element afterwards. */
  const disposed = useRef(false)
  /** Number of Plotly.react calls still running (gl scenes initialise asynchronously). */
  const inflight = useRef(0)
  /** Draws still running; purge waits for all of them so it never races a gl scene that is initialising. */
  const pending = useRef(new Set<Promise<unknown>>())
  const settled = () => Promise.allSettled([...pending.current])
  const buildRef = useRef(build)
  buildRef.current = build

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
          if (!disposed.current && !drawn.current && P0) P0.purge(el)
        })
      }
      return
    }
    let cancelled = false
    const draw = (P: PlotlyApi) => {
      if (cancelled || disposed.current) return
      drawn.current = true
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
          if (!cancelled && !disposed.current) setDrawCount((c) => c + 1)
        },
        () => {
          done()
          // A failed GL render (e.g. context creation) falls back to SVG once.
          if (!disposed.current) setWebgl((w) => (w ? false : w))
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
  }, [webgl, ...deps])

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
              if (disposed.current || !drawn.current || inflight.current > 0 || !el.isConnected || !live._fullLayout) return
              void Promise.resolve(plotlyIfLoaded()?.Plots.resize(el)).catch(() => undefined)
            })
          })
        : null
    ro?.observe(el)
    const onLost = () => setWebgl(false)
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
        if (inflight.current === 0) P.purge(el)
        else void settled().then(() => disposed.current && P.purge(el))
      }
    }
  }, [])

  return { ref, webgl, drawCount }
}

