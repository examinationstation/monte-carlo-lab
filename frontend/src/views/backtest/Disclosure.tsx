import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { Icon, type LucideIcon } from '../../components'

/**
 * A collapsible form group (native <details>, so it works without JS state and with the keyboard).
 * The summary line shows the current values so a closed section still tells you what is set.
 * Children stay in the DOM while closed.
 */
export function Disclosure({
  title, icon, summary, help, defaultOpen = false, testId, children,
}: {
  title: string
  icon?: LucideIcon
  /** Short readout of the current values, shown when closed. */
  summary?: ReactNode
  help?: ReactNode
  defaultOpen?: boolean
  testId?: string
  children: ReactNode
}) {
  return (
    <details open={defaultOpen || undefined} className="group min-w-0 rounded-control border border-line bg-hover/40" data-testid={testId}>
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-control px-3 py-2.5 text-sm font-semibold marker:hidden [&::-webkit-details-marker]:hidden">
        {icon && <Icon icon={icon} size={16} className="shrink-0 text-accent" />}
        <span>{title}</span>
        {summary != null && <span className="num min-w-0 truncate text-xs font-normal text-muted">{summary}</span>}
        <Icon icon={ChevronDown} size={16} className="ml-auto shrink-0 text-muted transition-transform group-open:rotate-180" />
      </summary>
      <div className="grid min-w-0 gap-3 border-t border-line px-3 py-3">
        {help != null && <p className="text-xs text-muted">{help}</p>}
        {children}
      </div>
    </details>
  )
}
