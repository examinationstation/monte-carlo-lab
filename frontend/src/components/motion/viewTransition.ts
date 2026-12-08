import { flushSync } from 'react-dom'
import { motionEnabledNow } from './prefs'

interface VtTransition {
  finished: Promise<void>
  ready?: Promise<void>
}
type VtDocument = Document & { startViewTransition?: (cb: () => void) => VtTransition; visibilityState: DocumentVisibilityState }

export interface ViewTransitionOptions {
  /** Value of the `data-vt` attribute on <html> while the transition runs (default empty). */
  name?: string
}

/**
 * Runs a DOM-changing `update` inside the View Transitions API when it exists and motion is enabled. Otherwise it runs
 * `update` plainly. The guards are the same as views/Nav.tsx transitionView: reduced motion, html[data-motion="off"],
 * a hidden document (which aborts transitions) and a missing API. Tests and reduced motion never start a transition.
 */
export function withViewTransition(update: () => void, opts: ViewTransitionOptions = {}): void {
  const doc = typeof document === 'undefined' ? null : (document as VtDocument)
  const hidden = !!doc && doc.visibilityState === 'hidden'
  if (!doc || typeof doc.startViewTransition !== 'function' || hidden || !motionEnabledNow()) {
    update()
    return
  }
  const root = doc.documentElement
  root.setAttribute('data-vt', opts.name ?? '')
  try {
    const t = doc.startViewTransition(() => flushSync(update))
    const clear = () => root.removeAttribute('data-vt')
    t?.finished?.then(clear, clear)
    // An aborted transition rejects `ready`; the DOM update still ran, so the rejection is expected and ignored.
    t?.ready?.catch(() => {})
  } catch {
    root.removeAttribute('data-vt')
    update()
  }
}
