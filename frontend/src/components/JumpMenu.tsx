import { ChevronDown, ListTree } from 'lucide-react'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useReducedMotion } from './hooks'
import { Icon } from './icons'
import { useSections, type SectionEntry } from './motion/Section'

/**
 * "Jump to": a dropdown in the page header listing the page's sections (every `<Section>` of the view registers itself).
 * Replaces the Wave 9 dot rail. Choosing one scrolls to it smoothly (instantly under reduced motion) and focuses it.
 * The menu is a portal on <body>; Esc closes it and returns focus to the button; Up and Down move; Enter picks.
 * Shown only when the page has two or more sections.
 */
export function JumpMenu() {
  const entries = useSections()
  const reduced = useReducedMotion()
  const [open, setOpen] = useState(false)
  const [idx, setIdx] = useState(0)
  const [pos, setPos] = useState<{ top: number; right: number }>({ top: 0, right: 0 })
  const btn = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const listId = useId()

  const close = useCallback((refocus = true) => {
    setOpen(false)
    if (refocus) btn.current?.focus()
  }, [])

  useLayoutEffect(() => {
    if (!open || !btn.current) return
    const r = btn.current.getBoundingClientRect()
    setPos({ top: r.bottom + 8, right: Math.max(8, document.documentElement.clientWidth - r.right) })
  }, [open])

  useEffect(() => {
    if (!open) return
    list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]')[idx]?.focus()
  }, [open, idx])

  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      const t = e.target as Node
      if (list.current?.contains(t) || btn.current?.contains(t)) return
      setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
      }
    }
    const away = () => setOpen(false)
    window.addEventListener('pointerdown', down)
    window.addEventListener('keydown', key)
    window.addEventListener('resize', away)
    return () => {
      window.removeEventListener('pointerdown', down)
      window.removeEventListener('keydown', key)
      window.removeEventListener('resize', away)
    }
  }, [open, close])

  if (entries.length < 2) return null

  const go = (e: SectionEntry) => {
    close(false)
    e.el.scrollIntoView?.({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
    e.el.focus?.({ preventScroll: true })
  }
  const onItemKey = (ev: React.KeyboardEvent, i: number) => {
    const n = entries.length
    if (ev.key === 'ArrowDown') {
      ev.preventDefault()
      setIdx((i + 1) % n)
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault()
      setIdx((i - 1 + n) % n)
    } else if (ev.key === 'Home') {
      ev.preventDefault()
      setIdx(0)
    } else if (ev.key === 'End') {
      ev.preventDefault()
      setIdx(n - 1)
    } else if (ev.key === 'Tab') {
      setOpen(false)
    }
  }

  return (
    <>
      <button
        ref={btn}
        type="button"
        className="btn btn-sm"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        data-testid="jump-to"
        onClick={() => {
          setIdx(0)
          setOpen((o) => !o)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setIdx(0)
            setOpen(true)
          }
        }}
      >
        <Icon icon={ListTree} size={15} />
        Jump to
        <Icon icon={ChevronDown} size={14} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open &&
        createPortal(
          <ul
            ref={list}
            id={listId}
            role="menu"
            aria-label="Sections on this page"
            data-testid="jump-menu"
            className="panel fixed z-[75] m-0 grid min-w-52 max-w-[calc(100vw-1rem)] list-none gap-0.5 p-1.5"
            style={{ top: pos.top, right: pos.right }}
          >
            {entries.map((e, i) => (
              <li key={e.id} role="none">
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={i === idx ? 0 : -1}
                  onKeyDown={(ev) => onItemKey(ev, i)}
                  onClick={() => go(e)}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-[10px_4px_10px_4px] border-0 bg-transparent px-3 py-2 text-left text-sm text-ink hover:bg-hover focus-visible:bg-hover"
                >
                  <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full" style={{ background: 'var(--grad)' }} />
                  <span className="min-w-0">{e.title}</span>
                </button>
              </li>
            ))}
          </ul>,
          document.body,
        )}
    </>
  )
}
