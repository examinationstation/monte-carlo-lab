import { useCallback, useEffect, useRef, useState } from 'react'

/** matchMedia as state. False where matchMedia does not exist (jsdom, SSR). */
export function useMediaQuery(query: string): boolean {
  const get = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false)
  const [matches, setMatches] = useState(get)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(query)
    const h = () => setMatches(mq.matches)
    h()
    mq.addEventListener('change', h)
    return () => mq.removeEventListener('change', h)
  }, [query])
  return matches
}

/** True when the user asked for reduced motion: skip every animation. */
export const useReducedMotion = () => useMediaQuery('(prefers-reduced-motion: reduce)')

/** True under 768 px. */
export const useIsMobile = () => useMediaQuery('(max-width: 767px)')

/** True under 900 px: the top navigation folds into a full screen sheet that slides down from the top. */
export const useIsCompactNav = () => useMediaQuery('(max-width: 899px)')

/** vitest sets MODE to 'test'; animations that would make text assertions flaky are skipped there. */
const IS_TEST = typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'test'

/**
 * Counts from 0 up to `target` once (the first time `target` is a finite number). Later changes jump straight
 * to the new value. Returns the target immediately when `enabled` is false, under reduced motion and in tests.
 */
export function useCountUp(target: number | null | undefined, enabled: boolean, durationMs = 700): number | null {
  const reduced = useReducedMotion()
  const finite = typeof target === 'number' && Number.isFinite(target)
  const active = enabled && finite && !reduced && !IS_TEST
  const done = useRef(false)
  const [shown, setShown] = useState<number | null>(active ? 0 : (target ?? null))
  useEffect(() => {
    if (!finite) {
      setShown(target ?? null)
      return
    }
    if (!active || done.current) {
      setShown(target as number)
      return
    }
    done.current = true
    let raf = 0
    const t0 = performance.now()
    const tick = (now: number) => {
      const f = Math.min(1, (now - t0) / durationMs)
      const eased = 1 - Math.pow(1 - f, 3)
      setShown((target as number) * eased)
      if (f < 1) raf = requestAnimationFrame(tick)
      else setShown(target as number)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, finite, active, durationMs])
  return finite && !active ? (target as number) : shown
}

/** Seconds since mount, ticking every second while `running`. */
export function useElapsedSeconds(running = true): number {
  const [s, setS] = useState(0)
  useEffect(() => {
    if (!running) return
    const t0 = Date.now()
    const id = setInterval(() => setS(Math.floor((Date.now() - t0) / 1000)), 1000)
    return () => clearInterval(id)
  }, [running])
  return s
}

/** Open layers in the order they opened; only the last one answers Escape. */
const escapeLayers: symbol[] = []

/** Calls `onEscape` on Escape while `active`. With several layers open (a dialog over a fullscreen chart), only the topmost reacts. */
export function useEscape(active: boolean, onEscape: () => void) {
  const ref = useRef(onEscape)
  ref.current = onEscape
  useEffect(() => {
    if (!active) return
    const me = Symbol('escape-layer')
    escapeLayers.push(me)
    const h = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || escapeLayers[escapeLayers.length - 1] !== me) return
      ref.current()
    }
    window.addEventListener('keydown', h)
    return () => {
      window.removeEventListener('keydown', h)
      const i = escapeLayers.indexOf(me)
      if (i >= 0) escapeLayers.splice(i, 1)
    }
  }, [active])
}

/** A stable boolean toggle. */
export function useToggle(initial = false): [boolean, () => void, (v: boolean) => void] {
  const [v, setV] = useState(initial)
  const toggle = useCallback(() => setV((x) => !x), [])
  return [v, toggle, setV]
}

/** Format seconds as 45s, 2m 05s. */
export function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '...'
  const s = Math.round(sec)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  return `${m}m ${String(s % 60).padStart(2, '0')}s`
}
