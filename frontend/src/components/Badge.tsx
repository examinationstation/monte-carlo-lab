import { Info, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { Icon, type LucideIcon } from './icons'

export type Tone = 'neutral' | 'accent' | 'up' | 'down' | 'warn' | 'info'

/** Tailwind classes per tone: text colour, tinted background and hairline border (all token-based, AA in both themes). */
export const TONE_CLASS: Record<Tone, string> = {
  neutral: 'text-muted bg-hover border-line-strong',
  accent: 'text-accent bg-cyan/15 border-cyan/40',
  up: 'text-up bg-up/15 border-up/35',
  down: 'text-down bg-down/15 border-down/35',
  warn: 'text-warn bg-warn/15 border-warn/40',
  info: 'text-info bg-info/15 border-info/35',
}

/** Text colour class for a tone (used by StatTile values and icons). */
export const TONE_TEXT: Record<Tone, string> = {
  neutral: 'text-ink', accent: 'text-accent', up: 'text-up', down: 'text-down', warn: 'text-warn', info: 'text-info',
}

/** Small status label: icon + text, rounded pill. */
export function Badge({ tone = 'neutral', icon, children, title, className = '' }: { tone?: Tone; icon?: LucideIcon; children: ReactNode; title?: string; className?: string }) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold leading-5 ${TONE_CLASS[tone]} ${className}`}
    >
      {icon && <Icon icon={icon} size={12} />}
      {children}
    </span>
  )
}

/** The mandatory marker for synthetic data. Render it wherever the API says `is_sample`. */
export function SampleBadge({ className = '' }: { className?: string }) {
  return (
    <Badge tone="warn" title="Synthetic sample data, not real market prices" className={`tracking-wider ${className}`}>
      SAMPLE
    </Badge>
  )
}

/** The "research only" notice chip every page header carries. */
export function AdviceChip() {
  return (
    <Badge tone="neutral" icon={Info}>
      Research only · not investment advice
    </Badge>
  )
}

/** Pill button: a filter, a ticker shortcut or a removable tag. */
export function Chip({
  children, selected, onClick, icon, onRemove, removeLabel = 'Remove', disabled, mono, title,
}: {
  children: ReactNode
  selected?: boolean
  onClick?: () => void
  icon?: LucideIcon
  onRemove?: () => void
  removeLabel?: string
  disabled?: boolean
  /** Use the monospace font (tickers). */
  mono?: boolean
  title?: string
}) {
  const body = (
    <>
      {icon && <Icon icon={icon} size={13} />}
      {children}
    </>
  )
  const base = `inline-flex items-center gap-1 rounded-full border px-2.5 text-xs font-semibold leading-7 transition-colors ${mono ? 'font-mono' : ''}`
  const look = selected ? 'border-cyan/60 bg-cyan/15 text-accent' : 'border-line-strong bg-transparent text-muted hover:border-cyan/50 hover:text-ink'
  return (
    <span className="inline-flex items-center">
      {onClick ? (
        <button type="button" title={title} disabled={disabled} aria-pressed={selected} onClick={onClick} className={`${base} ${look} cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${onRemove ? 'rounded-r-none border-r-0' : ''}`}>
          {body}
        </button>
      ) : (
        <span title={title} className={`${base} ${look} ${onRemove ? 'rounded-r-none border-r-0' : ''}`}>{body}</span>
      )}
      {onRemove && (
        <button type="button" aria-label={removeLabel} onClick={onRemove} className={`inline-grid cursor-pointer place-items-center rounded-r-full border px-1.5 leading-7 ${look} rounded-l-none`}>
          <Icon icon={X} size={12} />
        </button>
      )}
    </span>
  )
}
