import { useEffect, useRef, useState } from 'react'
import { MOTION } from './tokens'
import { useMotionPrefs } from './prefs'

export interface AnimatedNumberOptions {
  /** Tween length in ms (default MOTION.draw). */
  durationMs?: number
  /** Wait before the tween starts, in ms (default 0). */
  delayMs?: number
}

/**
 * Tweens a number from the value it showed last to `value` (ease out, cubic). The first finite value shows at once.
 * Returns `value` itself when motion is off (reduced motion, tests, html[data-motion="off"]), so the final number is
 * exact. Returns null for null, undefined, NaN and Infinity. The tween writes frames with requestAnimationFrame and
 * always ends on exactly `value`.
 */
export function useAnimatedNumber(value: number | null | undefined, opts: AnimatedNumberOptions = {}): number | null {
  const { enabled } = useMotionPrefs()
  const durationMs = opts.durationMs ?? MOTION.draw
  const delayMs = opts.delayMs ?? 0
  const finite = typeof value === 'number' && Number.isFinite(value)
  const target = finite ? (value as number) : null
  const [shown, setShown] = useState<number | null>(target)
  const last = useRef<number | null>(target)

  // eslint-disable-next-line react-hooks/set-state-in-effect -- the tween writes its frames to state; a value change must show at once when there is nothing to tween from
  useEffect(() => {
    if (target == null) {
      last.current = null
      return
    }
    const from = last.current
    if (!enabled || from == null || from === target || typeof requestAnimationFrame !== 'function') {
      last.current = target
      setShown(target)
      return
    }
    let raf = 0
    let t0: number | undefined
    const tick = (now: number) => {
      if (t0 === undefined) t0 = now + delayMs
      const t = now - t0
      if (t < 0) {
        raf = requestAnimationFrame(tick)
        return
      }
      const f = Math.min(1, t / durationMs)
      const v = f >= 1 ? target : from + (target - from) * (1 - Math.pow(1 - f, 3))
      last.current = v
      setShown(v)
      if (f < 1) raf = requestAnimationFrame(tick)
      else last.current = target
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, enabled, durationMs, delayMs])

  if (target == null) return null
  return enabled && shown != null ? shown : target
}
