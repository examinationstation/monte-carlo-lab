import { ChevronDown } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { Icon } from '../icons'
import { FOCUS } from '../styles'

const PREFIX = 'omega-adv:'

function read(key: string | undefined, fallback: boolean): boolean {
  if (!key) return fallback
  try {
    const v = sessionStorage.getItem(PREFIX + key)
    if (v === '1') return true
    if (v === '0') return false
  } catch {
    /* storage unavailable */
  }
  return fallback
}
function write(key: string | undefined, open: boolean) {
  if (!key) return
  try {
    sessionStorage.setItem(PREFIX + key, open ? '1' : '0')
  } catch {
    /* private mode or quota: the state just does not persist */
  }
}

export interface AdvancedProps {
  /** Heading of the toggle (default "Advanced"). */
  title?: string
  /** Muted text next to the title, for example "6 more settings". */
  hint?: ReactNode
  /** Remembers open/closed in sessionStorage under this key (use `<view>-<form>`). Omit for no memory. */
  persistKey?: string
  defaultOpen?: boolean
  children: ReactNode
  className?: string
}

/**
 * A keyboard-accessible disclosure for secondary fields. The children are ALWAYS rendered (hidden while closed),
 * so field state and the submitted request are identical whether it is open or not.
 */
export function Advanced({ title = 'Advanced', hint, persistKey, defaultOpen = false, children, className = '' }: AdvancedProps) {
  const [open, setOpen] = useState(() => read(persistKey, defaultOpen))
  const panel = useId()
  const toggle = () =>
    setOpen((o) => {
      write(persistKey, !o)
      return !o
    })
  return (
    <div className={`rounded-lg border border-line bg-surface ${className}`} data-advanced={open ? 'open' : 'closed'}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={toggle}
        className={`flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-lg border-0 bg-transparent px-3 text-left text-sm font-medium text-ink hover:bg-surface-2 ${FOCUS}`}
      >
        <Icon icon={ChevronDown} size={16} className={`shrink-0 text-muted ${open ? 'rotate-180' : ''}`} />
        <span>{title}</span>
        {hint != null && <span className="min-w-0 truncate text-xs font-normal text-muted">{hint}</span>}
      </button>
      {/* The children stay mounted; closed, the panel is hidden. */}
      <div id={panel} hidden={!open} className="grid min-w-0 gap-4 border-0 border-t border-solid border-line p-3">
        {children}
      </div>
    </div>
  )
}
