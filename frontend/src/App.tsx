import { useEffect, useMemo, useRef, useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Keyboard, Moon, Sun, Tag } from 'lucide-react'
import { Backdrop, CommandPalette, GLOBAL_SYMBOL_ID, POPULAR_SYMBOLS, PointerSheen, ScrollProgress, ShortcutHelp, TopBar, useIsMobile, type PaletteItem } from './components'
import { useUiStore } from './state/uiStore'
import { useResultStore } from './state/resultStore'
import { useSimStore } from './state/simStore'
import { Sidebar, useHashView } from './views/Nav'
import { VIEWS, VIEW_BY_ID, ViewHost, viewForShortcut, viewShortcut } from './views/registry'
import { SimContext } from './views/simulate/SimContext'
import { useSimulate } from './views/useSimulate'

const makeClient = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })

function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null
  if (!el || !el.tagName) return false
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable
}

function Shell() {
  const theme = useUiStore((s) => s.theme)
  const toggleTheme = useUiStore((s) => s.toggleTheme)
  const symbol = useSimStore((s) => s.symbol)
  const setSymbol = useSimStore((s) => s.setSymbol)
  const [view, go] = useHashView()
  const [help, setHelp] = useState(false)
  const [palette, setPalette] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const isMobile = useIsMobile()
  const mainRef = useRef<HTMLElement>(null)
  const sim = useSimulate()
  const activeJob = useResultStore((s) => s.activeJob)
  const setLastSim = useResultStore((s) => s.setLastSim)
  const simRunning = sim.status === 'pending'

  // The last successful simulate result is shared with the distribution / regime / convergence views.
  useEffect(() => {
    if (sim.data) setLastSim(sim.data)
  }, [sim.data, setLastSim])

  const current = VIEW_BY_ID[view]
  useEffect(() => {
    // A dialog never survives navigation: a palette or help left open by a previous page state must not greet a new view.
    setPalette(false)
    setHelp(false)
    document.title = view === 'home' ? 'Omega Monte Carlo Lab' : `${current.label} · Omega Monte Carlo Lab`
    setDrawer(false)
  }, [view, current.label])
  useEffect(() => {
    if (!isMobile) setDrawer(false)
  }, [isMobile])

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (e.repeat) return // holding the keys must not flip it open and closed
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
      if (e.key === 'Escape') {
        setDrawer(false) // dialogs close themselves (Dialog)
      } else if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target)) {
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
    <div className="flex min-h-screen">
      <div className="app-bg" aria-hidden="true" />
      <Backdrop group={current.group} />
      <PointerSheen />
      <ScrollProgress />
      <Sidebar current={view} isMobile={isMobile} open={drawer} onClose={() => setDrawer(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <button
          type="button"
          className="btn sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[90]"
          onClick={() => mainRef.current?.focus()}
        >
          Skip to content
        </button>
        <TopBar
          isMobile={isMobile}
          drawerOpen={drawer}
          onMenu={() => setDrawer((d) => !d)}
          onHelp={() => setHelp(true)}
          onPalette={() => setPalette(true)}
          symbol={symbol}
          onSymbol={setSymbol}
          indicator={indicator}
          runHint={view === 'simulate'}
        />
        <main
          ref={mainRef}
          tabIndex={-1}
          id="main-content"
          aria-label={current.label}
          className="mx-auto flex w-full min-w-0 max-w-[1680px] flex-1 flex-col gap-4 px-3 py-5 outline-none sm:px-6 sm:py-7"
        >
          <SimContext.Provider value={sim}>
            <ViewHost id={view} />
          </SimContext.Provider>
        </main>
        <footer className="p-5 text-center text-sm text-muted">Research and education tool. Not investment advice.</footer>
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
