/** Pure and timing helpers for the run to run morph and the view cross fade of the main chart. */
import { EASE } from '../../components/motion/tokens'

export type Quantiles = Record<string, number[]>

/**
 * Linear blend of two quantile sets: `t` 0 gives `from`, 1 gives `to`. Only keys present in both with the same length
 * are blended; any other key is taken from `to` unchanged. A non finite value on either side takes the `to` value.
 */
export function tweenQuantiles(from: Quantiles, to: Quantiles, t: number): Quantiles {
  const k = Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 1
  const out: Quantiles = {}
  for (const key of Object.keys(to)) {
    const a = from[key]
    const b = to[key]
    if (!Array.isArray(a) || a.length !== b.length) {
      out[key] = b
      continue
    }
    out[key] = b.map((bv, i) => {
      const av = a[i]
      return Number.isFinite(av) && Number.isFinite(bv) ? av + (bv - av) * k : bv
    })
  }
  return out
}

/** CSS style cubic bezier easing: progress 0..1 in, eased 0..1 out. */
export function cubicBezier([x1, y1, x2, y2]: readonly number[]): (p: number) => number {
  const cx = 3 * x1
  const bx = 3 * (x2 - x1) - cx
  const ax = 1 - cx - bx
  const cy = 3 * y1
  const by = 3 * (y2 - y1) - cy
  const ay = 1 - cy - by
  const sx = (s: number) => ((ax * s + bx) * s + cx) * s
  const sy = (s: number) => ((ay * s + by) * s + cy) * s
  const dx = (s: number) => (3 * ax * s + 2 * bx) * s + cx
  return (p) => {
    if (p <= 0) return 0
    if (p >= 1) return 1
    let s = p
    for (let i = 0; i < 6; i++) {
      const err = sx(s) - p
      if (Math.abs(err) < 1e-5) break
      const d = dx(s)
      if (Math.abs(d) < 1e-6) break
      s -= err / d
    }
    let lo = 0
    let hi = 1
    for (let i = 0; i < 20 && (s < 0 || s > 1 || Math.abs(sx(s) - p) > 1e-4); i++) {
      s = (lo + hi) / 2
      if (sx(s) < p) lo = s
      else hi = s
    }
    return sy(Math.max(0, Math.min(1, s)))
  }
}

export const easeFn = (k: keyof typeof EASE) => cubicBezier(EASE[k])

/**
 * Runs `onFrame(eased)` on animation frames over `ms`, ending with exactly `onFrame(1)` and then `onDone`.
 * Returns a cancel function (no further callbacks after it).
 */
export function runTween(ms: number, ease: keyof typeof EASE, onFrame: (e: number) => void, onDone?: () => void): () => void {
  const fn = easeFn(ease)
  let raf = 0
  let start = -1
  let dead = false
  const step = (now: number) => {
    if (dead) return
    if (start < 0) start = now
    const p = Math.min(1, (now - start) / Math.max(1, ms))
    onFrame(p >= 1 ? 1 : fn(p))
    if (p >= 1) onDone?.()
    else raf = requestAnimationFrame(step)
  }
  raf = requestAnimationFrame(step)
  return () => {
    dead = true
    cancelAnimationFrame(raf)
  }
}
