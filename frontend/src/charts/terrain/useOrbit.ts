import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { useReducedMotion } from '../../components/hooks'
import { CAMERA_PRESETS } from '../plotTheme'
import { isHiddenForGl, setSceneCamera } from '../usePlotly'

/** Camera updates per second (the brief caps the orbit at 10 fps). */
export const ORBIT_FPS = 10
/** Rotation speed, degrees per second. */
export const ORBIT_DEG_PER_S = 8

export interface Eye {
  x: number
  y: number
  z: number
}

/** Rotate the camera eye about the vertical (z) axis by `rad`. The height and the distance from the axis are kept. */
export function rotateEye(eye: Eye, rad: number): Eye {
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  return { x: eye.x * c - eye.y * s, y: eye.x * s + eye.y * c, z: eye.z }
}

export interface OrbitGate {
  /** The user turned it off with the Pause button. */
  userPaused: boolean
  /** Pointer is over the chart. */
  hovering: boolean
  /** Pointer is down on the chart (dragging to rotate). */
  dragging: boolean
  /** The browser tab is hidden. */
  tabHidden: boolean
  /** prefers-reduced-motion. */
  reduced: boolean
}

/** True when the orbit must not move the camera. */
export function orbitBlocked(g: OrbitGate): boolean {
  return g.userPaused || g.hovering || g.dragging || g.tabHidden || g.reduced
}

type PlotEl = HTMLDivElement & {
  layout?: { scene?: { camera?: { eye?: Eye } & Record<string, unknown> } }
  _fullLayout?: { scene?: { _scene?: { getCamera?: () => { eye?: Eye } } } }
}

/** The camera the user sees now. A mouse drag moves the live scene camera but does not write it back to
 * `layout.scene.camera`, so reading only the layout would snap the view back when the orbit resumes. */
export function liveEye(el: PlotEl): Eye | undefined {
  try {
    const e = el._fullLayout?.scene?._scene?.getCamera?.()?.eye
    if (e && Number.isFinite(e.x) && Number.isFinite(e.y) && Number.isFinite(e.z)) return { x: e.x, y: e.y, z: e.z }
  } catch {
    /* fall back to the layout */
  }
  return el.layout?.scene?.camera?.eye
}

/**
 * Slowly orbits a gl3d scene's camera. It only ever calls `setSceneCamera` (Plotly's guarded relayout path) and
 * creates no WebGL context. Pauses while hovered, dragged, in a hidden tab or hidden view, and under reduced motion.
 * `playing` and `toggle` drive the visible Pause / Play button; spread `handlers` on an element around the chart.
 */
export function useAutoOrbit(plotRef: RefObject<HTMLDivElement | null>, enabled: boolean) {
  const reduced = useReducedMotion()
  const [playing, setPlaying] = useState(true)
  const gate = useRef<OrbitGate>({ userPaused: false, hovering: false, dragging: false, tabHidden: false, reduced })
  gate.current.userPaused = !playing
  gate.current.reduced = reduced
  const eye = useRef<Eye | null>(null)

  useEffect(() => {
    const vis = () => {
      gate.current.tabHidden = document.hidden
    }
    const up = () => {
      gate.current.dragging = false
    }
    vis()
    document.addEventListener('visibilitychange', vis)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      document.removeEventListener('visibilitychange', vis)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
  }, [])

  useEffect(() => {
    if (!enabled || reduced) return
    const step = ((ORBIT_DEG_PER_S * Math.PI) / 180) / ORBIT_FPS
    const id = window.setInterval(() => {
      if (orbitBlocked(gate.current)) {
        eye.current = null // re-read the camera after a pause: the user may have rotated it
        return
      }
      const el = plotRef.current as PlotEl | null
      if (!el || isHiddenForGl(el) || !el._fullLayout?.scene) return // not drawn, hidden view, or the 2D fallback
      const cam = el.layout?.scene?.camera
      const cur = eye.current ?? liveEye(el) ?? CAMERA_PRESETS.iso.eye
      const next = rotateEye(cur, step)
      eye.current = next
      setSceneCamera(el, { ...CAMERA_PRESETS.iso, ...(cam ?? {}), eye: next })
    }, 1000 / ORBIT_FPS)
    return () => window.clearInterval(id)
  }, [enabled, reduced, plotRef])

  const toggle = useCallback(() => setPlaying((p) => !p), [])
  const handlers = {
    onPointerEnter: () => {
      gate.current.hovering = true
    },
    onPointerLeave: () => {
      gate.current.hovering = false
    },
    onPointerDown: () => {
      gate.current.dragging = true
    },
  }
  return { playing, toggle, handlers, reduced }
}
