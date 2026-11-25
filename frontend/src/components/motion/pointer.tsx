import { useEffect } from 'react'

/** Normalised pointer position (0..1 of the viewport), shared by every consumer (backdrop parallax). */
export const pointerState = { nx: 0.5, ny: 0.5, active: false }

/**
 * The ONE pointer handler for the whole app. It runs at most once per animation frame and
 *  - updates `pointerState` (read by the backdrop),
 *  - writes `--mx` / `--my` (px, relative to the element) on the glass surface under the cursor, which the
 *    `.glass::after` sheen reads. No listener per card, and no layout reads outside the rAF.
 * Mount `<PointerSheen />` once (App does). Touch pointers are ignored.
 */
export function PointerSheen() {
  useEffect(() => {
    if (typeof window === 'undefined') return
    let raf = 0
    let ev: PointerEvent | null = null
    const flush = () => {
      raf = 0
      const e = ev
      ev = null
      if (!e) return
      pointerState.nx = e.clientX / Math.max(1, window.innerWidth)
      pointerState.ny = e.clientY / Math.max(1, window.innerHeight)
      pointerState.active = true
      const t = e.target as Element | null
      const el = t && typeof t.closest === 'function' ? (t.closest('.glass, [data-sheen]') as HTMLElement | null) : null
      if (!el) return
      const r = el.getBoundingClientRect()
      el.style.setProperty('--mx', `${Math.round(e.clientX - r.left)}px`)
      el.style.setProperty('--my', `${Math.round(e.clientY - r.top)}px`)
    }
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      ev = e
      if (!raf) raf = requestAnimationFrame(flush)
    }
    const onLeave = () => {
      pointerState.active = false
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    document.documentElement.addEventListener('pointerleave', onLeave)
    return () => {
      window.removeEventListener('pointermove', onMove)
      document.documentElement.removeEventListener('pointerleave', onLeave)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [])
  return null
}
