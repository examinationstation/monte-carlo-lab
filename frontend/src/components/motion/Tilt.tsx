import { useRef, type CSSProperties, type HTMLAttributes, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { usePointerFx } from './useMotionEnabled'

/** Maximum tilt in degrees. */
export const TILT_MAX = 6

/** Rotation (deg) for a pointer at (px, py) inside a box, both 0..1. Never exceeds `max`. */
export function tiltAngles(px: number, py: number, max = TILT_MAX): { rx: number; ry: number } {
  const c = (v: number) => Math.min(1, Math.max(0, v))
  return { rx: (0.5 - c(py)) * 2 * max, ry: (c(px) - 0.5) * 2 * max }
}

export interface TiltProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  children: ReactNode
  /** Max degrees (default 6, never more). */
  max?: number
  style?: CSSProperties
}

/**
 * A div that tilts up to 6 degrees toward a mouse or pen pointer, with perspective. Inert on touch and under
 * reduced motion. The transform is written straight to the element inside an animation frame (no re-render).
 * It keeps the lift of `.lift` (translateY) so the two do not fight. Pass the card's own classes (`glass`, ...).
 */
export function Tilt({ children, max = TILT_MAX, className, style, onPointerMove, onPointerLeave, ...rest }: TiltProps) {
  const fx = usePointerFx()
  const ref = useRef<HTMLDivElement>(null)
  const raf = useRef(0)
  const limit = Math.min(TILT_MAX, Math.max(0, max))
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    onPointerMove?.(e)
    if (!fx || e.pointerType === 'touch') return
    const el = ref.current
    if (!el) return
    const { clientX, clientY } = e
    cancelAnimationFrame(raf.current)
    raf.current = requestAnimationFrame(() => {
      const r = el.getBoundingClientRect()
      if (!r.width || !r.height) return
      const { rx, ry } = tiltAngles((clientX - r.left) / r.width, (clientY - r.top) / r.height, limit)
      el.style.transform = `perspective(900px) translateY(-2px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`
    })
  }
  const leave = (e: ReactPointerEvent<HTMLDivElement>) => {
    onPointerLeave?.(e)
    cancelAnimationFrame(raf.current)
    if (ref.current) ref.current.style.transform = ''
  }
  return (
    <div
      ref={ref}
      className={className}
      style={fx ? { ...style, transition: 'transform 140ms ease-out, box-shadow 160ms ease, border-color 160ms ease' } : style}
      data-tilt={fx ? 'on' : 'off'}
      onPointerMove={move}
      onPointerLeave={leave}
      {...rest}
    >
      {children}
    </div>
  )
}
