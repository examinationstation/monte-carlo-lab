import { cloneElement, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Info } from 'lucide-react'
import { IS_TEST } from './hooks'
import { Icon } from './icons'
import { FOCUS } from './styles'

/** Hover opens after this delay (design-system section 7); keyboard focus opens at once. Tests open at once too. */
export const TOOLTIP_HOVER_MS = 300

type TipProps = { 'aria-describedby'?: string; onFocus?: (e: unknown) => void; onBlur?: (e: unknown) => void }

/**
 * Accessible tooltip. Shows on hover and keyboard focus, hides on blur, mouse leave and Escape.
 * The bubble is a portal (never clipped by overflow or backdrop-filter) that is always mounted so the trigger's
 * `aria-describedby` always resolves. `children` must be ONE element that accepts focus.
 */
export function Tooltip({ content, children, side = 'top', maxWidth = 280, forceOpen = false }: { content: ReactNode; children: ReactElement; side?: 'top' | 'bottom'; maxWidth?: number; /** Keep the bubble open from outside (StatTile reveals it after a hover dwell). */ forceOpen?: boolean }) {
  const id = useId()
  const anchor = useRef<HTMLSpanElement>(null)
  const bubble = useRef<HTMLDivElement>(null)
  const [hot, setOpen] = useState(false)
  const open = hot || forceOpen
  const [pos, setPos] = useState<{ left: number; top: number; flip: boolean }>({ left: 0, top: 0, flip: false })

  /** True between a pointer press and blur: that focus came from the mouse, so it must not open the tooltip. */
  const pointerFocus = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const show = useCallback(() => {
    clearTimeout(timer.current)
    if (IS_TEST) return setOpen(true)
    timer.current = setTimeout(() => setOpen(true), TOOLTIP_HOVER_MS)
  }, [])
  const hide = useCallback(() => {
    clearTimeout(timer.current)
    setOpen(false)
  }, [])
  const onPointerDown = useCallback(() => {
    pointerFocus.current = true
    clearTimeout(timer.current)
    setOpen(false)
  }, [])
  const onFocus = useCallback(() => {
    if (!pointerFocus.current) setOpen(true) // keyboard focus only
  }, [])
  const onBlur = useCallback(() => {
    pointerFocus.current = false
    setOpen(false)
  }, [])

  useLayoutEffect(() => {
    if (!open || !anchor.current || !bubble.current) return
    const a = anchor.current.getBoundingClientRect()
    const b = bubble.current.getBoundingClientRect()
    const vw = document.documentElement.clientWidth
    const cx = a.left + a.width / 2
    const left = Math.min(vw - b.width / 2 - 8, Math.max(b.width / 2 + 8, cx))
    const spaceAbove = a.top - b.height - 10 >= 4
    const spaceBelow = a.bottom + b.height + 10 <= window.innerHeight
    const above = side === 'top' ? spaceAbove || !spaceBelow : !spaceBelow && spaceAbove
    setPos({ left, top: above ? a.top - 8 : a.bottom + 8, flip: !above })
  }, [open, side, content])

  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [open])

  const child = isValidElement(children)
    ? cloneElement(children as ReactElement<TipProps>, { 'aria-describedby': id })
    : children

  return (
    <>
      <span ref={anchor} className="inline-flex" onMouseEnter={show} onMouseLeave={hide} onPointerDown={onPointerDown} onClick={hide} onFocus={onFocus} onBlur={onBlur}>
        {child}
      </span>
      {typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={bubble}
            id={id}
            role="tooltip"
            style={{
              position: 'fixed',
              left: pos.left,
              top: pos.top,
              transform: `translate(-50%, ${pos.flip ? '0' : '-100%'})`,
              maxWidth,
              visibility: open ? 'visible' : 'hidden',
              opacity: open ? 1 : 0,
              pointerEvents: 'none',
              zIndex: 80,
              transition: `opacity var(--dur-fast) var(--ease-out), visibility 0s linear ${open ? '0s' : 'var(--dur-fast)'}`, // visibility waits for the fade out
            }}
            className="rounded-sm border border-line-strong bg-surface px-3 py-2 text-xs text-ink shadow-(--shadow-pop)"
          >
            {content}
          </div>,
          document.body,
        )}
    </>
  )
}

/**
 * A small "i" button that explains a term in plain English. Keep `label` generic (default "More information"):
 * the explanation is the tooltip text, linked through aria-describedby.
 */
export function InfoTip({ text, label = 'More information', side, forceOpen }: { text: ReactNode; label?: string; side?: 'top' | 'bottom'; forceOpen?: boolean }) {
  return (
    <Tooltip content={text} side={side} forceOpen={forceOpen}>
      <button
        type="button"
        aria-label={label}
        className={`inline-grid size-5 shrink-0 cursor-help place-items-center rounded-sm text-muted transition-colors duration-(--dur-fast) hover:text-accent ${FOCUS}`}
      >
        <Icon icon={Info} size={14} />
      </button>
    </Tooltip>
  )
}
