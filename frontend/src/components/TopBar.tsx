import { CircleHelp, LoaderCircle, Menu, Search } from 'lucide-react'
import { ApiHealth } from './ApiHealth'
import { Brand } from './Brand'
import { IconButton } from './Button'
import { Icon } from './icons'
import { useScrolled } from './motion/scroll'
import { SymbolPicker } from './SymbolPicker'
import { ThemeToggle } from './ThemeToggle'

export interface TopBarProps {
  isMobile: boolean
  drawerOpen: boolean
  onMenu: () => void
  onHelp: () => void
  onPalette: () => void
  symbol: string
  onSymbol: (s: string) => void
  /** Running background job (label + percent), shown as a pill. */
  indicator?: { label: string; pct: number | null } | null
  /** Show the "Ctrl+Enter to run" hint (Path Fan view). */
  runHint?: boolean
}

/** Sticky top bar: menu (mobile), ticker picker, job indicator, palette, API health, theme toggle, help. */
export function TopBar({ isMobile, drawerOpen, onMenu, onHelp, onPalette, symbol, onSymbol, indicator, runHint }: TopBarProps) {
  // Stronger glass and a slightly shorter bar once the page has scrolled 24 px.
  const compact = useScrolled(24)
  return (
    <header
      data-compact={compact}
      data-testid="top-bar"
      className={`glass-bar sticky top-0 z-30 flex items-center gap-2 px-3 sm:gap-3 sm:px-5 ${compact ? 'h-14' : 'h-16'}`}
    >
      {isMobile && (
        <>
          <IconButton icon={Menu} label="Open navigation" aria-expanded={drawerOpen} aria-controls="app-sidebar" onClick={onMenu} />
          <span className="hidden min-[420px]:inline-flex">
            <Brand compact />
          </span>
        </>
      )}
      <SymbolPicker value={symbol} onChange={onSymbol} />
      <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
        {indicator && (
          <span
            role="status"
            data-testid="job-indicator"
            className="hidden h-8 items-center gap-1.5 rounded-full border border-cyan/40 bg-cyan/10 px-3 text-xs font-semibold text-accent sm:inline-flex"
          >
            <Icon icon={LoaderCircle} size={14} className="animate-spin" />
            {indicator.label}
            {indicator.pct != null ? ` ${Math.round(indicator.pct)}%` : '...'}
          </span>
        )}
        {runHint && <span className="hidden text-xs text-muted lg:inline">Ctrl+Enter to run</span>}
        <button
          type="button"
          onClick={onPalette}
          aria-label="Open command palette"
          className="btn btn-sm gap-2 text-muted max-sm:size-9 max-sm:min-h-9 max-sm:px-0"
        >
          <Icon icon={Search} size={15} />
          <span className="hidden lg:inline">Search</span>
          <span className="kbd hidden sm:inline">Ctrl K</span>
        </button>
        <ApiHealth />
        <ThemeToggle />
        <span className="hidden sm:inline-flex">
          <IconButton icon={CircleHelp} label="Keyboard shortcuts" tip="Keyboard shortcuts (?)" onClick={onHelp} />
        </span>
      </div>
    </header>
  )
}
