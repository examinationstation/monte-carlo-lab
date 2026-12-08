import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { DEFAULT_VIEW, isViewId, type ViewId } from './registry'

/** localStorage flag the intro view sets on mount. Absent means this browser has never seen the intro. */
export const INTRO_SEEN_KEY = 'omega-intro-seen'

function introSeen(): boolean {
  try {
    return window.localStorage.getItem(INTRO_SEEN_KEY) === '1'
  } catch {
    return true // storage blocked: never trap anyone on the intro
  }
}

/**
 * Hash to view. Unknown hashes give Home. An EMPTY hash (or `#/`) goes to the intro on a first visit only;
 * an explicit hash is never intercepted.
 */
export function parseHash(hash: string): ViewId {
  const id = hash.replace(/^#\/?/, '').split(/[/?]/)[0]
  if (isViewId(id)) return id
  if (id === '' && !introSeen()) return 'intro'
  return DEFAULT_VIEW
}

type VtDocument = Document & { startViewTransition?: (cb: () => void) => { finished: Promise<unknown>; ready?: Promise<unknown> } }

/**
 * Run a view change inside the View Transitions API when it exists and motion is allowed; otherwise run it plainly
 * (the `.view-enter` CSS fade then plays). `html[data-vt]` scopes the transition names to the swap, so no
 * `view-transition-name` leaves a containing block behind for fixed descendants afterwards.
 */
export function transitionView(update: () => void): void {
  const doc = typeof document === 'undefined' ? null : (document as VtDocument)
  const reduced = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const motionOff = !!doc && doc.documentElement.getAttribute('data-motion') === 'off'
  // A hidden document aborts any transition (InvalidStateError), so swap plainly.
  const hidden = !!doc && doc.visibilityState === 'hidden'
  if (!doc || typeof doc.startViewTransition !== 'function' || reduced || motionOff || hidden) {
    update()
    return
  }
  const root = doc.documentElement
  root.setAttribute('data-vt', '')
  try {
    const t = doc.startViewTransition(() => flushSync(update))
    const clear = () => root.removeAttribute('data-vt')
    t.finished.then(clear, clear)
    // An aborted transition rejects `ready`; the DOM update still ran, so the rejection is expected and ignored.
    t.ready?.catch(() => {})
  } catch {
    root.removeAttribute('data-vt')
    update()
  }
}

/**
 * Hash routing: `#/backtest`. Back and forward work because we only listen to hashchange.
 * (Wave 10 removed the sidebar and its drawer: navigation is the floating top bar in components/TopBar.tsx.)
 * Wave 12: view changes animate (transitionView) and each view's scroll position is restored on return.
 */
export function useHashView(): [ViewId, (id: ViewId) => void] {
  const [view, setView] = useState<ViewId>(() => parseHash(window.location.hash))
  const current = useRef(view)
  const scrolls = useRef(new Map<ViewId, number>())
  const restore = useRef(false)
  useEffect(() => {
    if (typeof (document as VtDocument).startViewTransition === 'function') document.documentElement.setAttribute('data-vt-api', '')
    const h = () => {
      const next = parseHash(window.location.hash)
      if (next === current.current) return
      scrolls.current.set(current.current, window.scrollY)
      current.current = next
      restore.current = true
      transitionView(() => setView(next))
    }
    window.addEventListener('hashchange', h)
    return () => window.removeEventListener('hashchange', h)
  }, [])
  useLayoutEffect(() => {
    if (!restore.current) return
    restore.current = false
    if (typeof window.scrollTo === 'function') {
      try {
        window.scrollTo({ top: scrolls.current.get(view) ?? 0, left: 0, behavior: 'instant' as ScrollBehavior })
      } catch {
        /* jsdom: scrollTo is not implemented */
      }
    }
  }, [view])
  const go = useCallback((id: ViewId) => {
    if (parseHash(window.location.hash) === id && window.location.hash) return
    window.location.hash = `/${id}`
  }, [])
  return [view, go]
}
