import { ChevronDown, TriangleAlert } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Icon } from './icons'
import { FOCUS } from './styles'

/** The API's statistical warnings. Collapsible; the count is always visible. Renders nothing when empty. */
export function WarningList({ warnings, defaultOpen }: { warnings: readonly string[] | null | undefined; defaultOpen?: boolean }) {
  const list = warnings ?? []
  const [open, setOpen] = useState(defaultOpen ?? list.length <= 3)
  if (list.length === 0) return null
  return (
    <section className="rounded-md border-l-[3px] border-solid border-warning bg-warning-soft p-3" aria-label="Warnings" data-testid="warning-list">
      <button
        type="button"
        className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-sm border-0 bg-transparent p-0 text-left text-sm font-medium text-warning ${FOCUS}`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="inline-flex items-center gap-2">
          <Icon icon={TriangleAlert} size={16} />
          {list.length} {list.length === 1 ? 'warning' : 'warnings'}
        </span>
        <Icon icon={ChevronDown} size={16} className={open ? 'rotate-180' : ''} />
      </button>
      {open && (
        <ul className="mt-2 grid list-disc gap-1 pl-5 text-sm text-ink-2">
          {list.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}
    </section>
  )
}

export type StatusKind = 'ok' | 'warn' | 'idle' | 'err'

const STATUS_WORD: Record<StatusKind, string> = { ok: 'OK', warn: 'Warning', idle: 'Idle', err: 'Error' }

/**
 * A small status dot (theme.css `.status-dot` with an ok, warn, idle or err variant). Colour is never the only signal:
 * pass `showLabel` to show the word next to the dot, otherwise it is exposed to assistive tech as screen reader text.
 */
export function StatusDot({ status = 'idle', label, showLabel = false, className = '' }: {
  status?: StatusKind
  /** Text for the state (default: OK, Warning, Idle, Error). */
  label?: string
  /** Render the label next to the dot. */
  showLabel?: boolean
  className?: string
}) {
  const text = label ?? STATUS_WORD[status]
  return (
    <span data-testid="status-dot" data-status={status} className={`inline-flex items-center gap-1.5 ${className}`}>
      <span aria-hidden="true" className={`status-dot ${status}`} />
      {showLabel ? <span className="text-xs text-ink-2">{text}</span> : <span className="sr-only">{text}</span>}
    </span>
  )
}

export interface MetricTripletItem {
  label: string
  /** Already formatted text or a node. null / undefined renders an em dash, never a made up number. */
  value: ReactNode
  hint?: ReactNode
}

/** Two to four metrics side by side, an eyebrow label over a value, separated by hairline vertical rules (theme.css `.metric-triplet`). */
export function MetricTriplet({ items, className = '', testId = 'metric-triplet' }: { items: readonly MetricTripletItem[]; className?: string; testId?: string }) {
  return (
    <dl data-testid={testId} className={`metric-triplet m-0 ${className}`}>
      {items.map((m) => (
        <div key={m.label} className="min-w-0">
          <dt className="eyebrow">{m.label}</dt>
          <dd className="num m-0 mt-1 text-base text-ink">{m.value ?? '\u2014'}</dd>
          {m.hint != null && <p className="m-0 mt-0.5 text-xs text-muted">{m.hint}</p>}
        </div>
      ))}
    </dl>
  )
}
