import { useEffect, useRef, type MutableRefObject, type ReactNode } from 'react'
import { useEscape, useExit } from './hooks'

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

/**
 * Modal dialog: backdrop, focus moves in and is trapped (Tab cycles), Escape / backdrop click close it,
 * and focus returns to the element that opened it. Mount it only while open.
 */
export function Dialog({
  onClose, label, labelledBy, children, align = 'center', width = 'max-w-lg', initialFocus, closeRef,
}: {
  onClose: () => void
  /** aria-label (or use labelledBy with the id of a heading). */
  label?: string
  labelledBy?: string
  children: ReactNode
  align?: 'center' | 'top'
  /** Tailwind max-width class. */
  width?: string
  /** Selector inside the dialog to focus first (default: the first focusable element). */
  initialFocus?: string
  /** Filled with the animated close (waits for the exit animation, then calls onClose; an optional callback runs after). */
  closeRef?: MutableRefObject<((after?: () => void) => void) | null>
}) {
  const box = useRef<HTMLDivElement>(null)
  const [closing, requestClose] = useExit(onClose)
  if (closeRef) closeRef.current = requestClose

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    const el = box.current
    const first = (initialFocus ? el?.querySelector<HTMLElement>(initialFocus) : null) ?? el?.querySelector<HTMLElement>(FOCUSABLE)
    first?.focus()
    return () => opener?.focus?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The dialog owns Escape (window listener, works whichever element has focus); App does not handle it.
  useEscape(true, () => requestClose())

  const onKeyDown = (e: React.KeyboardEvent) => {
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

  return (
    <div
      data-state={closing ? 'closing' : 'open'}
      className={`dialog-scrim fixed inset-0 z-[70] flex justify-center p-4 ${align === 'top' ? 'items-start pt-[12vh]' : 'items-center'}`}
      style={{ background: 'rgb(5 7 14 / 0.6)', backdropFilter: 'blur(4px)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) requestClose()
      }}
    >
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        aria-labelledby={labelledBy}
        onKeyDown={onKeyDown}
        className={`dialog-panel panel max-h-full w-full overflow-auto ${width}`}
        style={{ boxShadow: 'var(--shadow-2)' }}
      >
        {children}
      </div>
    </div>
  )
}
