import type { ReactNode } from 'react'
import { ErrorState, MetricTriplet, Skeleton, StatusDot, type StatusKind } from '../../components'

export type DotTone = 'ok' | 'warn' | 'idle' | 'bad'
const KIND: Record<DotTone, StatusKind> = { ok: 'ok', warn: 'warn', idle: 'idle', bad: 'err' }

/** Status dot with its meaning as text for assistive tech (never colour alone). */
export function Dot({ tone, label }: { tone: DotTone; label: string }) {
  return <StatusDot status={KIND[tone]} label={label} />
}

export const EYEBROW = 'eyebrow m-0'

/** A dashboard panel (theme `.panel`, shared hairlines come from `.panel-grid`): eyebrow title with the title glyph and an optional action. */
export function Panel({ title, action, children, className = '', testId, label }: { title?: string; action?: ReactNode; children: ReactNode; className?: string; testId?: string; label?: string }) {
  return (
    <section aria-label={label ?? title} data-testid={testId} className={`panel flex h-full min-h-0 flex-col gap-3 ${className}`}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-3">
          {title ? (
            <h2 className={`${EYEBROW} flex items-center`}>
              <span aria-hidden="true" className="title-glyph" />
              {title}
            </h2>
          ) : <span />}
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

/** Metric triplet with an optional value colour class and test id per item. */
export function Triplet({ items, testId }: { items: { label: string; value: ReactNode; tone?: string; testId?: string }[]; testId?: string }) {
  return (
    <MetricTriplet
      testId={testId}
      items={items.map((it) => ({
        label: it.label,
        value: <span data-testid={it.testId} className={`block whitespace-nowrap ${it.tone ?? ''}`}>{it.value}</span>,
      }))}
    />
  )
}

/** Per panel loading and error states, so one failed endpoint never blanks the page. */
export function PanelSkeleton({ lines = 3, label }: { lines?: number; label: string }) {
  return <Skeleton lines={lines} height={28} label={label} />
}
export function PanelError({ title, onRetry }: { title: string; onRetry?: () => void }) {
  return <ErrorState title={title} detail="The backend may be offline." onRetry={onRetry} />
}
