import { CircleCheck, Info, TriangleAlert } from 'lucide-react'
import { useEffect, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import type { Tone } from './Badge'
import { exitDurationMs } from './hooks'
import { Icon } from './icons'

interface ToastItem {
  id: number
  message: string
  tone: Tone
  /** True while the exit animation plays. */
  closing?: boolean
}

let items: ToastItem[] = []
let nextId = 1
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())
const subscribe = (f: () => void) => {
  subs.add(f)
  return () => {
    subs.delete(f)
  }
}
const snapshot = () => items

/** How long a toast stays on screen. */
export const TOAST_MS = 3200

/** Show a small confirmation. Safe to call from anywhere (a store, an effect, a click handler). */
export function toast(message: string, tone: Tone = 'up'): number {
  const id = nextId++
  items = [...items, { id, message, tone }].slice(-3)
  emit()
  if (typeof window !== 'undefined') window.setTimeout(() => dismissToast(id), TOAST_MS)
  return id
}

const EXIT_MS = 160

/** Remove a toast. With motion it fades out first (data-state="closing"); under reduced motion and in tests it goes at once. */
export function dismissToast(id: number) {
  const t = items.find((x) => x.id === id)
  if (!t || t.closing) return
  const d = exitDurationMs(EXIT_MS)
  const drop = () => {
    const before = items.length
    items = items.filter((x) => x.id !== id)
    if (items.length !== before) emit()
  }
  if (d === 0) return drop()
  items = items.map((x) => (x.id === id ? { ...x, closing: true } : x))
  emit()
  window.setTimeout(drop, d)
}

/** Test helper. */
export function clearToasts() {
  items = []
  emit()
}

const ICON = { up: CircleCheck, down: TriangleAlert, warn: TriangleAlert, info: Info, accent: Info, neutral: Info } as const
const TONE_TEXT_VAR: Record<Tone, string> = { up: 'var(--up)', down: 'var(--down)', warn: 'var(--warn)', info: 'var(--info)', accent: 'var(--accent)', neutral: 'var(--accent)' }

/** Mount once (App does). Toasts appear bottom centre, in a live region, through a portal. */
export function ToastHost() {
  const list = useSyncExternalStore(subscribe, snapshot, snapshot)
  useEffect(() => () => clearToasts(), [])
  if (typeof document === 'undefined') return null
  return createPortal(
    <div aria-live="polite" role="status" data-testid="toast-host" className="pointer-events-none fixed inset-x-0 bottom-5 z-[95] flex flex-col items-center gap-2 px-4">
      {list.map((t) => (
        <div
          key={t.id}
          data-testid="toast"
          data-state={t.closing ? 'closing' : 'open'}
          className="toast glass pointer-events-auto flex max-w-md items-center gap-2.5 px-4 py-2.5 text-sm font-medium"
        >
          <Icon icon={ICON[t.tone]} size={17} style={{ color: TONE_TEXT_VAR[t.tone] }} />
          <span>{t.message}</span>
        </div>
      ))}
    </div>,
    document.body,
  )
}
