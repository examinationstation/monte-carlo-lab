import { ChevronDown } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { Icon } from '../icons'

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
    <div className={`min-w-0 rounded-control border border-line ${className}`} data-advanced={open ? 'open' : 'closed'}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={toggle}
        className="flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-control border-0 bg-transparent px-3 text-left text-sm font-semibold text-ink hover:bg-hover"
      >
        <Icon icon={ChevronDown} size={16} className={`text-accent transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
        <span>{title}</span>
        {hint != null && <span className="min-w-0 truncate text-xs font-normal text-muted">{hint}</span>}
      </button>
      <div id={panel} hidden={!open} className={open ? 'omega-adv-open grid min-w-0 gap-5 border-t border-line p-3' : undefined}>
        {children}
      </div>
    </div>
  )
}
