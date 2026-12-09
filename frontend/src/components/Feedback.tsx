import { CircleSlash, Inbox, TriangleAlert, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from './Button'
import { formatDuration, useElapsedSeconds } from './hooks'
import { Icon, type LucideIcon } from './icons'
import { InfoTip } from './Tooltip'

/** Loading placeholder: a block of `lines` bars (or one block of `height` px). `aria-busy` marks the region. */
export function Skeleton({ lines = 1, height = 16, label = 'Loading' }: { lines?: number; height?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} aria-busy="true" data-testid="skeleton" className="grid gap-2">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="skeleton rounded-sm bg-surface-2" style={{ height, width: i === lines - 1 && lines > 1 ? '70%' : '100%' }} />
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

/**
 * What the view shows before it has data: ONE short line (the title) and ONE primary button. Pass one action.
 * The `hint` moves into an info tooltip next to the title when there is an action; with no action (a real notice such
 * as an API message) it stays visible as small muted text, because messages are never removed. No illustration.
 */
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
    <div className="min-w-0" data-testid={testId}>
      <div className="card flex flex-col items-center gap-2 py-8 text-center">
        <Icon icon={icon} size={24} className="text-muted" />
        <div className="flex items-center justify-center gap-1">
          <h2 className="text-sm font-medium text-ink">{title}</h2>
          {hint != null && actions && actions.length > 0 && <InfoTip text={hint} label={`About ${title}`} />}
        </div>
        {hint != null && !(actions && actions.length > 0) && <p className="max-w-prose text-xs text-muted">{hint}</p>}
        {actions && actions.length > 0 && (
          <div className="flex flex-wrap justify-center gap-2">
            {actions.map((a, i) => (
              <Button key={a.label} variant={a.variant ?? (i === 0 ? 'primary' : 'secondary')} icon={a.icon} onClick={a.onClick}>
                {a.label}
              </Button>
            ))}
          </div>
        )}
        {action}
      </div>
    </div>
  )
}

/** Inline error banner (never a modal). Shows the API's `detail` text verbatim. */
export function ErrorState({ title = 'Could not reach the lab server', detail, onRetry }: { title?: string; detail: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="grid gap-1 rounded-md border-l-[3px] border-solid border-loss bg-loss-soft p-3" data-testid="error-state">
      <h2 className="flex items-center gap-2 text-sm font-medium text-ink">
        <Icon icon={TriangleAlert} size={16} className="text-loss" />
        {title}
      </h2>
      <p className="text-xs text-ink-2" style={{ overflowWrap: 'anywhere' }}>
        {detail}
      </p>
      {onRetry && (
        <Button size="sm" className="mt-1 w-fit" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  )
}

export interface JobProgressProps {
  /** 0..100, or null while unknown (shows a sliding segment). */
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

const SLIDE = '@keyframes omega-slide{from{transform:translateX(-100%)}to{transform:translateX(333%)}}@media (prefers-reduced-motion: reduce){.omega-indeterminate{animation:none!important}}'

/**
 * Background job progress: a 4 px bar, percent, elapsed time, estimate and a Cancel button.
 * Mount it while the job runs (the elapsed timer starts on mount). While cancelling it says "Cancelling…".
 */
export function JobProgress({ pct, stage, onCancel, cancelling, estSeconds, label }: JobProgressProps) {
  const elapsed = useElapsedSeconds(true)
  const known = pct != null && Number.isFinite(pct)
  const v = known ? Math.max(0, Math.min(100, pct)) : 0
  const text = cancelling ? 'Cancelling…' : stage || 'Working'
  return (
    <div className="card flex flex-wrap items-center gap-x-4 gap-y-3" data-testid="progress">
      <div className="min-w-[200px] flex-1">
        <div className="mb-2 flex items-baseline justify-between gap-3 text-xs text-ink-2">
          <span className="min-w-0 truncate">
            {label && <strong className="mr-1 font-semibold text-ink">{label}</strong>}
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
          className="h-1 overflow-hidden rounded-sm bg-surface-2"
        >
          {!known && <style>{SLIDE}</style>}
          <div
            className={`h-full rounded-sm bg-accent ${known ? 'transition-[width] duration-(--dur-slow) ease-(--ease-out)' : 'omega-indeterminate'}`}
            style={known ? { width: `${v}%` } : { width: '30%', animation: 'omega-slide 1.2s var(--ease-out) infinite' }}
          />
        </div>
        <div className="num mt-2 text-xs text-muted">
          Elapsed {formatDuration(elapsed)}
          {estSeconds != null && Number.isFinite(estSeconds) && estSeconds > 0 ? ` · estimated ${formatDuration(estSeconds)}` : ''}
        </div>
      </div>
      {onCancel && (
        <Button size="sm" variant="ghost" icon={X} onClick={onCancel} disabled={cancelling} aria-disabled={cancelling}>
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

/** Neutral or warning notice banner: "Cancelled", snapshot banner and similar states. */
export function Notice({
  children, icon = CircleSlash, testId, role = 'status', tone = 'neutral',
}: { children: ReactNode; icon?: LucideIcon; testId?: string; role?: 'status' | 'alert'; tone?: 'neutral' | 'warning' }) {
  const look = tone === 'warning' ? 'border-warning bg-warning-soft' : 'border-line-strong bg-surface-2'
  return (
    <div role={role} data-testid={testId} className={`flex items-start gap-3 rounded-md border-l-[3px] border-solid p-3 text-sm text-ink-2 ${look}`}>
      <Icon icon={icon} size={16} className={`mt-1 shrink-0 ${tone === 'warning' ? 'text-warning' : 'text-muted'}`} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}
