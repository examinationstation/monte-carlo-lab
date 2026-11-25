import type { CSSProperties, ReactNode } from 'react'

const shimmer: CSSProperties = {
  background: 'linear-gradient(90deg, var(--panel) 25%, var(--panel-border) 50%, var(--panel) 75%)',
  backgroundSize: '200% 100%',
  animation: 'omega-shimmer 1.4s linear infinite',
  borderRadius: 8,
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

/** What the view shows before it has data: say what to do next. */
export function EmptyState({ title, hint, action }: { title: string; hint?: ReactNode; action?: ReactNode }) {
  return (
    <div className="glass grid place-items-center gap-2 p-8 text-center" data-testid="empty-state">
      <h2 className="text-base font-semibold">{title}</h2>
      {hint != null && (
        <p className="max-w-prose text-sm" style={{ color: 'var(--text-dim)' }}>
          {hint}
        </p>
      )}
      {action}
    </div>
  )
}

/** Shows the API's `detail` text verbatim. */
export function ErrorState({ title = 'Something went wrong', detail, onRetry }: { title?: string; detail: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="glass grid gap-2 p-5" style={{ borderColor: 'var(--c6)' }} data-testid="error-state">
      <h2 className="text-base font-semibold">
        <span aria-hidden="true">{'⚠ '}</span>
        {title}
      </h2>
      <p className="text-sm" style={{ color: 'var(--text-dim)', overflowWrap: 'anywhere' }}>
        {detail}
      </p>
      {onRetry && (
        <button type="button" className="glass w-fit cursor-pointer px-3 py-1 text-sm" style={{ color: 'var(--accent)' }} onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  )
}

/** Progress bar with an optional Cancel button. pct is 0..100. */
export function ProgressBar({ pct, stage, onCancel, cancelling }: { pct: number | null; stage?: string; onCancel?: () => void; cancelling?: boolean }) {
  const known = pct != null && Number.isFinite(pct)
  const v = known ? Math.max(0, Math.min(100, pct)) : 0
  return (
    <div className="glass flex flex-wrap items-center gap-3 p-3" data-testid="progress">
      <div className="min-w-[160px] flex-1">
        <div className="mb-1 flex justify-between text-xs" style={{ color: 'var(--text-dim)' }}>
          <span>{cancelling ? 'Cancelling…' : stage || 'Working'}</span>
          <span>{known ? `${Math.round(v)}%` : '...'}</span>
        </div>
        <div
          role="progressbar"
          aria-label={stage || 'Progress'}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={known ? Math.round(v) : undefined}
          style={{ height: 8, borderRadius: 4, background: 'var(--panel-border)', overflow: 'hidden' }}
        >
          <div style={{ width: known ? `${v}%` : '35%', height: '100%', background: 'var(--accent)', transition: 'width 0.2s' }} />
        </div>
      </div>
      {onCancel && (
        <button type="button" className="glass cursor-pointer px-3 py-1 text-sm" onClick={onCancel} disabled={cancelling} aria-disabled={cancelling}>
          {cancelling ? 'Cancelling…' : 'Cancel'}
        </button>
      )}
    </div>
  )
}
