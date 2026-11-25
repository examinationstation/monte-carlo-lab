import { ChevronDown, TriangleAlert } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Icon } from './icons'
import { StatTile } from './StatTile'

/** A labelled number (legacy name; same look as StatTile). null / undefined / NaN is an em dash titled 'undefined'. */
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
  return <StatTile testId="metric-card" label={label} value={value} help={help} unit={unit} nativeTitle />
}

/** The API's statistical warnings. Collapsible; the count is always visible. Renders nothing when empty. */
export function WarningList({ warnings, defaultOpen }: { warnings: readonly string[] | null | undefined; defaultOpen?: boolean }) {
  const list = warnings ?? []
  const [open, setOpen] = useState(defaultOpen ?? list.length <= 3)
  if (list.length === 0) return null
  return (
    <section
      className="glass p-3"
      aria-label="Warnings"
      data-testid="warning-list"
      style={{ borderColor: 'color-mix(in srgb, var(--warn) 55%, transparent)' }}
    >
      <button
        type="button"
        className="flex w-full cursor-pointer items-center justify-between gap-2 text-left text-sm font-semibold text-warn"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="inline-flex items-center gap-2">
          <Icon icon={TriangleAlert} size={16} />
          {list.length} {list.length === 1 ? 'warning' : 'warnings'}
        </span>
        <Icon icon={ChevronDown} size={16} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <ul className="mt-2 grid list-disc gap-1 pl-5 text-sm text-muted">
          {list.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}
    </section>
  )
}
