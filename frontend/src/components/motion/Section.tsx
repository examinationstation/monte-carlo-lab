import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { plainWords } from '../../lib/words'
import { Icon, type LucideIcon } from '../icons'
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

/** True inside a `<Section>` that draws its label tab: a ControlCard there skips its own tab (one label per form). */
export const SectionLabelledCtx = createContext(false)

function byDocumentOrder(a: SectionEntry, b: SectionEntry): number {
  if (a.el === b.el) return 0
  return a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
}

/**
 * Collects the `<Section>`s rendered inside it. The page header lists them in its "Jump to" dropdown.
 * The view host mounts one per view, so views never set this up: they only render `<Section id title>` blocks.
 * (`active` is kept for compatibility; a hidden view's sections are simply never shown.)
 */
export function SectionScope({ children }: { active?: boolean; children: ReactNode }) {
  const [entries, setEntries] = useState<SectionEntry[]>([])
  const register = useCallback((e: SectionEntry) => {
    setEntries((cur) => [...cur.filter((x) => x.id !== e.id), e].sort(byDocumentOrder))
    return () => setEntries((cur) => cur.filter((x) => x.el !== e.el))
  }, [])
  const api = useMemo(() => ({ entries, register }), [entries, register])
  return <SectionsCtx.Provider value={api}>{children}</SectionsCtx.Provider>
}

/** The registered sections of the enclosing scope, in page order (empty outside one). */
export function useSections(): SectionEntry[] {
  return useContext(SectionsCtx)?.entries ?? []
}

export interface SectionProps {
  /** Unique within the view; becomes the element id and the Jump to anchor. */
  id: string
  /** Full-word label written on the section's raised tab, and its name in the Jump to menu. */
  title: string
  children: ReactNode
  className?: string
  /** Fade/rise in when scrolled into view (default true). */
  reveal?: boolean
  /** Small icon on the tab. */
  icon?: LucideIcon
  /** Show the label tab (default true). false keeps the section in the Jump to menu but draws no tab. */
  tab?: boolean
}

/**
 * A major block of a view, introduced by a label on a hairline rule (the page's "labels for each section").
 * It registers itself so the page header's Jump to dropdown can list it, scrolls into view smoothly, and reveals on
 * scroll. Layout (grid, gap) of the content goes in `className` (it applies to the content, not the tab).
 */
export function Section({ id, title, children, className = '', reveal = true, icon, tab = true }: SectionProps) {
  const ref = useRef<HTMLElement>(null)
  const ctx = useContext(SectionsCtx)
  const register = ctx?.register
  const label = plainWords(title)
  const headId = `${useId()}-h`
  useEffect(() => {
    const el = ref.current
    if (!el || !register) return
    return register({ id, title: label, el })
  }, [id, label, register])
  const cls = `grid min-w-0 gap-4 ${className}`
  const inner = reveal ? <Reveal className={cls}>{children}</Reveal> : <div className={cls}>{children}</div>
  return (
    <section id={id} ref={ref} tabIndex={-1} aria-labelledby={tab ? headId : undefined} data-section={id} className="grid min-w-0 scroll-mt-28 content-start gap-3 outline-none">
      {tab && (
        <div className="flex items-center gap-2 border-0 border-b border-solid border-line pb-2" data-testid="section-tab">
          <h2 id={headId} className="m-0 flex items-center gap-2 text-base font-semibold text-ink">
            {icon && <Icon icon={icon} size={16} className="text-muted" aria-hidden="true" />}
            <span>{label}</span>
          </h2>
        </div>
      )}
      <SectionLabelledCtx.Provider value={tab}>{inner}</SectionLabelledCtx.Provider>
    </section>
  )
}
