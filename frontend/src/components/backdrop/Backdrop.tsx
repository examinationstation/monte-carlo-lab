import { useEffect, useRef } from 'react'
import { useUiStore } from '../../state/uiStore'
import type { ViewGroup } from '../../views/meta'
import { useReducedMotion } from '../hooks'
import { pointerState } from '../motion/pointer'
import { scrollState, subscribeScroll } from '../motion/scroll'
import { BackdropEngine, MAX_FPS } from './engine'
import { paletteForGroup } from './hues'

/**
 * The one full-viewport decorative canvas behind the app (2D context only, never WebGL).
 * One dim gradient glow + a very sparse starfield (dark theme only) in the hue of the current nav `group`, easing between groups.
 *  - at most 30 fps, device pixel ratio capped at 1.5
 *  - paused while the tab is hidden
 *  - under reduced motion: ONE static frame (redrawn only on resize / group / theme change)
 *  - where the canvas has no 2D context (jsdom) it renders nothing and never throws
 */
export function Backdrop({ group }: { group: ViewGroup }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const reduced = useReducedMotion()
  const theme = useUiStore((s) => s.theme)
  const engine = useRef<BackdropEngine | null>(null)
  const want = useRef({ group, light: theme === 'light' })
  want.current = { group, light: theme === 'light' }
  const redraw = useRef<() => void>(() => undefined)
  /** What the static frame on screen was drawn for (so a mount does not draw it twice). */
  const drawnFor = useRef('')

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    let ctx: CanvasRenderingContext2D | null = null
    try {
      ctx = canvas.getContext('2d')
    } catch {
      ctx = null
    }
    if (!ctx || typeof ctx.clearRect !== 'function' || typeof ctx.createRadialGradient !== 'function') return
    const eng = new BackdropEngine(canvas, ctx)
    engine.current = eng
    eng.setTarget(paletteForGroup(want.current.group), want.current.light, true)
    drawnFor.current = `${want.current.group}|${want.current.light}|${reduced}`
    let raf = 0
    let last = 0
    let t0 = 0
    let dead = false
    const size = () => eng.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio)
    const inputs = () => ({ scrollY: scrollState.y, px: pointerState.nx, py: pointerState.ny })
    const stop = () => {
      if (raf) cancelAnimationFrame(raf)
      raf = 0
    }
    const drawOnce = () => {
      if (dead) return
      try {
        eng.frame(0.5 * 60, 0, inputs()) // a fixed, pleasant moment of the animation
      } catch {
        dead = true
      }
    }
    const loop = (now: number) => {
      raf = 0
      if (dead || document.hidden) return
      raf = requestAnimationFrame(loop)
      if (now - last < 1000 / MAX_FPS - 1) return
      const dt = last ? (now - last) / 1000 : 0
      last = now
      if (!t0) t0 = now
      try {
        eng.frame((now - t0) / 1000, dt, inputs())
      } catch {
        dead = true
        stop()
      }
    }
    const start = () => {
      if (reduced || dead || raf || document.hidden) return
      last = 0
      raf = requestAnimationFrame(loop)
    }
    redraw.current = () => {
      if (reduced) drawOnce()
    }
    size()
    const onResize = () => {
      size()
      if (reduced) drawOnce()
    }
    const onVis = () => {
      if (document.hidden) stop()
      else start()
    }
    window.addEventListener('resize', onResize)
    document.addEventListener('visibilitychange', onVis)
    const unsub = reduced ? () => undefined : subscribeScroll(() => undefined) // keeps scrollState fresh
    if (reduced) drawOnce()
    else start()
    return () => {
      dead = true
      stop()
      unsub()
      window.removeEventListener('resize', onResize)
      document.removeEventListener('visibilitychange', onVis)
      redraw.current = () => undefined
      engine.current = null
    }
  }, [reduced])

  useEffect(() => {
    engine.current?.setTarget(paletteForGroup(group), theme === 'light', reduced)
    const key = `${group}|${theme === 'light'}|${reduced}`
    if (key !== drawnFor.current) {
      drawnFor.current = key
      redraw.current()
    }
  }, [group, theme, reduced])

  return <canvas ref={ref} aria-hidden="true" data-testid="backdrop" data-motion={reduced ? 'static' : 'animated'} className="pointer-events-none fixed inset-0 -z-10 size-full" />
}
