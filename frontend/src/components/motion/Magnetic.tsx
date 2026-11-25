import { useEffect, useRef, type ReactNode, type RefObject } from 'react'
import { usePointerFx } from './useMotionEnabled'

/** Maximum pull in px. */
export const MAGNETIC_MAX = 6

/** Offset (px) toward a pointer at (dx, dy) from the box centre; its length never exceeds `max`. */
export function magneticOffset(dx: number, dy: number, w: number, h: number, max = MAGNETIC_MAX): { x: number; y: number } {
  if (!w || !h) return { x: 0, y: 0 }
  const nx = Math.max(-1, Math.min(1, dx / (w / 2)))
  const ny = Math.max(-1, Math.min(1, dy / (h / 2)))
  const len = Math.hypot(nx, ny)
  const k = len > 1 ? 1 / len : 1
  return { x: nx * k * max, y: ny * k * max }
}

/**
 * Pulls the element toward the mouse by at most 6 px while it hovers it (uses the `translate` property, so it
 * never fights a transform). Does nothing for touch or reduced motion. Used by primary Buttons.
 */
export function useMagnetic(ref: RefObject<HTMLElement | null>, enabled = true, max = MAGNETIC_MAX): void {
  const fx = usePointerFx()
  const on = fx && enabled
  useEffect(() => {
    const el = ref.current
    if (!el || !on) return
    let raf = 0
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      const { clientX, clientY } = e
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect()
        const o = magneticOffset(clientX - (r.left + r.width / 2), clientY - (r.top + r.height / 2), r.width, r.height, max)
        el.style.translate = `${o.x.toFixed(1)}px ${o.y.toFixed(1)}px`
      })
    }
    const leave = () => {
      cancelAnimationFrame(raf)
      el.style.translate = ''
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerleave', leave)
    return () => {
      cancelAnimationFrame(raf)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerleave', leave)
      el.style.translate = ''
    }
  }, [ref, on, max])
}

/** Wrapper form of `useMagnetic` for any inline element: `<Magnetic><a ...>Go</a></Magnetic>`. */
export function Magnetic({ children, max = MAGNETIC_MAX, className = '' }: { children: ReactNode; max?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  useMagnetic(ref, true, Math.min(MAGNETIC_MAX, max))
  return (
    <span ref={ref} className={`inline-flex ${className}`} data-magnetic="">
      {children}
    </span>
  )
}
