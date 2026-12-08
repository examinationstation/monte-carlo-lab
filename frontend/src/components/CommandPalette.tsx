import { CornerDownLeft, Search } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Dialog } from './Dialog'
import { Icon, type LucideIcon } from './icons'

export interface PaletteItem {
  id: string
  label: string
  /** Group heading, for example "Go to", "Theme", "Actions". */
  group: string
  icon?: LucideIcon
  /** Extra words that should match (synonyms). */
  keywords?: string
  /** Shown on the right, for example "Alt+3". */
  hint?: string
  run: () => void
}

/** Score for subsequence-style matching: higher is better, 0 means no match. */
export function matchScore(query: string, item: Pick<PaletteItem, 'label' | 'keywords' | 'group'>): number {
  const q = query.trim().toLowerCase()
  if (!q) return 1
  const label = item.label.toLowerCase()
  const hay = `${label} ${(item.keywords ?? '').toLowerCase()} ${item.group.toLowerCase()}`
  if (label === q) return 100
  if (label.startsWith(q)) return 80
  if (label.includes(q)) return 60
  if (q.split(/\s+/).every((w) => hay.includes(w))) return 40
  // in-order characters of the label ("bt" -> "Backtest Studio")
  let i = 0
  for (const ch of label) if (ch === q[i]) i++
  return i === q.length ? 20 : 0
}

/** Ctrl+K command palette: type to filter, Up/Down to move, Enter to run, Esc to close. */
export function CommandPalette({ items, onClose }: { items: PaletteItem[]; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [idx, setIdx] = useState(0)
  const listId = useId()
  const listRef = useRef<HTMLUListElement>(null)
  const closeRef = useRef<((after?: () => void) => void) | null>(null)

  const results = useMemo(
    () =>
      items
        .map((it, order) => ({ it, s: matchScore(q, it), order }))
        .filter((r) => r.s > 0)
        .sort((a, b) => b.s - a.s || a.order - b.order)
        .map((r) => r.it),
    [items, q],
  )
  useEffect(() => setIdx(0), [q])
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [idx])

  const run = (it: PaletteItem | undefined) => {
    if (!it) return
    // Let the dialog exit and unmount (and restore focus) first, so commands that move focus win.
    if (closeRef.current) closeRef.current(it.run)
    else {
      onClose()
      setTimeout(it.run, 0)
    }
  }

  let lastGroup = ''
  return (
    <Dialog onClose={onClose} closeRef={closeRef} label="Command palette" align="top" width="max-w-xl" initialFocus="input">
      <div className="flex items-center gap-3 border-b border-line px-4">
        <Icon icon={Search} size={18} className="text-muted" />
        <input
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={results[idx] ? `${listId}-${idx}` : undefined}
          aria-label="Search commands"
          autoComplete="off"
          spellCheck={false}
          placeholder="Search views and commands"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setIdx((i) => Math.min(results.length - 1, i + 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setIdx((i) => Math.max(0, i - 1))
            } else if (e.key === 'Enter') {
              e.preventDefault()
              run(results[idx])
            }
          }}
          className="h-14 w-full bg-transparent text-base text-ink outline-none placeholder:text-muted"
        />
        <span className="kbd shrink-0">Esc</span>
      </div>
      <ul ref={listRef} id={listId} role="listbox" aria-label="Commands" className="max-h-[50vh] overflow-auto p-2">
        {results.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">No matching command.</li>}
        {results.map((it, i) => {
          const header = it.group !== lastGroup
          lastGroup = it.group
          return (
            <li key={it.id} role="presentation">
              {header && q.trim() === '' && <p className="px-3 pb-1 pt-3 text-xs font-semibold uppercase tracking-wider text-muted">{it.group}</p>}
              <div
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === idx}
                className={`flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm ${i === idx ? 'bg-hover text-ink' : 'text-ink'}`}
                style={i === idx ? { boxShadow: 'inset 2px 0 0 var(--accent-1)' } : undefined}
                onMouseMove={() => setIdx(i)}
                onClick={() => run(it)}
              >
                {it.icon && <Icon icon={it.icon} size={17} className="shrink-0 text-accent" />}
                <span className="min-w-0 flex-1 truncate">{it.label}</span>
                {it.hint && <span className="kbd shrink-0">{it.hint}</span>}
                {i === idx && <Icon icon={CornerDownLeft} size={14} className="shrink-0 text-muted" />}
              </div>
            </li>
          )
        })}
      </ul>
    </Dialog>
  )
}
