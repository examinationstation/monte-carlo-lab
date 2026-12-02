import { useCallback, type PointerEvent as ReactPointerEvent } from 'react'

/**
 * Wave 11: the click ripple is gone. The hook stays (and returns a stable no-op `onPointerDown` handler) so older
 * callers compile.
 */
export function useRipple() {
  return useCallback((e: ReactPointerEvent<HTMLElement>) => void e, [])
}
