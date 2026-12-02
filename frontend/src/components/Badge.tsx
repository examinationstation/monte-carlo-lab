import { Info, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { Icon, type LucideIcon } from './icons'

export type Tone = 'neutral' | 'accent' | 'up' | 'down' | 'warn' | 'info'

/**
 * Tailwind classes per tone: text colour, a SOLID tinted background (15% of the tone over the surface, so contrast does not
 * depend on whatever glass or tint the badge sits on) and a hairline border. AA in both themes (tests/shell/tokens.test.ts).
 */
export const TONE_CLASS: Record<Tone, string> = {
  neutral: 'text-muted bg-[color-mix(in_srgb,var(--text-dim)_12%,var(--surface))] border-line-strong',
  accent: 'text-accent bg-[color-mix(in_srgb,var(--accent)_15%,var(--surface))] border-cyan/40',
  up: 'text-up bg-[color-mix(in_srgb,var(--up)_15%,var(--surface))] border-up/35',
  down: 'text-down bg-[color-mix(in_srgb,var(--down)_15%,var(--surface))] border-down/35',
  warn: 'text-warn bg-[color-mix(in_srgb,var(--warn)_15%,var(--surface))] border-warn/40',
  info: 'text-info bg-[color-mix(in_srgb,var(--info)_15%,var(--surface))] border-info/35',
}

/** Text colour class for a tone (used by StatTile values and icons). */
export const TONE_TEXT: Record<Tone, string> = {
  neutral: 'text-ink', accent: 'text-accent', up: 'text-up', down: 'text-down', warn: 'text-warn', info: 'text-info',
}

/** Small status label: icon + text, rounded pill. */
export function Badge({ tone = 'neutral', icon, children, title, className = '', wrap = false }: { tone?: Tone; icon?: LucideIcon; children: ReactNode; title?: string; className?: string; /** Let long text wrap (default: one line). */ wrap?: boolean }) {
  return (
    <span
      title={title}
      className={`inline-flex max-w-full items-center gap-1 ${wrap ? 'whitespace-normal' : 'whitespace-nowrap'} rounded-full border px-2.5 py-0.5 text-xs font-medium leading-5 ${TONE_CLASS[tone]} ${className}`}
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

/** The "Research only" pill every page header carries (Wave 11: two words; the title attribute holds the full notice, and the footer says "Not investment advice" on every page). */
export function AdviceChip() {
  return (
    <Badge tone="neutral" icon={Info} wrap title="Research and education only. Not investment advice. This lab never places trades.">
      Research only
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
  const look = selected ? 'border-cyan/60 bg-[color-mix(in_srgb,var(--accent)_15%,var(--surface))] text-accent' : 'border-line-strong bg-transparent text-muted hover:border-cyan/50 hover:text-ink'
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
