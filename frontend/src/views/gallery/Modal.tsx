import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

/**
 * A modal dialog rendered through a portal on body: role dialog, aria-modal, focus moves in and is trapped,
 * Escape and a click on the scrim close it, and focus returns to what opened it. Mount it only while open.
 */
export function Modal({
  label, onClose, children, small, onKey, fallbackFocus,
}: {
  label: string
  onClose: () => void
  children: ReactNode
  small?: boolean
  /** Extra key handling (the lightbox steps with the arrow keys). Return true to stop the default. */
  onKey?: (e: KeyboardEvent) => boolean | void
  /** Where focus goes when the opener is gone (it was deleted). */
  fallbackFocus?: () => HTMLElement | null
}) {
  const box = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const keyRef = useRef(onKey)
  keyRef.current = onKey
  const fallbackRef = useRef(fallbackFocus)
  fallbackRef.current = fallbackFocus

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    const el = box.current
    const first = el?.querySelector<HTMLElement>('[data-autofocus]') ?? el?.querySelector<HTMLElement>(FOCUSABLE)
    ;(first ?? el)?.focus()
    const keydown = (e: KeyboardEvent) => {
      if (keyRef.current?.(e)) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        closeRef.current()
        return
      }
      if (e.key !== 'Tab' || !box.current) return
      const items = Array.from(box.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.getClientRects().length > 0 || n === document.activeElement)
      if (items.length === 0) {
        e.preventDefault()
        return
      }
      const a = items[0]
      const z = items[items.length - 1]
      const cur = document.activeElement
      if (!box.current.contains(cur)) {
        e.preventDefault()
        a.focus()
      } else if (e.shiftKey && cur === a) {
        e.preventDefault()
        z.focus()
      } else if (!e.shiftKey && cur === z) {
        e.preventDefault()
        a.focus()
      }
    }
    window.addEventListener('keydown', keydown, true)
    return () => {
      window.removeEventListener('keydown', keydown, true)
      const target = opener && document.contains(opener) ? opener : fallbackRef.current?.()
      target?.focus?.()
    }
  }, [])

  return createPortal(
    <div
      className="gx-scrim"
      data-testid="gallery-scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeRef.current()
      }}
    >
      <div ref={box} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} className={`gx-box ${small ? 'gx-small' : ''}`} data-testid="gallery-dialog">
        {children}
      </div>
    </div>,
    document.body,
  )
}
