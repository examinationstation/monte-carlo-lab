import { useCallback, useEffect, useState } from 'react'
import { DEFAULT_VIEW, isViewId, type ViewId } from './registry'

function parseHash(hash: string): ViewId {
  const id = hash.replace(/^#\/?/, '').split(/[/?]/)[0]
  return isViewId(id) ? id : DEFAULT_VIEW
}

/**
 * Hash routing: `#/backtest`. Back and forward work because we only listen to hashchange.
 * (Wave 10 removed the sidebar and its drawer: navigation is the floating top bar in components/TopBar.tsx.)
 */
export function useHashView(): [ViewId, (id: ViewId) => void] {
  const [view, setView] = useState<ViewId>(() => parseHash(window.location.hash))
  useEffect(() => {
    const h = () => setView(parseHash(window.location.hash))
    window.addEventListener('hashchange', h)
    return () => window.removeEventListener('hashchange', h)
  }, [])
  const go = useCallback((id: ViewId) => {
    if (parseHash(window.location.hash) === id && window.location.hash) return
    window.location.hash = `/${id}`
  }, [])
  return [view, go]
}
