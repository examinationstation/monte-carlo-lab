import { useEffect, useState } from 'react'

/** Shared scroll position (one passive listener for the whole app, read inside rAF loops or subscribers). */
export const scrollState = { y: 0, max: 1 }

const subs = new Set<() => void>()
let installed = false
let raf = 0

function read() {
  const de = document.documentElement
  scrollState.y = window.scrollY || de.scrollTop || 0
  scrollState.max = Math.max(1, de.scrollHeight - window.innerHeight)
}
function onScroll() {
  if (raf) return
  raf = requestAnimationFrame(() => {
    raf = 0
    read()
    subs.forEach((f) => f())
  })
}
function install() {
  if (installed || typeof window === 'undefined') return
  installed = true
  read()
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('resize', onScroll, { passive: true })
}

/** Call `fn` (inside an animation frame) whenever the page scrolls or resizes. Returns the unsubscribe. */
export function subscribeScroll(fn: () => void): () => void {
  install()
  subs.add(fn)
  return () => {
    subs.delete(fn)
  }
}

/** True once the page has scrolled past `threshold` px. Re-renders only when it flips. */
export function useScrolled(threshold = 24): boolean {
  const [on, setOn] = useState(false)
  useEffect(() => {
    const f = () => setOn(scrollState.y > threshold)
    f()
    return subscribeScroll(f)
  }, [threshold])
  return on
}
