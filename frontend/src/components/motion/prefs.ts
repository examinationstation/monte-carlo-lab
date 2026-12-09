import { IS_TEST, useReducedMotion } from '../hooks'

let motionInTest = false

/** Tests only: let motion run although MODE is "test" (it is off there so final states are asserted at once). */
export function setMotionInTest(on: boolean): void {
  motionInTest = on
}

function motionAttrOff(): boolean {
  return typeof document !== 'undefined' && document.documentElement.getAttribute('data-motion') === 'off'
}

/**
 * The one switch for JS motion. `reduced` follows prefers-reduced-motion. `enabled` is false under reduced motion,
 * in tests (unless setMotionInTest(true)) and when html[data-motion="off"] is set. When `enabled` is false, every
 * component shows its final state at once and starts no timers.
 */
export function useMotionPrefs(): { reduced: boolean; enabled: boolean } {
  const reduced = useReducedMotion()
  const enabled = !reduced && !(IS_TEST && !motionInTest) && !motionAttrOff()
  return { reduced, enabled }
}

/** The same decision outside React (for imperative code such as view transitions). */
export function motionEnabledNow(): boolean {
  if (typeof window === 'undefined') return false
  if (IS_TEST && !motionInTest) return false
  if (motionAttrOff()) return false
  if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false
  return true
}
