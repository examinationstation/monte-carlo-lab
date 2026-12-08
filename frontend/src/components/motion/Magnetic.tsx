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
 * Pulls the element toward the pointer by at most `max` px (6 by default) while the pointer is over it, and lets go on
 * leave. Does nothing when `enabled` is false (pass `usePointerFx()`). Fine pointers only, never under reduced motion.
 */
export function useMagnetic(ref?: RefObject<HTMLElement | null>, enabled = true, max = MAGNETIC_MAX): void {
  useEffect(() => {
    const el = ref?.current
    if (!el || !enabled) return
    const cap = Math.min(MAGNETIC_MAX, Math.max(0, max))
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      const r = el.getBoundingClientRect()
      const { x, y } = magneticOffset(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), r.width, r.height, cap)
      el.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`
    }
    const leave = () => {
      el.style.transform = ''
    }
    el.style.transition = 'transform 160ms ease-out'
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerleave', leave)
    return () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerleave', leave)
      el.style.transform = ''
      el.style.transition = ''
    }
  }, [ref, enabled, max])
}

function MagneticFx({ children, max, className }: { children: ReactNode; max?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  useMagnetic(ref, true, max)
  return (
    <span ref={ref} data-magnetic="on" className={`inline-flex ${className ?? ''}`.trim()}>
      {children}
    </span>
  )
}

/**
 * Wraps ONE primary call to action. With a fine pointer and motion allowed it pulls toward the pointer (6 px at most);
 * otherwise it renders its children untouched, with no wrapper element.
 */
export function Magnetic({ children, max, className }: { children: ReactNode; max?: number; className?: string }) {
  const fx = usePointerFx()
  if (!fx) return <>{children}</>
  return <MagneticFx max={max} className={className}>{children}</MagneticFx>
}
