import { useCallback, useEffect, useState } from 'react'
import { DEFAULT_VIEW, VIEWS, isViewId, type ViewId } from './registry'

function parseHash(hash: string): ViewId {
  const id = hash.replace(/^#\/?/, '').split(/[/?]/)[0]
  return isViewId(id) ? id : DEFAULT_VIEW
}

/** Hash routing: `#/backtest`. Back/forward work because we only listen to hashchange. */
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

/** Tabs from 640 px up; a select below (no horizontal page scroll at 375 px). */
export function Nav({ current, onGo }: { current: ViewId; onGo: (id: ViewId) => void }) {
  return (
    <nav aria-label="Views" className="mx-3">
      <ul className="hidden flex-wrap gap-1 sm:flex" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {VIEWS.map((v, i) => {
          const on = v.id === current
          return (
            <li key={v.id}>
              <a
                href={`#/${v.id}`}
                aria-current={on ? 'page' : undefined}
                title={`Alt+${(i + 1) % 10}`}
                className="glass inline-block px-3 py-1 text-sm"
                style={{
                  color: on ? 'var(--bg)' : 'var(--text)',
                  background: on ? 'var(--accent)' : undefined,
                  fontWeight: on ? 600 : 400,
                  textDecoration: 'none',
                }}
              >
                {v.label}
              </a>
            </li>
          )
        })}
      </ul>
      <div className="sm:hidden">
        <label htmlFor="nav-select" className="sr-only">
          View
        </label>
        <select
          id="nav-select"
          className="glass w-full px-3 py-2 text-sm"
          style={{ color: 'var(--text)' }}
          value={current}
          onChange={(e) => onGo(e.target.value as ViewId)}
        >
          {VIEWS.map((v) => (
            <option key={v.id} value={v.id}>
              {v.label}
            </option>
          ))}
        </select>
      </div>
    </nav>
  )
}
