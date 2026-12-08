import { useRef, type CSSProperties, type HTMLAttributes, type PointerEvent, type ReactNode } from 'react'
import { usePointerFx } from './useMotionEnabled'

/** Maximum tilt in degrees. Wave 12 revives the effect, subtle: never more than 4 degrees. */
export const TILT_MAX = 4

/** Rotation (deg) for a pointer at (px, py) inside a box, both 0..1. Never exceeds `max`. */
export function tiltAngles(px: number, py: number, max = TILT_MAX): { rx: number; ry: number } {
  const c = (v: number) => Math.min(1, Math.max(0, v))
  return { rx: (0.5 - c(py)) * 2 * max, ry: (c(px) - 0.5) * 2 * max }
}

export interface TiltProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  children: ReactNode
  /** Degrees at the corners, capped at TILT_MAX. */
  max?: number
  style?: CSSProperties
}

/**
 * Tilts toward the pointer by at most 4 degrees. Fine pointer only and never under reduced motion (`usePointerFx`);
 * otherwise a plain div with `data-tilt="off"`. The transform is removed again when the pointer leaves, so nothing is
 * left behind that would trap position: fixed descendants. Use on the intro hero, the Home cards and nowhere else.
 */
export function Tilt({ children, max = TILT_MAX, className, style, onPointerMove, onPointerLeave, ...rest }: TiltProps) {
  const fx = usePointerFx()
  const ref = useRef<HTMLDivElement>(null)
  const limit = Math.min(TILT_MAX, Math.max(0, max))
  const move = (e: PointerEvent<HTMLDivElement>) => {
    onPointerMove?.(e)
    const el = ref.current
    if (!fx || !el || e.pointerType === 'touch') return
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height) return
    const { rx, ry } = tiltAngles((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, limit)
    el.style.transform = `perspective(900px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`
  }
  const leave = (e: PointerEvent<HTMLDivElement>) => {
    onPointerLeave?.(e)
    if (ref.current) ref.current.style.transform = ''
  }
  return (
    <div
      ref={ref}
      className={className}
      style={fx ? { transition: 'transform 180ms ease-out', ...style } : style}
      data-tilt={fx ? 'on' : 'off'}
      onPointerMove={fx ? move : onPointerMove}
      onPointerLeave={fx ? leave : onPointerLeave}
      {...rest}
    >
      {children}
    </div>
  )
}
