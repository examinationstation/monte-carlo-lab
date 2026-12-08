import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Keyboard, Moon, Sun, Tag, TriangleAlert } from 'lucide-react'
import { PAGE_MAX } from './components/styles'
import { ApiHealth, CommandPalette, GLOBAL_SYMBOL_ID, Notice, POPULAR_SYMBOLS, ShortcutHelp, Skeleton, ToastHost, TopBar, buttonClass, type PaletteItem } from './components'
import { useUiStore } from './state/uiStore'
import { useResultStore } from './state/resultStore'
import { useSimStore } from './state/simStore'
import { useHashView } from './views/Nav'
import { VIEWS, VIEW_BY_ID, ViewHost, prefetchAllViews, viewForShortcut, viewShortcut } from './views/registry'
import { SimContext } from './views/simulate/SimContext'
import { useSimulate } from './views/useSimulate'
import { SnapshotBanner } from './snapshot/Banner'
import { SNAPSHOT } from './snapshot/replay'

const makeClient = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })

function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null
  if (!el || !el.tagName) return false
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable
}

/** Route level fallback so the shell never shows a blank page while a chunk loads: a title bar and a panel grid of skeletons. */
function RouteSkeleton() {
  return (
    <div data-testid="route-skeleton" className="grid gap-px overflow-hidden rounded-xl border border-solid border-line bg-line min-[900px]:grid-cols-3" aria-busy="true">
      <div className="bg-bg p-5"><Skeleton lines={4} height={28} label="Loading view" /></div>
      <div className="bg-bg p-5 min-[900px]:col-span-2"><Skeleton lines={5} height={36} label="Loading chart" /></div>
    </div>
  )
}

function Shell() {
  const theme = useUiStore((s) => s.theme)
  const toggleTheme = useUiStore((s) => s.toggleTheme)
  const symbol = useSimStore((s) => s.symbol)
  const setSymbol = useSimStore((s) => s.setSymbol)
  const [view, go] = useHashView()
  const [help, setHelp] = useState(false)
  const [palette, setPalette] = useState(false)
  const [apiOk, setApiOk] = useState<boolean | null>(null)
  const mainRef = useRef<HTMLElement>(null)
  const sim = useSimulate()
  const activeJob = useResultStore((s) => s.activeJob)
  const setLastSim = useResultStore((s) => s.setLastSim)
  const simRunning = sim.status === 'pending'

  // The last successful simulate result is shared with the distribution / regime / convergence views.
  useEffect(() => {
    if (sim.data) setLastSim(sim.data)
  }, [sim.data, setLastSim])

  // Load every view chunk while the browser is idle, so a first visit never shows a bare skeleton (skipped under test).
  useEffect(() => (import.meta.env.MODE === 'test' ? undefined : prefetchAllViews()), [])

  const current = VIEW_BY_ID[view]
  useEffect(() => {
    // A dialog never survives navigation: a palette or help left open by a previous page state must not greet a new view.
    setPalette(false)
    setHelp(false)
    document.title = view === 'home' ? 'Omega Monte Carlo Lab' : `${current.label} · Omega Monte Carlo Lab`
  }, [view, current.label])

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (e.repeat) return // holding the keys must not flip it open and closed
        // On desktop the command field is on screen: Ctrl+K focuses it. Where it is hidden (mobile) the full palette opens.
        const field = document.getElementById(GLOBAL_SYMBOL_ID)
        if (field && field.getClientRects().length > 0) {
          setHelp(false)
          setPalette(false)
          field.focus()
          return
        }
        setHelp(false)
        setPalette((v) => !v)
        return
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const target = viewForShortcut(e.key)
        if (target) {
          e.preventDefault()
          go(target)
        }
        return
      }
      // Escape: dialogs, menus and the sheet close themselves.
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target)) {
        e.preventDefault()
        setHelp((v) => !v)
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [go])

  const paletteItems = useMemo<PaletteItem[]>(
    () => [
      ...VIEWS.map((v) => {
        const k = viewShortcut(v.id)
        return { id: `go-${v.id}`, group: 'Go to', label: v.label, icon: v.icon, keywords: `${v.title} ${v.question}`, hint: k ? `Alt ${k}` : undefined, run: () => go(v.id) }
      }),
      {
        id: 'theme', group: 'Appearance', label: theme === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme',
        icon: theme === 'dark' ? Sun : Moon, keywords: 'toggle theme dark light mode appearance', run: toggleTheme,
      },
      {
        id: 'focus-ticker', group: 'Actions', label: 'Change ticker', icon: Tag, keywords: 'symbol ticker search focus picker',
        run: () => document.getElementById(GLOBAL_SYMBOL_ID)?.focus(),
      },
      ...POPULAR_SYMBOLS.map((s) => ({ id: `sym-${s}`, group: 'Ticker', label: `Use ${s}`, icon: Tag, keywords: `symbol ticker ${s}`, run: () => setSymbol(s) })),
      { id: 'help', group: 'Actions', label: 'Keyboard shortcuts', icon: Keyboard, keywords: 'help keys', hint: '?', run: () => setHelp(true) },
    ],
    [go, theme, toggleTheme, setSymbol],
  )

  const indicator = activeJob ?? (simRunning ? { label: 'Simulating', pct: null as number | null } : null)

  return (
    <div className="flex min-h-screen flex-col">
      <ToastHost />
      <div data-testid="app-frame" className="mx-auto flex w-full min-w-0 max-w-[1520px] flex-1 flex-col min-[1200px]:my-4 min-[1200px]:overflow-clip min-[1200px]:rounded-[28px] min-[1200px]:border min-[1200px]:border-solid min-[1200px]:border-line min-[1200px]:bg-bg">
        <button
          type="button"
          className={`${buttonClass('secondary', 'md')} sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[90]`}
          onClick={() => mainRef.current?.focus()}
        >
          Skip to content
        </button>
        <TopBar
          current={view}
          onHelp={() => setHelp(true)}
          onPalette={() => setPalette(true)}
          symbol={symbol}
          onSymbol={setSymbol}
          indicator={indicator}
          commands={paletteItems}
        />
        {SNAPSHOT && <SnapshotBanner />}
        <main
          ref={mainRef}
          tabIndex={-1}
          id="main-content"
          aria-label={current.label}
          className={`mx-auto flex w-full min-w-0 ${PAGE_MAX} flex-1 flex-col gap-6 px-4 py-6 outline-none sm:px-6 sm:py-8`}
        >
          {apiOk === false && (
            <Notice testId="api-offline" tone="warning" icon={TriangleAlert}>
              The backend is not reachable on port 8000, so simulations cannot run. Start it with scripts\dev.ps1; this page retries on its own.
            </Notice>
          )}
          <SimContext.Provider value={sim}>
            <Suspense fallback={<RouteSkeleton />}>
              <ViewHost id={view} />
            </Suspense>
          </SimContext.Provider>
        </main>
        <footer className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-0 border-t border-solid border-line px-4 py-3 text-xs text-muted sm:px-6 max-sm:justify-center max-sm:text-center">
          <span className="uppercase tracking-widest">Research and education tool. Not investment advice.</span>
          <ApiHealth onChange={setApiOk} />
        </footer>
      </div>
      {help && <ShortcutHelp onClose={() => setHelp(false)} />}
      {palette && <CommandPalette items={paletteItems} onClose={() => setPalette(false)} />}
    </div>
  )
}

function App() {
  const [queryClient] = useState(makeClient) // per-mount, so tests and remounts never share cache
  return (
    <QueryClientProvider client={queryClient}>
      <Shell />
    </QueryClientProvider>
  )
}

export default App
