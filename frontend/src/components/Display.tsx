import { useState, type ReactNode } from 'react'

/** A labelled number. null / undefined / NaN is an em dash with an 'undefined' title (never a made-up 0). */
export function MetricCard({
  label,
  value,
  help,
  unit,
}: {
  label: string
  value: ReactNode | number | null | undefined
  help?: string
  unit?: string
}) {
  const missing = value == null || (typeof value === 'number' && !Number.isFinite(value))
  return (
    <div className="glass p-3" data-testid="metric-card" title={help}>
      <div className="text-xs" style={{ color: 'var(--text-dim)' }}>
        {label}
        {help && (
          <span aria-label={help} role="img" className="ml-1 cursor-help">
            {'ⓘ'}
          </span>
        )}
      </div>
      <div className="text-xl font-semibold" title={missing ? 'undefined' : undefined}>
        {missing ? '—' : value}
        {!missing && unit ? <span className="ml-1 text-sm font-normal">{unit}</span> : null}
      </div>
    </div>
  )
}

/** The API's statistical warnings. Collapsible; the count is always visible. Renders nothing when empty. */
export function WarningList({ warnings, defaultOpen }: { warnings: readonly string[] | null | undefined; defaultOpen?: boolean }) {
  const list = warnings ?? []
  const [open, setOpen] = useState(defaultOpen ?? list.length <= 3)
  if (list.length === 0) return null
  return (
    <section className="glass p-3" aria-label="Warnings" data-testid="warning-list" style={{ borderColor: 'var(--c1)' }}>
      <button
        type="button"
        className="flex w-full cursor-pointer items-center justify-between text-left text-sm font-semibold"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span>
          <span aria-hidden="true">{'⚠ '}</span>
          {list.length} {list.length === 1 ? 'warning' : 'warnings'}
        </span>
        <span aria-hidden="true">{open ? '−' : '+'}</span>
      </button>
      {open && (
        <ul className="mt-2 grid list-disc gap-1 pl-5 text-sm" style={{ color: 'var(--text-dim)' }}>
          {list.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}
    </section>
  )
}
