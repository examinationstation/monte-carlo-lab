import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { STATIC_SHORTCUTS, listShortcuts, subscribeShortcuts, type ShortcutGroup } from '../state/shortcuts'
import { IconButton } from './Button'
import { Dialog } from './Dialog'
import { KBD } from './styles'

/** Static shortcuts as [keys, label] pairs (kept for callers that list them without the live registry). */
export const SHORTCUTS: [string, string][] = STATIC_SHORTCUTS.map((s) => [s.keys, s.label])

const GROUPS: ShortcutGroup[] = ['General', 'Simulator']

/** The keyboard-shortcut dialog (opened by "?" and the help button). Lists the live shortcut registry, grouped. */
export function ShortcutHelp({ onClose }: { onClose: () => void }) {
  const [items, setItems] = useState(() => listShortcuts())
  useEffect(() => {
    setItems(listShortcuts())
    return subscribeShortcuts(() => setItems(listShortcuts()))
  }, [])
  return (
    <Dialog onClose={onClose} labelledBy="shortcut-title" initialFocus="button[data-close]">
      <div className="grid gap-4 p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 id="shortcut-title" className="text-base font-semibold text-ink">
            Keyboard shortcuts
          </h2>
          <span data-close-wrap>
            <IconButton icon={X} label="Close" data-close onClick={onClose} />
          </span>
        </div>
        {GROUPS.map((g) => {
          const rows = items.filter((s) => s.group === g)
          if (rows.length === 0) return null
          return (
            <section key={g} aria-label={`${g} shortcuts`} data-testid={`shortcut-group-${g.toLowerCase()}`} className="grid gap-2">
              <h3 className="m-0 text-xs font-medium text-muted">{g}</h3>
              <dl className="m-0 grid gap-3 text-sm">
                {rows.map((s) => (
                  <div key={`${s.keys}-${s.label}`} className="grid gap-1 sm:grid-cols-[11rem_1fr] sm:gap-3">
                    <dt>
                      <kbd className={`${KBD} inline-flex`}>{s.keys}</kbd>
                    </dt>
                    <dd className="m-0 text-ink-2">{s.label}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )
        })}
        <a href="#/intro" data-testid="help-welcome" onClick={onClose} className="text-sm text-accent hover:underline">
          What is this lab?
        </a>
        <p className="text-xs text-muted">Research and education only. Never places trades. Not investment advice.</p>
      </div>
    </Dialog>
  )
}
