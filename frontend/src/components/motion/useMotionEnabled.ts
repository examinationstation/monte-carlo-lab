import { useMediaQuery, useReducedMotion } from '../hooks'

/** True when the viewport can hover with a fine pointer (tilt / magnetic are pointer-only). */
export function useFinePointer(): boolean {
  // jsdom has no matchMedia: the query hook returns false there, which keeps pointer effects off in tests.
  return useMediaQuery('(hover: hover) and (pointer: fine)')
}

/** Pointer effects (tilt, magnetic) run only for a fine pointer and never under reduced motion. */
export function usePointerFx(): boolean {
  const reduced = useReducedMotion()
  const fine = useFinePointer()
  return fine && !reduced
}

/** Scroll reveals need IntersectionObserver; without it (or under reduced motion) content just renders. */
export function useRevealEnabled(): boolean {
  const reduced = useReducedMotion()
  return !reduced && typeof window !== 'undefined' && typeof window.IntersectionObserver !== 'undefined'
}
