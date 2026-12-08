import { Info, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { Icon, type LucideIcon } from './icons'
import { FOCUS, MOTION } from './styles'

/** Wave 13 tones are neutral, accent, gain, loss and warning. The Wave 12 names (up, down, warn, info) are accepted until 13c. */
export type Tone = 'neutral' | 'accent' | 'gain' | 'loss' | 'warning' | 'up' | 'down' | 'warn' | 'info'

type CanonTone = 'neutral' | 'accent' | 'gain' | 'loss' | 'warning'

/** Map any accepted tone name to its Wave 13 name. */
export function canonTone(t: Tone): CanonTone {
  return t === 'up' ? 'gain' : t === 'down' ? 'loss' : t === 'warn' ? 'warning' : t === 'info' ? 'accent' : t
}

const CHIP: Record<CanonTone, string> = {
  neutral: 'bg-surface-2 text-ink-2',
  accent: 'bg-accent-soft text-accent',
  gain: 'bg-gain-soft text-gain',
  loss: 'bg-loss-soft text-loss',
  warning: 'bg-warning-soft text-warning',
}

const TEXT: Record<CanonTone, string> = { neutral: 'text-ink', accent: 'text-accent', gain: 'text-gain', loss: 'text-loss', warning: 'text-warning' }

/** Soft background plus strong text per tone (contrast measured in tests/shell/tokens.test.ts). */
export const TONE_CLASS: Record<Tone, string> = {
  ...CHIP,
  up: CHIP.gain, down: CHIP.loss, warn: CHIP.warning, info: CHIP.accent,
}

/** Text colour class for a tone (used by StatCard values and icons). */
export const TONE_TEXT: Record<Tone, string> = {
  ...TEXT,
  up: TEXT.gain, down: TEXT.loss, warn: TEXT.warning, info: TEXT.accent,
}

/** Small status label: optional icon + text, 4 px radius. */
export function Badge({ tone = 'neutral', icon, children, title, className = '', wrap = false }: { tone?: Tone; icon?: LucideIcon; children: ReactNode; title?: string; className?: string; /** Let long text wrap (default: one line). */ wrap?: boolean }) {
  return (
    <span
      title={title}
      className={`inline-flex max-w-full items-center gap-1 ${wrap ? 'whitespace-normal' : 'whitespace-nowrap'} rounded-sm px-2 py-0.5 text-xs font-medium ${TONE_CLASS[tone]} ${className}`}
    >
      {icon && <Icon icon={icon} size={12} />}
      {children}
    </span>
  )
}

/** The mandatory marker for synthetic data. Render it wherever the API says `is_sample`. */
export function SampleBadge({ className = '' }: { className?: string }) {
  return (
    <Badge tone="warning" title="Synthetic sample data, not real market prices" className={className}>
      SAMPLE
    </Badge>
  )
}

/** The "Research only" chip every page header carries (the title attribute holds the full notice; the footer repeats it on every page). */
export function AdviceChip() {
  return (
    <Badge tone="neutral" icon={Info} wrap title="Research and education only. Not investment advice. This lab never places trades.">
      Research only
    </Badge>
  )
}

/** A filter, a ticker shortcut or a removable tag. */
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
  const base = `inline-flex h-7 items-center gap-1 rounded-sm border px-2 text-xs font-medium ${MOTION} ${FOCUS} ${mono ? 'font-mono' : ''}`
  const look = selected ? 'border-transparent bg-accent-soft text-accent' : 'border-control bg-transparent text-ink-2 hover:bg-surface-2 hover:text-ink'
  return (
    <span className="inline-flex items-center">
      {onClick ? (
        <button type="button" title={title} disabled={disabled} aria-pressed={selected} onClick={onClick} className={`${base} ${look} cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 ${onRemove ? 'rounded-r-none border-r-0' : ''}`}>
          {body}
        </button>
      ) : (
        <span title={title} className={`${base} ${look} ${onRemove ? 'rounded-r-none border-r-0' : ''}`}>{body}</span>
      )}
      {onRemove && (
        <button type="button" aria-label={removeLabel} onClick={onRemove} className={`inline-grid h-7 cursor-pointer place-items-center rounded-sm rounded-l-none border px-1.5 ${MOTION} ${FOCUS} ${look}`}>
          <Icon icon={X} size={12} />
        </button>
      )}
    </span>
  )
}
