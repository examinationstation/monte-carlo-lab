import { createPortal } from 'react-dom'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useReducedMotion } from '../hooks'
import { Reveal } from './Reveal'

export interface SectionEntry {
  id: string
  title: string
  el: HTMLElement
}

interface SectionsApi {
  entries: SectionEntry[]
  register: (e: SectionEntry) => () => void
}

const SectionsCtx = createContext<SectionsApi | null>(null)

function byDocumentOrder(a: SectionEntry, b: SectionEntry): number {
  if (a.el === b.el) return 0
  return a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
}

/**
 * Collects the `<Section>`s rendered inside it and shows the "on this page" rail when there are 3 or more.
 * The view host mounts one per view (`active` is false while the view is hidden), so views never need to
 * set this up: they only render `<Section id title>` blocks.
 */
export function SectionScope({ active = true, children }: { active?: boolean; children: ReactNode }) {
  const [entries, setEntries] = useState<SectionEntry[]>([])
  const register = useCallback((e: SectionEntry) => {
    setEntries((cur) => [...cur.filter((x) => x.id !== e.id), e].sort(byDocumentOrder))
    return () => setEntries((cur) => cur.filter((x) => x.el !== e.el))
  }, [])
  const api = useMemo(() => ({ entries, register }), [entries, register])
  return (
    <SectionsCtx.Provider value={api}>
      {children}
      {active && <SectionRail />}
    </SectionsCtx.Provider>
  )
}

/** The registered sections of the enclosing scope (empty outside one). */
export function useSections(): SectionEntry[] {
  return useContext(SectionsCtx)?.entries ?? []
}

export interface SectionProps {
  /** Unique within the view; becomes the element id and the rail's anchor. */
  id: string
  /** Short name shown as the rail dot's label (aria-label and tooltip). */
  title: string
  children: ReactNode
  className?: string
  /** Fade/rise in when scrolled into view (default true). */
  reveal?: boolean
}

/**
 * A major block of a view. Registers itself so the SectionRail can list it, scrolls into view smoothly, and
 * reveals on scroll. It adds no visible chrome: layout (grid, gap) goes in `className`.
 */
export function Section({ id, title, children, className = '', reveal = true }: SectionProps) {
  const ref = useRef<HTMLElement>(null)
  const ctx = useContext(SectionsCtx)
  const register = ctx?.register
  useEffect(() => {
    const el = ref.current
    if (!el || !register) return
    return register({ id, title, el })
  }, [id, title, register])
  const inner = reveal ? <Reveal className="grid min-w-0 gap-4">{children}</Reveal> : children
  return (
    <section id={id} ref={ref} tabIndex={-1} data-section={id} className={`min-w-0 scroll-mt-24 outline-none ${reveal ? '' : 'grid gap-4'} ${className}`}>
      {inner}
    </section>
  )
}

/**
 * Sticky "on this page" dots (right edge, wide screens). Shown only when 3 or more sections are registered.
 * Highlights the section in view (IntersectionObserver), jumps with smooth scrolling, and every dot is a
 * keyboard-reachable button with an aria-label.
 */
export function SectionRail() {
  const entries = useSections()
  const reduced = useReducedMotion()
  const [current, setCurrent] = useState<string | null>(null)
  const key = entries.map((e) => e.id).join('|')

  useEffect(() => {
    if (entries.length < 3) return
    if (typeof IntersectionObserver === 'undefined') {
      setCurrent((c) => c ?? entries[0]?.id ?? null)
      return
    }
    const seen = new Set<string>()
    const io = new IntersectionObserver(
      (list) => {
        for (const it of list) {
          const id = (it.target as HTMLElement).dataset.section
          if (!id) continue
          if (it.isIntersecting) seen.add(id)
          else seen.delete(id)
        }
        const first = entries.find((e) => seen.has(e.id))
        if (first) setCurrent(first.id)
      },
      { rootMargin: '-35% 0px -55% 0px', threshold: 0 },
    )
    entries.forEach((e) => io.observe(e.el))
    setCurrent((c) => c ?? entries[0]?.id ?? null)
    return () => io.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const show = entries.length >= 3
  useEffect(() => {
    if (!show) return
    // Reserve the right gutter (theme.css: html[data-rail] #main-content) for as long as the rail is on screen.
    document.documentElement.setAttribute('data-rail', '')
    return () => document.documentElement.removeAttribute('data-rail')
  }, [show])
  if (!show) return null
  const jump = (e: SectionEntry) => {
    setCurrent(e.id)
    e.el.scrollIntoView?.({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
    e.el.focus?.({ preventScroll: true })
  }
  // Portalled to <body>: `position: fixed` then always means the viewport, whatever transform/filter an ancestor has.
  return createPortal(
    <nav aria-label="On this page" data-testid="section-rail" className="fixed right-2 top-1/2 z-30 -translate-y-1/2 max-xl:hidden">
      <ul className="m-0 flex list-none flex-col items-end gap-1 rounded-full p-1.5 glass" style={{ borderRadius: 999 }}>
        {entries.map((e) => {
          const on = e.id === current
          return (
            <li key={e.id} className="group relative flex items-center">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-8 whitespace-nowrap rounded-md border border-line bg-surface px-2 py-1 text-xs text-ink opacity-0 shadow-panel transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
              >
                {e.title}
              </span>
              <button
                type="button"
                aria-label={e.title}
                aria-current={on ? 'location' : undefined}
                onClick={() => jump(e)}
                className="grid size-6 cursor-pointer place-items-center rounded-full border-0 bg-transparent p-0"
              >
                <span
                  aria-hidden="true"
                  className="block rounded-full transition-all duration-200"
                  style={{
                    width: on ? 10 : 7,
                    height: on ? 10 : 7,
                    background: on ? 'var(--grad)' : 'var(--control-border)',
                    boxShadow: on ? '0 0 10px var(--accent-1)' : 'none',
                  }}
                />
              </button>
            </li>
          )
        })}
      </ul>
    </nav>,
    document.body,
  )
}
