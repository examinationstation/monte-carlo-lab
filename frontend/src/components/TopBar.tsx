import { ChevronDown, CircleHelp, LoaderCircle, Menu, Search, Sparkles, X } from 'lucide-react'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { GROUP_INFO, VIEWS, VIEW_BY_ID, viewShortcut, type ViewGroup, type ViewId } from '../views/meta'
import { prefetchView } from '../views/registry'
import { ApiHealth } from './ApiHealth'
import { Brand } from './Brand'
import { Button, IconButton, ButtonLink } from './Button'
import { useIsCompactNav } from './hooks'
import { Icon } from './icons'
import { FOCUS, KBD, MOTION, POPOVER } from './styles'
import { Tooltip } from './Tooltip'
import { SymbolPicker } from './SymbolPicker'
import { ThemeToggle } from './ThemeToggle'

/** The groups that open a mega menu. Home and Gallery are direct links. */
export const MENU_GROUPS: readonly ViewGroup[] = ['Simulate', 'Predict', 'Strategy', 'Workspace']

/** Hover delays for the mega menus (ms). */
export const HOVER_OPEN_MS = 140
export const HOVER_CLOSE_MS = 220

/** Which top level item is highlighted for a view: Home and Gallery are links, everything else is its group. */
export function activeNavItem(view: ViewId): 'home' | 'gallery' | 'intro' | ViewGroup {
  if (view === 'home' || view === 'gallery') return view
  if ((view as string) === 'intro') return 'intro'
  return VIEW_BY_ID[view].group
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

export interface TopBarProps {
  /** The view on screen (highlights its group). */
  current: ViewId
  onHelp: () => void
  onPalette: () => void
  symbol: string
  onSymbol: (s: string) => void
  /** Running background job (label + percent), shown as a pill. */
  indicator?: { label: string; pct: number | null } | null
  /** Show the "Ctrl+Enter to run" hint (Path Fan view). */
  runHint?: boolean
}

/** The accent soft pill drawn behind the active top level item (no sliding, no spring). */
function ActivePill() {
  return <span aria-hidden="true" data-testid="nav-pill" className="absolute inset-0 -z-10 rounded-md bg-accent-soft" />
}

const NAV_ITEM = `relative isolate inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border-0 bg-transparent px-3 text-sm font-medium text-ink-2 no-underline ${MOTION} hover:text-ink data-[active=true]:text-accent ${FOCUS}`

/** One card of a mega menu (and of the mobile sheet): icon, full name, one line question, shortcut. */
function ViewCard({ id, current, onGo, compact = false }: { id: ViewId; current: ViewId; onGo: () => void; compact?: boolean }) {
  const v = VIEW_BY_ID[id]
  const key = viewShortcut(id)
  const on = id === current
  return (
    <a
      href={`#/${id}`}
      data-nav-card={id}
      aria-current={on ? 'page' : undefined}
      onClick={onGo}
      onPointerEnter={() => prefetchView(id)}
      onFocus={() => prefetchView(id)}
      className={`flex items-start gap-3 rounded-md p-3 text-ink no-underline ${MOTION} ${FOCUS} ${on ? 'bg-accent-soft' : 'hover:bg-surface-2 focus-visible:bg-surface-2'}`}
    >
      <Icon icon={v.icon} size={16} className={`mt-0.5 shrink-0 ${on ? 'text-accent' : 'text-muted'}`} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-sm font-medium">
          {v.label}
          {key && !compact && <span className={`${KBD} ml-auto hidden sm:inline-flex`}>Alt {key}</span>}
        </span>
        <span className="mt-0.5 block text-xs text-muted">{v.question}</span>
      </span>
    </a>
  )
}

/** The portalled mega menu panel under the bar. */
function MegaPanel({
  group, id, anchor, current, onClose, onEnter, onLeave,
}: {
  group: ViewGroup
  id: string
  anchor: HTMLElement | null
  current: ViewId
  onClose: () => void
  onEnter: () => void
  onLeave: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(56)
  useLayoutEffect(() => {
    const place = () => {
      const r = anchor?.getBoundingClientRect()
      if (r) setTop(Math.round(r.bottom + 4))
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [anchor])
  const items = VIEWS.filter((v) => v.group === group)
  const info = GROUP_INFO[group]
  const onKey = (e: ReactKeyboardEvent) => {
    const links = Array.from(ref.current?.querySelectorAll<HTMLElement>('a[data-nav-card]') ?? [])
    const i = links.indexOf(document.activeElement as HTMLElement)
    const move = (n: number) => {
      e.preventDefault()
      links[(n + links.length) % links.length]?.focus()
    }
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') move(i + 1)
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') move(i - 1)
    else if (e.key === 'Home') move(0)
    else if (e.key === 'End') move(links.length - 1)
  }
  return createPortal(
    <div
      ref={ref}
      id={id}
      role="group"
      aria-label={`${info.label} menu`}
      data-testid="mega-menu"
      data-group={group}
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
      onKeyDown={onKey}
      className={`${POPOVER} view-enter fixed left-1/2 z-[60] ${items.length > 1 ? 'w-[min(640px,calc(100vw-1.5rem))]' : 'w-[min(360px,calc(100vw-1.5rem))]'} -translate-x-1/2 overflow-hidden p-2`}
      style={{ top }}
    >
      <p className="m-0 px-3 pb-1 pt-2 text-xs text-muted">{info.blurb}</p>
      <div className={`grid gap-1 ${items.length > 1 ? 'sm:grid-cols-2' : ''}`}>
        {items.map((v) => (
          <ViewCard key={v.id} id={v.id} current={current} onGo={onClose} />
        ))}
      </div>
    </div>,
    document.body,
  )
}

/** The full screen sheet that opens below 900 px. Groups are accordion sections. */
function MobileSheet({ current, onClose, onPalette, onHelp }: { current: ViewId; onClose: () => void; onPalette: () => void; onHelp: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [acc, setAcc] = useState<ViewGroup | null>(() => {
    const a = activeNavItem(current)
    return (MENU_GROUPS as readonly string[]).includes(a) ? (a as ViewGroup) : null
  })
  const closeBtn = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    closeBtn.current?.focus()
    const root = document.getElementById('root')
    root?.setAttribute('inert', '')
    const prev = document.documentElement.style.overflow
    document.documentElement.style.overflow = 'hidden'
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('keydown', key)
      root?.removeAttribute('inert')
      document.documentElement.style.overflow = prev
      opener?.focus?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const trap = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Tab' || !box.current) return
    const items = Array.from(box.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.offsetParent !== null || n === document.activeElement)
    if (items.length === 0) return
    const a = items[0]
    const z = items[items.length - 1]
    if (e.shiftKey && document.activeElement === a) {
      e.preventDefault()
      z.focus()
    } else if (!e.shiftKey && document.activeElement === z) {
      e.preventDefault()
      a.focus()
    }
  }
  const direct = (id: ViewId) => {
    const v = VIEW_BY_ID[id]
    const on = current === id
    return (
      <a
        key={id}
        href={`#/${id}`}
        onClick={onClose}
        onPointerEnter={() => prefetchView(id)}
        onFocus={() => prefetchView(id)}
        aria-current={on ? 'page' : undefined}
        className={`flex min-h-12 items-center gap-3 rounded-md px-3 text-base font-medium text-ink no-underline ${FOCUS} ${on ? 'bg-accent-soft' : 'hover:bg-surface-2'}`}
      >
        <Icon icon={v.icon} size={18} className={on ? 'text-accent' : 'text-muted'} />
        {v.label}
      </a>
    )
  }
  return createPortal(
    <div
      ref={box}
      id="mobile-sheet"
      role="dialog"
      aria-modal="true"
      aria-label="Navigation menu"
      data-testid="mobile-sheet"
      onKeyDown={trap}
      className="view-enter fixed inset-0 z-[65] flex flex-col overflow-y-auto bg-bg"
    >
      <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-0 border-b border-solid border-line px-4">
        <a href="#/home" onClick={onClose} aria-label="Omega Monte Carlo Lab, home" className="no-underline">
          <Brand />
        </a>
        <IconButton ref={closeBtn} icon={X} label="Close menu" tooltip={false} onClick={onClose} />
      </div>
      <nav aria-label="Views" className="grid gap-2 p-4">
        {direct('home')}
        <a
          href="#/intro"
          data-testid="sheet-welcome"
          onClick={onClose}
          onPointerEnter={() => prefetchView('intro')}
          onFocus={() => prefetchView('intro')}
          aria-current={(current as string) === 'intro' ? 'page' : undefined}
          className={`flex min-h-12 items-center gap-3 rounded-md px-3 text-base font-medium text-ink no-underline ${FOCUS} ${(current as string) === 'intro' ? 'bg-accent-soft' : 'hover:bg-surface-2'}`}
        >
          <Icon icon={Sparkles} size={18} className={(current as string) === 'intro' ? 'text-accent' : 'text-muted'} />
          Welcome
        </a>
        {MENU_GROUPS.map((g) => {
          const open = acc === g
          const panel = `sheet-${g}`
          return (
            <div key={g} className="rounded-lg border border-line">
              <button
                type="button"
                aria-expanded={open}
                aria-controls={panel}
                onClick={() => setAcc(open ? null : g)}
                className={`flex min-h-12 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border-0 bg-transparent px-4 text-left text-base font-medium text-ink ${FOCUS}`}
              >
                <span>
                  {GROUP_INFO[g].label}
                  <span className="block text-xs font-normal text-muted">{GROUP_INFO[g].blurb}</span>
                </span>
                <Icon icon={ChevronDown} size={18} className={`shrink-0 text-muted ${open ? 'rotate-180' : ''}`} />
              </button>
              <div id={panel} hidden={!open} className="grid gap-1 p-2 pt-0">
                {VIEWS.filter((v) => v.group === g).map((v) => (
                  <ViewCard key={v.id} id={v.id} current={current} onGo={onClose} compact />
                ))}
              </div>
            </div>
          )
        })}
        {direct('gallery')}
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            icon={Search}
            onClick={() => {
              onClose()
              setTimeout(onPalette, 0)
            }}
          >
            Search
          </Button>
          <Button
            icon={CircleHelp}
            onClick={() => {
              onClose()
              setTimeout(onHelp, 0)
            }}
          >
            Shortcuts
          </Button>
        </div>
      </nav>
    </div>,
    document.body,
  )
}

/**
 * The top navigation (56 px, flat, hairline bottom border): wordmark, Home, four mega menu dropdowns (Simulate, Predict, Strategy, Workspace),
 * Gallery, and on the right the ticker picker, job pill, command palette, API health, theme switch and help.
 * Menus open on hover (after a delay) and on click, close on Esc and outside click, and are keyboard operable.
 * Below 900 px a menu button opens a full screen sheet. There is no sidebar anywhere in the app.
 */
export function TopBar({ current, onHelp, onPalette, symbol, onSymbol, indicator, runHint }: TopBarProps) {
  const narrow = useIsCompactNav()
  const [open, setOpen] = useState<ViewGroup | null>(null)
  const [sheet, setSheet] = useState(false)
  const headerRef = useRef<HTMLElement>(null)
  const triggers = useRef<Partial<Record<ViewGroup, HTMLButtonElement | null>>>({})
  const panelId = useId()
  const timer = useRef(0)
  const byHover = useRef(false)
  const active = activeNavItem(current)

  const clear = () => window.clearTimeout(timer.current)
  const close = useCallback((refocus = false) => {
    window.clearTimeout(timer.current)
    setOpen((g) => {
      if (g && refocus) triggers.current[g]?.focus()
      return null
    })
  }, [])
  useEffect(() => () => window.clearTimeout(timer.current), [])
  // Navigating, or the viewport growing, closes everything.
  useEffect(() => {
    close()
    setSheet(false)
  }, [current, close])
  useEffect(() => {
    if (!narrow) setSheet(false)
    else setOpen(null)
  }, [narrow])

  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      const t = e.target as Node
      if (document.getElementById(panelId)?.contains(t)) return
      if (Object.values(triggers.current).some((b) => b?.contains(t))) return
      setOpen(null)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close(true)
      }
    }
    const focusOut = (e: FocusEvent) => {
      const to = e.relatedTarget as Node | null
      if (!to) return
      if (document.getElementById(panelId)?.contains(to)) return
      if (Object.values(triggers.current).some((b) => b?.contains(to))) return
      setOpen(null)
    }
    window.addEventListener('pointerdown', down)
    window.addEventListener('keydown', key)
    document.addEventListener('focusout', focusOut)
    return () => {
      window.removeEventListener('pointerdown', down)
      window.removeEventListener('keydown', key)
      document.removeEventListener('focusout', focusOut)
    }
  }, [open, panelId, close])

  const hoverOpen = (g: ViewGroup) => (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    clear()
    if (open === g) return
    timer.current = window.setTimeout(() => {
      byHover.current = true
      setOpen(g)
    }, open ? 60 : HOVER_OPEN_MS)
  }
  const hoverLeave = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    clear()
    if (!byHover.current) return
    timer.current = window.setTimeout(() => setOpen(null), HOVER_CLOSE_MS)
  }
  const onTriggerClick = (g: ViewGroup, e: React.MouseEvent) => {
    clear()
    if (open === g && byHover.current) {
      byHover.current = false // a click on a menu that hover opened keeps it open
      return
    }
    byHover.current = false
    setOpen(open === g ? null : g)
    // A keyboard activation (detail 0) moves into the panel.
    if (open !== g && e.detail === 0) window.setTimeout(() => document.getElementById(panelId)?.querySelector<HTMLElement>('a[data-nav-card]')?.focus(), 0)
  }
  const onTriggerKey = (g: ViewGroup, e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      byHover.current = false
      setOpen(g)
      window.setTimeout(() => document.getElementById(panelId)?.querySelector<HTMLElement>('a[data-nav-card]')?.focus(), 0)
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      // Left and right move between the top level items.
      const all = Array.from(headerRef.current?.querySelectorAll<HTMLElement>('nav [data-nav-top]') ?? [])
      const i = all.indexOf(e.currentTarget)
      const next = all[(i + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length]
      if (next) {
        e.preventDefault()
        next.focus()
        if (open) {
          const g2 = next.getAttribute('data-nav-top') as ViewGroup
          if (MENU_GROUPS.includes(g2)) setOpen(g2)
          else setOpen(null)
        }
      }
    }
  }
  const onLinkKey = (e: ReactKeyboardEvent<HTMLAnchorElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    const all = Array.from(headerRef.current?.querySelectorAll<HTMLElement>('nav [data-nav-top]') ?? [])
    const i = all.indexOf(e.currentTarget)
    const next = all[(i + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length]
    if (next) {
      e.preventDefault()
      next.focus()
    }
  }

  const link = (id: 'home' | 'gallery', label: string) => (
    <a
      href={`#/${id}`}
      data-nav-top={id}
      data-active={active === id}
      aria-current={current === id ? 'page' : undefined}
      onKeyDown={onLinkKey}
      onFocus={() => prefetchView(id)}
      onPointerEnter={() => {
        prefetchView(id)
        clear()
        if (open) timer.current = window.setTimeout(() => setOpen(null), 120)
      }}
      className={`${NAV_ITEM} px-2 min-[1100px]:px-3`}
    >
      {active === id && <ActivePill />}
      {label}
    </a>
  )

  return (
    <div className="sticky top-0 z-40 border-0 border-b border-solid border-line bg-bg">
      <header ref={headerRef} data-testid="top-bar" className="mx-auto flex h-14 max-w-[1440px] items-center gap-2 px-3 sm:px-4">
        <a href="#/home" aria-label="Omega Monte Carlo Lab, home" className={`mr-2 shrink-0 rounded-sm no-underline ${FOCUS}`}>
          <span className="hidden min-[640px]:inline">
            <Brand />
          </span>
          <span className="min-[640px]:hidden">
            <Brand compact />
          </span>
        </a>
        {!narrow && (
          <nav aria-label="Views" className="flex shrink-0 items-center gap-0.5">
            {link('home', 'Home')}
            {MENU_GROUPS.map((g) => {
              const on = open === g
              return (
                <button
                  key={g}
                  ref={(el) => {
                    triggers.current[g] = el
                  }}
                  type="button"
                  data-nav-top={g}
                  data-active={active === g}
                  aria-haspopup="true"
                  aria-expanded={on}
                  aria-controls={on ? panelId : undefined}
                  onClick={(e) => onTriggerClick(g, e)}
                  onKeyDown={(e) => onTriggerKey(g, e)}
                  onPointerEnter={hoverOpen(g)}
                  onPointerLeave={hoverLeave}
                  className={`${NAV_ITEM} px-2 min-[1100px]:px-3`}
                >
                  {active === g && <ActivePill />}
                  {GROUP_INFO[g].label}
                  <Icon icon={ChevronDown} size={14} className={on ? 'rotate-180' : ''} />
                </button>
              )
            })}
            {link('gallery', 'Gallery')}
          </nav>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          <SymbolPicker value={symbol} onChange={onSymbol} showChips={false} />
          {indicator && (
            <span
              role="status"
              data-testid="job-indicator"
              className="hidden h-8 items-center gap-1 rounded-md bg-accent-soft px-3 text-xs font-medium text-accent min-[1100px]:inline-flex"
            >
              <Icon icon={LoaderCircle} size={14} className="animate-spin" />
              {indicator.label}
              {indicator.pct != null ? ` ${Math.round(indicator.pct)}%` : '...'}
            </span>
          )}
          {runHint && <span className="hidden text-xs text-muted min-[1400px]:inline">Ctrl+Enter to run</span>}
          <Button variant="secondary" size="md" onClick={onPalette} aria-label="Open command palette" className="gap-2 text-ink-2 max-[1279px]:w-9 max-[1279px]:px-0">
            <Icon icon={Search} size={16} />
            <span className="hidden min-[1280px]:inline">Search</span>
            <span className={`${KBD} hidden min-[1280px]:inline-flex`}>Ctrl K</span>
          </Button>
          <span className="hidden min-[1100px]:inline-flex">
            <ApiHealth />
          </span>
          <ThemeToggle />
          <span className="hidden min-[1280px]:inline-flex">
            <Tooltip content="Welcome">
              <ButtonLink
                href="#/intro"
                data-testid="welcome-link"
                aria-label="Welcome"
                variant="ghost"
                onPointerEnter={() => prefetchView('intro')}
                onFocus={() => prefetchView('intro')}
                aria-current={current === ('intro' as ViewId) ? 'page' : undefined}
                className={`size-9 p-0 ${active === 'intro' ? 'text-accent' : ''}`}
              >
                <Icon icon={Sparkles} size={18} />
              </ButtonLink>
            </Tooltip>
          </span>
          <span className="hidden min-[1100px]:inline-flex">
            <IconButton icon={CircleHelp} label="Keyboard shortcuts" tip="Keyboard shortcuts (?)" onClick={onHelp} />
          </span>
          {narrow && (
            <IconButton icon={Menu} label="Open menu" aria-expanded={sheet} aria-controls={sheet ? 'mobile-sheet' : undefined} aria-haspopup="dialog" onClick={() => setSheet(true)} />
          )}
        </div>
      </header>
      {!narrow && open && (
        <MegaPanel
          group={open}
          id={panelId}
          anchor={headerRef.current}
          current={current}
          onClose={() => setOpen(null)}
          onEnter={clear}
          onLeave={() => {
            clear()
            if (byHover.current) timer.current = window.setTimeout(() => setOpen(null), HOVER_CLOSE_MS)
          }}
        />
      )}
      {narrow && sheet && <MobileSheet current={current} onClose={() => setSheet(false)} onPalette={onPalette} onHelp={onHelp} />}
    </div>
  )
}
