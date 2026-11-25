import { X } from 'lucide-react'
import { motion } from 'framer-motion'
import { useCallback, useEffect, useState } from 'react'
import { Brand } from '../components/Brand'
import { IconButton } from '../components/Button'
import { useReducedMotion } from '../components/hooks'
import { Icon } from '../components/icons'
import { VIEW_GROUPS, VIEWS, viewShortcut } from './meta'
import { DEFAULT_VIEW, isViewId, type ViewId } from './registry'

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

/**
 * Grouped navigation with icons. The labels collapse to an icon rail below 1280 px (they stay in the DOM,
 * visually hidden, so the links keep their accessible names). `forceLabels` keeps them in the drawer.
 */
export function Nav({ current, onNavigate, forceLabels = false }: { current: ViewId; onNavigate?: () => void; forceLabels?: boolean }) {
  const hide = forceLabels ? '' : 'max-xl:sr-only'
  const reduced = useReducedMotion()
  return (
    <nav aria-label="Views" className="grid gap-4 px-3 pb-4">
      {VIEW_GROUPS.map((g) => {
        const items = VIEWS.filter((v) => v.group === g)
        return (
          <div key={g} className="grid gap-1">
            <p className={`px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted ${forceLabels ? '' : 'max-xl:hidden'}`}>{g}</p>
            {!forceLabels && <span aria-hidden="true" className="mx-3 hidden h-px bg-line max-xl:block" />}
            <ul className="m-0 grid list-none gap-0.5 p-0">
              {items.map((v) => {
                const on = v.id === current
                const key = viewShortcut(v.id)
                return (
                  <li key={v.id}>
                    <a
                      href={`#/${v.id}`}
                      aria-current={on ? 'page' : undefined}
                      title={`${v.label}${key ? ` (Alt+${key})` : ''}: ${v.question}`}
                      onClick={onNavigate}
                      className={`group relative isolate flex min-h-10 items-center gap-3 rounded-control px-3 text-sm no-underline transition-colors ${
                        forceLabels ? '' : 'max-xl:justify-center max-xl:px-0'
                      } ${on ? 'font-semibold text-ink' : 'text-muted hover:bg-hover hover:text-ink'}`}
                    >
                      {on && (
                        // One pill that slides between items (shared layoutId); it is the active background and the left accent.
                        <motion.span
                          layoutId="nav-active-pill"
                          aria-hidden="true"
                          data-testid="nav-pill"
                          className="absolute inset-0 -z-10 rounded-control"
                          style={{ background: 'color-mix(in srgb, var(--accent-1) 14%, transparent)', boxShadow: 'inset 0 1px 0 var(--glass-inner), inset 3px 0 0 var(--accent-1)' }}
                          transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 520, damping: 40 }}
                        />
                      )}
                      <Icon icon={v.icon} size={19} className={on ? 'text-accent' : 'transition-colors group-hover:text-accent'} />
                      <span className={hide}>{v.label}</span>
                    </a>
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
    </nav>
  )
}

/**
 * The left sidebar: logo + grouped nav. Full width from 1280 px, an icon rail below, and (under 768 px) a
 * slide-over drawer that the top bar's menu button opens. A closed drawer is inert and aria-hidden.
 */
export function Sidebar({
  current, isMobile, open, onClose,
}: { current: ViewId; isMobile: boolean; open: boolean; onClose: () => void }) {
  const drawer = isMobile
  const closed = drawer && !open
  return (
    <>
      {drawer && open && <div className="fixed inset-0 z-40 bg-black/55" aria-hidden="true" onClick={onClose} />}
      <aside
        id="app-sidebar"
        aria-label="Sidebar"
        inert={closed}
        aria-hidden={closed || undefined}
        data-drawer={drawer ? (open ? 'open' : 'closed') : undefined}
        className={
          drawer
            ? `fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col overflow-y-auto border-r border-line bg-surface transition-transform duration-200 ${open ? 'translate-x-0' : '-translate-x-full'}`
            : 'sticky top-0 flex h-dvh self-start w-16 shrink-0 flex-col overflow-y-auto border-r border-line bg-surface/70 backdrop-blur-md xl:w-64'
        }
      >
        <div className={`flex h-16 shrink-0 items-center ${drawer ? 'justify-between px-4' : 'justify-center px-3 xl:justify-start xl:px-5'}`}>
          <a href="#/home" aria-label="Omega Monte Carlo Lab, home" className="rounded-lg no-underline" onClick={drawer ? onClose : undefined}>
            <span className="hidden xl:inline">{!drawer && <Brand />}</span>
            <span className="xl:hidden">{!drawer && <Brand compact />}</span>
            {drawer && <Brand />}
          </a>
          {drawer && <IconButton icon={X} label="Close navigation" onClick={onClose} />}
        </div>
        <Nav current={current} forceLabels={drawer} onNavigate={drawer ? onClose : undefined} />
        <div className={`mt-auto px-4 pb-4 text-[11px] leading-snug text-muted ${drawer ? '' : 'max-xl:hidden'}`}>
          Research and education only. Never places trades.
        </div>
      </aside>
    </>
  )
}
