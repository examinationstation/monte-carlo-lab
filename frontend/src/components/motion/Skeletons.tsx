/**
 * Loading placeholders. Each uses the `.skeleton` class (a token tint with a shimmer that the reduced motion block
 * turns into a static block). Colours come from theme tokens only. No numbers are drawn or written.
 */

export interface SkeletonFanProps {
  /** Height of the box in px (match the chart it stands in for). */
  height: number
  /** Accessible name of the status region (default 'Loading chart'). */
  label?: string
}

/** A static fan silhouette (outer band, inner band, median) where a chart will draw. Announced as a status. */
export function SkeletonFan({ height, label }: SkeletonFanProps) {
  return (
    <div
      role="status"
      aria-label={label ?? 'Loading chart'}
      data-testid="skeleton-fan"
      className="skeleton relative w-full min-w-0 overflow-hidden rounded-lg"
      style={{ height }}
    >
      <svg viewBox="0 0 400 200" preserveAspectRatio="none" aria-hidden="true" focusable="false" className="absolute inset-0 h-full w-full">
        <path d="M0 100 L400 8 L400 192 Z" style={{ fill: 'var(--border)', opacity: 0.45 }} />
        <path d="M0 100 L400 52 L400 148 Z" style={{ fill: 'var(--border-strong)', opacity: 0.5 }} />
        <path d="M0 100 L400 100" style={{ stroke: 'var(--text-3)', strokeWidth: 2, fill: 'none', opacity: 0.6 }} />
      </svg>
    </div>
  )
}

export interface SkeletonStatProps {
  /** How many figure blocks (default 4). */
  count?: number
}

/** Placeholder blocks for a row of KPI figures. */
export function SkeletonStat({ count = 4 }: SkeletonStatProps) {
  return (
    <div role="status" aria-label="Loading figures" data-testid="skeleton-stat" className="grid min-w-0 grid-cols-2 gap-3 md:grid-cols-4">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} aria-hidden="true" className="skeleton h-20 rounded-lg" />
      ))}
    </div>
  )
}

export interface SkeletonTextProps {
  /** Number of lines (default 3). The last line is shorter when there is more than one. */
  lines?: number
  /** CSS width of a full line (default '100%'). */
  width?: string
}

/** Placeholder lines for text that has not arrived. */
export function SkeletonText({ lines = 3, width = '100%' }: SkeletonTextProps) {
  return (
    <div aria-hidden="true" data-testid="skeleton-text" className="grid min-w-0 gap-2">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="skeleton h-3 rounded" style={{ width: i === lines - 1 && lines > 1 ? '60%' : width }} />
      ))}
    </div>
  )
}
