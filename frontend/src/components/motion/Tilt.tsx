import type { CSSProperties, HTMLAttributes, ReactNode } from 'react'

/** Maximum tilt in degrees (kept for compatibility; Wave 11 removed the tilt effect). */
export const TILT_MAX = 6

/** Rotation (deg) for a pointer at (px, py) inside a box, both 0..1. Never exceeds `max`. Pure helper, no longer used by `Tilt`. */
export function tiltAngles(px: number, py: number, max = TILT_MAX): { rx: number; ry: number } {
  const c = (v: number) => Math.min(1, Math.max(0, v))
  return { rx: (0.5 - c(py)) * 2 * max, ry: (c(px) - 0.5) * 2 * max }
}

export interface TiltProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  children: ReactNode
  /** Ignored since Wave 11. */
  max?: number
  style?: CSSProperties
}

/**
 * Wave 11: a plain pass-through div. The tilt toward the pointer is gone (calmer motion); the component and its props
 * stay so older callers still compile. `data-tilt` is always "off".
 */
export function Tilt({ children, max: _max, className, style, ...rest }: TiltProps) {
  void _max
  return (
    <div className={className} style={style} data-tilt="off" {...rest}>
      {children}
    </div>
  )
}
