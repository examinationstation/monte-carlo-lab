import type { ReactNode, RefObject } from 'react'

/** Inert since Wave 13: does nothing. Deleted in 13c. */
export function useMagnetic(_ref?: RefObject<HTMLElement | null>, _enabled = true, _max?: number): void {}

/** Inert since Wave 13 (no pointer following effects): renders its children untouched, with no wrapper element. */
export function Magnetic({ children }: { children: ReactNode; max?: number; className?: string }) {
  return <>{children}</>
}
