import { CornerDownLeft, ListTree, Search } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { api, type SymbolHit } from '../api/client'
import { useUiStore } from '../state/uiStore'
import { Chip } from './Badge'
import { matchScore, type PaletteItem } from './CommandPalette'
import { Icon } from './icons'
import { KBD, POPOVER } from './styles'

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
              if (e.ctrlKey || e.metaKey) return // let the global Ctrl+Enter run shortcut through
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

type FieldOption =
  | { kind: 'ticker'; key: string; symbol: string; name: string; assetClass?: string }
  | { kind: 'command'; key: string; item: PaletteItem }
  | { kind: 'all'; key: string }

const MAX_COMMANDS = 5

/**
 * The one command field of the top bar. It is a combobox named "Search symbol" (id GLOBAL_SYMBOL_ID) that sets the shared symbol
 * and also finds views and commands: ticker matches first (from the API), then the commands passed in by the shell.
 * Enter on free text sets the symbol; Enter on a highlighted option runs it. "All commands" opens the full palette.
 * Blur discards an uncommitted edit.
 */
export function CommandField({
  value, onChange, commands = [], onPalette, id = GLOBAL_SYMBOL_ID,
}: {
  value: string
  onChange: (symbol: string) => void
  commands?: PaletteItem[]
  onPalette: () => void
  id?: string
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
  const q = (draft ?? '').trim()

  useEffect(() => {
    if (q.length === 0 || q === value) {
      setHits([])
      return
    }
    const ctl = new AbortController()
    const t = setTimeout(() => {
      api
        .symbols(q, ctl.signal)
        .then((r) => setHits(Array.isArray(r) ? r.slice(0, 5) : []))
        .catch(() => setHits([])) // best effort: free text still works
    }, 250)
    return () => {
      clearTimeout(t)
      ctl.abort()
    }
  }, [q, value])

  const matches = useMemo(
    () =>
      q.length === 0 || q === value
        ? []
        : commands
            .map((it, order) => ({ it, s: matchScore(q, it), order }))
            .filter((r) => r.s > 0)
            .sort((a, b) => b.s - a.s || a.order - b.order)
            .slice(0, MAX_COMMANDS)
            .map((r) => r.it),
    [commands, q, value],
  )
  const options: FieldOption[] = useMemo(
    () => [
      ...hits.map((h, i): FieldOption => ({ kind: 'ticker', key: `t-${h.symbol}-${i}`, symbol: h.symbol, name: h.name, assetClass: h.asset_class })),
      ...matches.map((item): FieldOption => ({ kind: 'command', key: `c-${item.id}`, item })),
      { kind: 'all', key: 'all' },
    ],
    [hits, matches],
  )
  useEffect(() => setActive(-1), [options.length, q])

  const close = () => {
    setDraft(null)
    setOpen(false)
    setHits([])
    setActive(-1)
  }
  const commit = (raw: string) => {
    const s = raw.trim().toUpperCase()
    close()
    if (!s) return
    pushRecent(s)
    if (s !== value) onChange(s)
    input.current?.blur()
  }
  const choose = (o: FieldOption) => {
    if (o.kind === 'ticker') commit(o.symbol)
    else if (o.kind === 'command') {
      close()
      input.current?.blur()
      o.item.run()
    } else {
      close()
      input.current?.blur()
      onPalette()
    }
  }

  const recentList = recents.filter((r) => !POPULAR_SYMBOLS.includes(r as (typeof POPULAR_SYMBOLS)[number])).slice(0, 4)
  const keep = (e: React.MouseEvent) => e.preventDefault() // clicking inside the popover must not blur the input

  return (
    <div className="relative min-w-0 max-[639px]:hidden" data-testid="command-field">
      <label htmlFor={id} className="sr-only">
        Search symbol
      </label>
      <Icon icon={Search} size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
      <input
        ref={input}
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder="Symbol or command"
        value={text}
        className="field num h-11 w-40 rounded-full pl-10 pr-14 font-medium min-[1100px]:w-56 min-[1280px]:w-72"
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
          close()
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setOpen(true)
            setActive((a) => (a + 1) % options.length)
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((a) => (a <= 0 ? options.length - 1 : a - 1))
          } else if (e.key === 'Enter') {
            if (e.ctrlKey || e.metaKey) return // let the global Ctrl+Enter run shortcut through
            e.preventDefault()
            if (active >= 0 && options[active]) choose(options[active])
            else commit(text)
          } else if (e.key === 'Escape') {
            close()
            input.current?.blur()
          }
        }}
      />
      {!open && <span className={`${KBD} pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 min-[1100px]:inline-flex`}>Ctrl K</span>}
      {open && (
        <div
          ref={popup}
          onBlur={(e) => {
            const next = e.relatedTarget as Node | null
            if (next && (popup.current?.contains(next) || next === input.current)) return
            close()
          }}
          onMouseDown={keep}
          className={`${POPOVER} absolute right-0 top-full z-40 mt-2 grid w-[min(24rem,calc(100vw-2rem))] gap-3 p-3`}
        >
          <ul id={listId} role="listbox" aria-label="Symbol and command suggestions" className="m-0 grid list-none gap-0.5 p-0">
            {options.map((o, i) => (
              <li
                key={o.key}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                data-kind={o.kind}
                className={`flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-md px-2 text-sm ${i === active ? 'bg-accent-soft' : 'hover:bg-surface-2'}`}
                onMouseMove={() => setActive(i)}
                onClick={() => choose(o)}
              >
                {o.kind === 'ticker' && (
                  <>
                    <span className="min-w-0 truncate">
                      <strong className="font-mono">{o.symbol}</strong>
                      <span className="text-muted"> {o.name}</span>
                    </span>
                    {o.assetClass && <span className="shrink-0 rounded-sm bg-surface-2 px-2 text-xs text-ink-2">{o.assetClass}</span>}
                  </>
                )}
                {o.kind === 'command' && (
                  <>
                    <span className="flex min-w-0 items-center gap-2">
                      {o.item.icon && <Icon icon={o.item.icon} size={16} className="shrink-0 text-ink-2" />}
                      <span className="truncate">{o.item.label}</span>
                    </span>
                    {o.item.hint && <span className={`${KBD} inline-flex shrink-0`}>{o.item.hint}</span>}
                  </>
                )}
                {o.kind === 'all' && (
                  <>
                    <span className="flex items-center gap-2 text-ink-2">
                      <Icon icon={ListTree} size={16} className="shrink-0" />
                      All commands
                    </span>
                    {i === active ? <Icon icon={CornerDownLeft} size={14} className="shrink-0 text-muted" /> : <span className={`${KBD} inline-flex shrink-0`}>Ctrl K</span>}
                  </>
                )}
              </li>
            ))}
          </ul>
          {q.length === 0 && (
            <div>
              <p className="mb-1 mt-0 text-xs font-medium text-ink-2">Popular</p>
              <div className="flex flex-wrap gap-2">
                {POPULAR_SYMBOLS.map((s) => (
                  <Chip key={s} mono selected={s === value} onClick={() => commit(s)}>
                    {s}
                  </Chip>
                ))}
              </div>
              {recentList.length > 0 && (
                <>
                  <p className="mb-1 mt-3 text-xs font-medium text-ink-2">Recent</p>
                  <div className="flex flex-wrap gap-2">
                    {recentList.map((s) => (
                      <Chip key={s} mono selected={s === value} onClick={() => commit(s)}>
                        {s}
                      </Chip>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
