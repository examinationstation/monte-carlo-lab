import type { ReactNode, RefObject } from 'react'

/** Maximum pull in px (kept for compatibility; Wave 11 removed the magnetic pull). */
export const MAGNETIC_MAX = 6

/** Offset (px) toward a pointer at (dx, dy) from the box centre; its length never exceeds `max`. Pure helper, no longer used. */
export function magneticOffset(dx: number, dy: number, w: number, h: number, max = MAGNETIC_MAX): { x: number; y: number } {
  if (!w || !h) return { x: 0, y: 0 }
  const nx = Math.max(-1, Math.min(1, dx / (w / 2)))
  const ny = Math.max(-1, Math.min(1, dy / (h / 2)))
  const len = Math.hypot(nx, ny)
  const k = len > 1 ? 1 / len : 1
  return { x: nx * k * max, y: ny * k * max }
}

/** Wave 11: a no-op (the magnetic pull is gone). Kept so older callers compile. */
export function useMagnetic(_ref?: RefObject<HTMLElement | null>, _enabled = true, _max = MAGNETIC_MAX): void {
  void _ref
  void _enabled
  void _max
}

/** Wave 11: a pass-through that renders its children untouched (there is no magnetic pull any more). */
export function Magnetic({ children }: { children: ReactNode; max?: number; className?: string }) {
  return <>{children}</>
}
