import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { Icon, type LucideIcon } from '../../components'

/**
 * A collapsible form group (native <details>, so it works without JS state and with the keyboard), drawn as a small
 * glass plate. The summary line shows the current values so a closed section still tells you what is set.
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
    <details open={defaultOpen || undefined} className="group glass min-w-0" data-testid={testId}>
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3.5 py-3 text-sm font-semibold marker:hidden [&::-webkit-details-marker]:hidden">
        {icon && (
          <span className="coin !size-7 shrink-0" aria-hidden="true">
            <Icon icon={icon} size={14} />
          </span>
        )}
        <span>{title}</span>
        {summary != null && <span className="num min-w-0 truncate text-xs font-normal text-muted">{summary}</span>}
        <Icon icon={ChevronDown} size={16} className="ml-auto shrink-0 text-muted transition-transform group-open:rotate-180" />
      </summary>
      <div className="grid min-w-0 gap-3 border-t border-dashed border-line-strong px-3.5 py-3.5">
        {help != null && <p className="text-xs text-muted">{help}</p>}
        {children}
      </div>
    </details>
  )
}
