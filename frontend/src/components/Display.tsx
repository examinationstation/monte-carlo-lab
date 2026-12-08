import { ChevronDown, TriangleAlert } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Icon } from './icons'
import { FOCUS } from './styles'
import { StatCard } from './StatCard'

/** A labelled number (legacy name; same look as StatCard). null / undefined / NaN reads "Not available". */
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
  return <StatCard testId="metric-card" label={label} value={value} help={help} unit={unit} nativeTitle />
}

/** The API's statistical warnings. Collapsible; the count is always visible. Renders nothing when empty. */
export function WarningList({ warnings, defaultOpen }: { warnings: readonly string[] | null | undefined; defaultOpen?: boolean }) {
  const list = warnings ?? []
  const [open, setOpen] = useState(defaultOpen ?? list.length <= 3)
  if (list.length === 0) return null
  return (
    <section className="rounded-md border-l-[3px] border-solid border-warning bg-warning-soft p-3" aria-label="Warnings" data-testid="warning-list">
      <button
        type="button"
        className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-sm border-0 bg-transparent p-0 text-left text-sm font-medium text-warning ${FOCUS}`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="inline-flex items-center gap-2">
          <Icon icon={TriangleAlert} size={16} />
          {list.length} {list.length === 1 ? 'warning' : 'warnings'}
        </span>
        <Icon icon={ChevronDown} size={16} className={open ? 'rotate-180' : ''} />
      </button>
      {open && (
        <ul className="mt-2 grid list-disc gap-1 pl-5 text-sm text-ink-2">
          {list.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}
    </section>
  )
}
