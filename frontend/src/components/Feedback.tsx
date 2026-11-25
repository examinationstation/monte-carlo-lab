import { CircleSlash, Inbox, TriangleAlert, X } from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'
import { Button } from './Button'
import { formatDuration, useElapsedSeconds } from './hooks'
import { Icon, type LucideIcon } from './icons'
import { Reveal } from './motion/Reveal'
import { Tilt } from './motion/Tilt'

const shimmer: CSSProperties = {
  background: 'linear-gradient(90deg, var(--panel) 25%, var(--panel-border) 50%, var(--panel) 75%)',
  backgroundSize: '200% 100%',
  animation: 'omega-shimmer 1.4s linear infinite',
  borderRadius: 10,
}

/** Loading placeholder: a block of `lines` bars (or one block of `height` px). */
export function Skeleton({ lines = 1, height = 16, label = 'Loading' }: { lines?: number; height?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} data-testid="skeleton" className="grid gap-2">
      <style>{'@keyframes omega-shimmer{from{background-position:200% 0}to{background-position:-200% 0}}'}</style>
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} style={{ ...shimmer, height, width: i === lines - 1 && lines > 1 ? '70%' : '100%' }} />
      ))}
    </div>
  )
}

export interface EmptyAction {
  label: string
  onClick: () => void
  icon?: LucideIcon
  /** The first action is primary by default. */
  variant?: 'primary' | 'secondary'
}

/** What the view shows before it has data: say what to do next, and offer quick-start buttons. */
export function EmptyState({
  title, hint, action, icon = Inbox, actions, testId = 'empty-state',
}: {
  title: string
  hint?: ReactNode
  /** Free-form node (legacy). Prefer `actions`. */
  action?: ReactNode
  icon?: LucideIcon
  /** Quick-start buttons, for example "Try SPY, 1 year". */
  actions?: EmptyAction[]
  testId?: string
}) {
  return (
    <Reveal>
    <Tilt max={2.5} className="glass grid place-items-center gap-3 px-6 py-10 text-center" data-testid={testId}>
      <span className="grid size-14 place-items-center rounded-2xl border border-line-strong bg-hover text-accent" aria-hidden="true">
        <Icon icon={icon} size={26} />
      </span>
      <h2 className="text-lg font-semibold">{title}</h2>
      {hint != null && <p className="max-w-prose text-sm text-muted">{hint}</p>}
      {actions && actions.length > 0 && (
        <div className="flex flex-wrap justify-center gap-2 pt-1">
          {actions.map((a, i) => (
            <Button key={a.label} variant={a.variant ?? (i === 0 ? 'primary' : 'secondary')} icon={a.icon} onClick={a.onClick}>
              {a.label}
            </Button>
          ))}
        </div>
      )}
      {action}
    </Tilt>
    </Reveal>
  )
}

/** Shows the API's `detail` text verbatim. */
export function ErrorState({ title = 'Something went wrong', detail, onRetry }: { title?: string; detail: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="glass grid gap-2 border-down/50 p-5" style={{ borderColor: 'color-mix(in srgb, var(--down) 55%, transparent)' }} data-testid="error-state">
      <h2 className="flex items-center gap-2 text-base font-semibold text-down">
        <Icon icon={TriangleAlert} size={18} />
        {title}
      </h2>
      <p className="text-sm text-muted" style={{ overflowWrap: 'anywhere' }}>
        {detail}
      </p>
      {onRetry && (
        <Button size="sm" className="w-fit" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  )
}

export interface JobProgressProps {
  /** 0..100, or null while unknown (shows a moving bar). */
  pct: number | null
  /** What the job is doing right now ("Fitting models"). */
  stage?: string
  onCancel?: () => void
  cancelling?: boolean
  /** Estimated total seconds (from the /estimate endpoint), shown next to the elapsed time. */
  estSeconds?: number | null
  /** Short heading, for example "Backtest". */
  label?: string
}

/**
 * Background-job progress: bar, percent, elapsed time, estimate and a Cancel button.
 * Mount it while the job runs (the elapsed timer starts on mount). While cancelling it says "Cancelling…".
 */
export function JobProgress({ pct, stage, onCancel, cancelling, estSeconds, label }: JobProgressProps) {
  const elapsed = useElapsedSeconds(true)
  const known = pct != null && Number.isFinite(pct)
  const v = known ? Math.max(0, Math.min(100, pct)) : 0
  const text = cancelling ? 'Cancelling…' : stage || 'Working'
  return (
    <div className="glass flex flex-wrap items-center gap-x-4 gap-y-3 p-4" data-testid="progress">
      <div className="min-w-[200px] flex-1">
        <div className="mb-2 flex items-baseline justify-between gap-3 text-xs text-muted">
          <span className="min-w-0 truncate">
            {label && <strong className="mr-1.5 font-semibold text-ink">{label}</strong>}
            {text}
          </span>
          <span className="num shrink-0 text-ink">{known ? `${Math.round(v)}%` : '...'}</span>
        </div>
        <div
          role="progressbar"
          aria-label={stage || label || 'Progress'}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={known ? Math.round(v) : undefined}
          className="h-2 overflow-hidden rounded-full bg-hover"
        >
          <div
            className="h-full rounded-full"
            style={{
              width: known ? `${v}%` : '35%',
              background: 'var(--grad)',
              transition: 'width 0.25s ease',
              animation: known ? undefined : 'omega-pulse 1.2s ease-in-out infinite',
            }}
          />
        </div>
        <div className="num mt-2 text-xs text-muted">
          Elapsed {formatDuration(elapsed)}
          {estSeconds != null && Number.isFinite(estSeconds) && estSeconds > 0 ? ` · estimated ${formatDuration(estSeconds)}` : ''}
        </div>
      </div>
      {onCancel && (
        <Button size="sm" icon={X} onClick={onCancel} disabled={cancelling} aria-disabled={cancelling}>
          {cancelling ? 'Cancelling…' : 'Cancel'}
        </Button>
      )}
    </div>
  )
}

/** Legacy name for JobProgress (same props, `pct` 0..100). */
export function ProgressBar(props: { pct: number | null; stage?: string; onCancel?: () => void; cancelling?: boolean }) {
  return <JobProgress {...props} />
}

/** Neutral notice panel for "Cancelled" and similar states. */
export function Notice({ children, icon = CircleSlash, testId, role = 'status' }: { children: ReactNode; icon?: LucideIcon; testId?: string; role?: 'status' | 'alert' }) {
  return (
    <div role={role} data-testid={testId} className="glass flex items-start gap-3 p-4 text-sm text-muted">
      <Icon icon={icon} size={18} className="mt-0.5 shrink-0 text-accent" />
      <div className="min-w-0">{children}</div>
    </div>
  )
}
