import { Search } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { api, type SymbolHit } from '../api/client'
import { useUiStore } from '../state/uiStore'
import { Chip } from './Badge'
import { Icon } from './icons'
import { POPOVER } from './styles'

/** Quick-pick tickers (equities, ETFs and crypto the app can fetch). */
export const POPULAR_SYMBOLS = ['SPY', 'QQQ', 'AAPL', 'NVDA', 'BTC/USD', 'ETH/USD'] as const
/** DOM id of the top-bar picker (the command palette focuses it). */
export const GLOBAL_SYMBOL_ID = 'global-symbol'

/**
 * Ticker combobox with quick-pick chips and recent symbols, fed by the API's /symbols search.
 * It commits on Enter, on picking a result or chip; free text is allowed (the API validates it).
 * Blur discards an uncommitted edit.
 */
export function SymbolPicker({
  value, onChange, id = GLOBAL_SYMBOL_ID, label = 'Ticker', showChips = true,
}: {
  value: string
  onChange: (symbol: string) => void
  id?: string
  /** Accessible label (visually hidden). Avoid words that other fields use (Symbol, Source, Engine). */
  label?: string
  /** Show the inline chip row on wide screens (the dropdown always lists them). */
  showChips?: boolean
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [hits, setHits] = useState<SymbolHit[]>([])
  const [active, setActive] = useState(-1)
  const recents = useUiStore((s) => s.recentSymbols)
  const pushRecent = useUiStore((s) => s.pushRecentSymbol)
  const input = useRef<HTMLInputElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const listId = useId()
  const text = draft ?? value

  useEffect(() => {
    const q = (draft ?? '').trim()
    if (q.length === 0 || q === value) {
      setHits([])
      return
    }
    const ctl = new AbortController()
    const t = setTimeout(() => {
      api
        .symbols(q, ctl.signal)
        .then((r) => {
          setHits(Array.isArray(r) ? r.slice(0, 6) : [])
          setActive(-1)
        })
        .catch(() => setHits([])) // best effort: free text still works
    }, 250)
    return () => {
      clearTimeout(t)
      ctl.abort()
    }
  }, [draft, value])

  const commit = (raw: string) => {
    const s = raw.trim().toUpperCase()
    setDraft(null)
    setOpen(false)
    setHits([])
    if (!s) return
    pushRecent(s)
    if (s !== value) onChange(s)
    input.current?.blur()
  }

  const showList = open && hits.length > 0
  const recentList = recents.filter((r) => !POPULAR_SYMBOLS.includes(r as (typeof POPULAR_SYMBOLS)[number])).slice(0, 4)
  const keep = (e: React.MouseEvent) => e.preventDefault() // clicking inside the popover must not blur the input

  return (
    <div className="flex min-w-0 items-center gap-2">
      <div className="relative min-w-0">
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
        <Icon icon={Search} size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input
          ref={input}
          id={id}
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder="Ticker"
          value={text}
          className="field num w-28 pl-9 font-medium uppercase min-[420px]:w-36 sm:w-44"
          onChange={(e) => {
            setDraft(e.target.value.toUpperCase())
            setOpen(true)
          }}
          onFocus={(e) => {
            e.currentTarget.select()
            setOpen(true)
          }}
          onBlur={(e) => {
            if (popup.current?.contains(e.relatedTarget as Node | null)) return // focus moved into the popup: keep it open
            setOpen(false)
            setDraft(null)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && hits.length) {
              e.preventDefault()
              setOpen(true)
              setActive((a) => (a + 1) % hits.length)
            } else if (e.key === 'ArrowUp' && hits.length) {
              e.preventDefault()
              setActive((a) => (a <= 0 ? hits.length - 1 : a - 1))
            } else if (e.key === 'Enter') {
              e.preventDefault()
              commit(showList && active >= 0 ? hits[active].symbol : text)
            } else if (e.key === 'Escape') {
              setDraft(null)
              setOpen(false)
              input.current?.blur()
            }
          }}
        />
        {open && (
          <div
            ref={popup}
            onBlur={(e) => {
              const next = e.relatedTarget as Node | null
              if (next && (popup.current?.contains(next) || next === input.current)) return
              setOpen(false)
              setDraft(null)
            }}
            className={`${POPOVER} absolute left-0 top-full z-40 mt-2 grid w-[min(22rem,calc(100vw-2rem))] gap-3 p-3`}
            onMouseDown={keep}
          >
            <ul id={listId} role="listbox" aria-label="Ticker suggestions" className="grid gap-0.5" hidden={!showList}>
              {hits.map((h, i) => (
                <li
                  key={`${h.symbol}-${i}`}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-2 text-sm ${i === active ? 'bg-accent-soft' : 'hover:bg-surface-2'}`}
                  onClick={() => commit(h.symbol)}
                >
                  <span className="min-w-0 truncate">
                    <strong className="font-mono">{h.symbol}</strong>
                    <span className="text-muted"> {h.name}</span>
                  </span>
                  {h.asset_class && <span className="shrink-0 rounded-sm bg-surface-2 px-2 text-xs text-ink-2">{h.asset_class}</span>}
                </li>
              ))}
            </ul>
            <div>
              <p className="mb-1 text-xs font-medium text-ink-2">Popular</p>
              <div className="flex flex-wrap gap-2">
                {POPULAR_SYMBOLS.map((s) => (
                  <Chip key={s} mono selected={s === value} onClick={() => commit(s)}>
                    {s}
                  </Chip>
                ))}
              </div>
            </div>
            {recentList.length > 0 && (
              <div>
                <p className="mb-1 text-xs font-medium text-ink-2">Recent</p>
                <div className="flex flex-wrap gap-2">
                  {recentList.map((s) => (
                    <Chip key={s} mono selected={s === value} onClick={() => commit(s)}>
                      {s}
                    </Chip>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      {showChips && (
        <div className="hidden items-center gap-2 xl:flex" role="group" aria-label="Popular tickers">
          {POPULAR_SYMBOLS.map((s) => (
            <Chip key={s} mono selected={s === value} onClick={() => commit(s)} title={`Use ${s}`}>
              {s}
            </Chip>
          ))}
        </div>
      )}
    </div>
  )
}
