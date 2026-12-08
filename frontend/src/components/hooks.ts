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
export const IS_TEST = typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'test'

let countUpInTest = false

/** Tests only: let `useCountUp` tween although MODE is "test" (it is off there so text assertions stay exact). */
export function setCountUpInTest(on: boolean): void {
  countUpInTest = on
}

/**
 * Tweens from the value it showed last to `target` over `durationMs` (300 ms, ease out) on every change; the first value
 * shows at once (never a count from 0). Returns the target immediately when `enabled` is false, under reduced motion and
 * in tests (unless `setCountUpInTest(true)`).
 */
export function useCountUp(target: number | null | undefined, enabled: boolean, durationMs = 300): number | null {
  const reduced = useReducedMotion()
  const finite = typeof target === 'number' && Number.isFinite(target)
  const active = enabled && finite && !reduced && (!IS_TEST || countUpInTest)
  const last = useRef<number | null>(finite ? (target as number) : null)
  const [shown, setShown] = useState<number | null>(finite ? (target as number) : (target ?? null))
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the tween writes its frames to state; the first value must show at once
  useEffect(() => {
    if (!finite) {
      last.current = null
      setShown(target ?? null)
      return
    }
    const to = target as number
    const from = last.current
    if (!active || from == null || from === to) {
      last.current = to
      setShown(to)
      return
    }
    let raf = 0
    const t0 = performance.now()
    const tick = (now: number) => {
      const f = Math.min(1, (now - t0) / durationMs)
      const v = f >= 1 ? to : from + (to - from) * (1 - Math.pow(1 - f, 3))
      last.current = v
      setShown(v)
      if (f < 1) raf = requestAnimationFrame(tick)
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

/**
 * Calls `onEscape` on Escape while `active`. With several layers open (a dialog over a fullscreen chart), only the topmost reacts.
 * `layer: false` (tooltips) listens without joining the stack: it never blocks the layer underneath.
 */
export function useEscape(active: boolean, onEscape: () => void, layer = true) {
  const ref = useRef(onEscape)
  ref.current = onEscape
  useEffect(() => {
    if (!active) return
    const me = Symbol('escape-layer')
    if (layer) escapeLayers.push(me)
    const h = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || (layer && escapeLayers[escapeLayers.length - 1] !== me)) return
      ref.current()
    }
    window.addEventListener('keydown', h)
    return () => {
      window.removeEventListener('keydown', h)
      const i = escapeLayers.indexOf(me)
      if (i >= 0) escapeLayers.splice(i, 1)
    }
  }, [active, layer])
}

/** Format seconds as 45s, 2m 05s. */
export function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '...'
  const s = Math.round(sec)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  return `${m}m ${String(s % 60).padStart(2, '0')}s`
}

/**
 * How long an exit animation should run. 0 (close at once) under reduced motion, `[data-motion="off"]`, in
 * tests and where matchMedia does not exist, so closing stays synchronous there.
 */
export function exitDurationMs(ms = 160): number {
  if (IS_TEST || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 0
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return 0
  if (typeof document !== 'undefined' && document.documentElement.getAttribute('data-motion') === 'off') return 0
  return ms
}

/**
 * Exit animation for a layer that the parent unmounts in `onClose`. `closing` is true while the exit plays
 * (set `data-state="closing"` from it); `requestClose(after)` waits for the animation, calls `onClose`, then runs
 * `after` on the next tick (so a command that moves focus wins over the layer's focus restore). Repeat calls are ignored.
 */
export function useExit(onClose: () => void, ms = 160): [boolean, (after?: () => void) => void] {
  const [closing, setClosing] = useState(false)
  const started = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => () => clearTimeout(timer.current), [])
  const requestClose = useCallback(
    (after?: () => void) => {
      if (started.current) return
      started.current = true
      const finish = () => {
        closeRef.current()
        if (after) setTimeout(after, 0)
      }
      const d = exitDurationMs(ms)
      if (d === 0) return finish()
      setClosing(true)
      timer.current = setTimeout(finish, d)
    },
    [ms],
  )
  return [closing, requestClose]
}
