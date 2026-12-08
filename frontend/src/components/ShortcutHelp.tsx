import { Keyboard, X } from 'lucide-react'
import { IconButton } from './Button'
import { Dialog } from './Dialog'
import { Icon } from './icons'

export const SHORTCUTS: [string, string][] = [
  ['Ctrl+K', 'Search views and commands'],
  ['Alt+1 to Alt+0', 'Switch view'],
  ['Ctrl+Enter', 'Run the simulation'],
  ['?', 'Show or hide this help'],
  ['Esc', 'Close'],
]

/** The keyboard-shortcut dialog (opened by "?" and the help button). */
export function ShortcutHelp({ onClose }: { onClose: () => void }) {
  return (
    <Dialog onClose={onClose} labelledBy="shortcut-title" initialFocus="button[data-close]">
      <div className="grid gap-4 p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 id="shortcut-title" className="flex items-center gap-2 text-lg font-medium">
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
        <a href="#/intro" data-testid="help-welcome" onClick={onClose} className="text-sm text-accent no-underline hover:underline">
          What is this lab?
        </a>
        <p className="text-xs text-muted">Research and education only. Never places trades. Not investment advice.</p>
      </div>
    </Dialog>
  )
}
