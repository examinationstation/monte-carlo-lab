import { Keyboard, X } from 'lucide-react'
import { IconButton } from './Button'
import { Dialog } from './Dialog'
import { Icon } from './icons'

export const SHORTCUTS: [string, string][] = [
  ['Ctrl+K', 'Open the command palette: jump to any view, switch theme, change ticker'],
  ['Alt+1 ... Alt+9, Alt+0', 'Switch view (Path Fan, Distribution, Engine Compare, Convergence, Regime, Forecast Lab, Backtest Studio, Optimiser, Run History, Console)'],
  ['Ctrl+Enter', 'Run the simulation (Path Fan view)'],
  ['?', 'Show or hide this help'],
  ['Esc', 'Close this help or the palette'],
]

/** The keyboard-shortcut dialog (opened by "?" and the help button). */
export function ShortcutHelp({ onClose }: { onClose: () => void }) {
  return (
    <Dialog onClose={onClose} labelledBy="shortcut-title" initialFocus="button[data-close]">
      <div className="grid gap-4 p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 id="shortcut-title" className="flex items-center gap-2 text-lg font-semibold">
            <Icon icon={Keyboard} size={20} className="text-accent" />
            Keyboard shortcuts
          </h2>
          <span data-close-wrap>
            <IconButton icon={X} label="Close" data-close onClick={onClose} />
          </span>
        </div>
        <dl className="grid gap-3 text-sm">
          {SHORTCUTS.map(([k, d]) => (
            <div key={k} className="grid gap-1 sm:grid-cols-[11rem_1fr] sm:gap-3">
              <dt>
                <kbd className="kbd">{k}</kbd>
              </dt>
              <dd className="text-muted">{d}</dd>
            </div>
          ))}
        </dl>
        <p className="text-xs text-muted">
          Very large simulations run in the background and can be cancelled. Cancelling a synchronous run stops the request, but the server may stay busy until it finishes.
        </p>
        <p className="text-xs text-muted">Research and education tool. It never places trades and is not investment advice.</p>
      </div>
    </Dialog>
  )
}
