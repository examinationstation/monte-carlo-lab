import { useReducedMotion } from '../hooks'

/** Scroll reveals need IntersectionObserver; without it (or under reduced motion) content just renders. */
export function useRevealEnabled(): boolean {
  const reduced = useReducedMotion()
  return !reduced && typeof window !== 'undefined' && typeof window.IntersectionObserver !== 'undefined'
}
