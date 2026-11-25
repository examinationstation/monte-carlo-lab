import { useCallback, type PointerEvent as ReactPointerEvent } from 'react'

/**
 * Click ripple for `.btn`: on pointer down it sets `--rx/--ry` (the click point) and restarts the CSS animation of
 * `.btn::after` by toggling `data-ripple`. No DOM nodes are added, so React stays in charge of the button.
 * Returns an `onPointerDown` handler.
 */
export function useRipple() {
  return useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const el = e.currentTarget
    if ((el as HTMLButtonElement).disabled) return
    const r = el.getBoundingClientRect()
    el.style.setProperty('--rx', `${Math.round(e.clientX - r.left)}px`)
    el.style.setProperty('--ry', `${Math.round(e.clientY - r.top)}px`)
    el.removeAttribute('data-ripple')
    void el.offsetWidth // restart the animation
    el.setAttribute('data-ripple', '')
  }, [])
}
