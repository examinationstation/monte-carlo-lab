import { useEffect, useRef, useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ApiHealth } from './components'
import { useUiStore } from './state/uiStore'
import { useResultStore } from './state/resultStore'
import { Nav, useHashView } from './views/Nav'
import { VIEWS, ViewHost } from './views/registry'
import { SimContext } from './views/simulate/SimContext'
import { useSimulate } from './views/useSimulate'

const makeClient = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })

const SHORTCUTS: [string, string][] = [
  ['Alt+1 ... Alt+9, Alt+0', 'Switch view (Simulate, Distribution, Compare, Forecast, Backtest, Optimiser, Regime, Convergence, History, Console)'],
  ['Ctrl+Enter', 'Run the simulation (Simulate view)'],
  ['?', 'Show or hide this help'],
  ['Esc', 'Close this help'],
]

function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null
  if (!el || !el.tagName) return false
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable
}

function ShortcutHelp({ onClose }: { onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => closeRef.current?.focus(), [])
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center p-4"
      style={{ background: 'rgba(0,0,0,0.5)' }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcut-title"
        className="glass max-h-full w-full max-w-lg overflow-auto p-5"
        style={{ background: 'var(--bg)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="shortcut-title" className="mb-3 text-lg font-semibold">
          Keyboard shortcuts
        </h2>
        <dl className="grid gap-2 text-sm">
          {SHORTCUTS.map(([k, d]) => (
            <div key={k} className="grid gap-1 sm:grid-cols-[11rem_1fr]">
              <dt>
                <kbd className="glass px-2 py-0.5">{k}</kbd>
              </dt>
              <dd style={{ color: 'var(--text-dim)' }}>{d}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs" style={{ color: 'var(--text-dim)' }}>
          Very large simulations run in the background and can be cancelled. Cancelling a synchronous run stops the request, but the server may stay busy until it finishes.
        </p>
        <button ref={closeRef} type="button" className="glass mt-4 cursor-pointer px-3 py-1 text-sm" style={{ color: 'var(--accent)' }} onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}

function Shell() {
  const theme = useUiStore((s) => s.theme)
  const toggleTheme = useUiStore((s) => s.toggleTheme)
  const [view, go] = useHashView()
  const [help, setHelp] = useState(false)
  const sim = useSimulate()
  const activeJob = useResultStore((s) => s.activeJob)
  const setLastSim = useResultStore((s) => s.setLastSim)
  const simRunning = sim.status === 'pending'

  // The last successful simulate result is shared with the distribution / regime / convergence views.
  useEffect(() => {
    if (sim.data) setLastSim(sim.data)
  }, [sim.data, setLastSim])

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && /^[0-9]$/.test(e.key)) {
        const idx = e.key === '0' ? 9 : Number(e.key) - 1
        const target = VIEWS[idx]
        if (target) {
          e.preventDefault()
          go(target.id)
        }
        return
      }
      if (e.key === 'Escape') setHelp(false)
      else if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target)) {
        e.preventDefault()
        setHelp((v) => !v)
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [go])

  const indicator = activeJob ?? (simRunning ? { label: 'Simulating', pct: null as number | null } : null)
  const current = VIEWS.find((v) => v.id === view)!

  return (
    <div className="flex min-h-screen flex-col gap-3">
      <header className="glass m-3 mb-0 flex flex-wrap items-center justify-between gap-2 px-5 py-3">
        <h1 className="text-lg font-semibold">Omega Monte Carlo Lab</h1>
        <div className="flex flex-wrap items-center gap-3">
          <ApiHealth />
          {indicator && (
            <span role="status" data-testid="job-indicator" className="text-xs" style={{ color: 'var(--accent)' }}>
              {indicator.label}
              {indicator.pct != null ? ` ${Math.round(indicator.pct)}%` : '...'}
            </span>
          )}
          {view === 'simulate' && (
            <span className="hidden text-xs sm:inline" style={{ color: 'var(--text-dim)' }}>
              Ctrl+Enter to run
            </span>
          )}
          <button
            type="button"
            className="glass cursor-pointer px-3 py-1 text-sm"
            onClick={() => setHelp(true)}
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
          >
            ?
          </button>
          <button
            type="button"
            className="glass cursor-pointer px-3 py-1 text-sm"
            style={{ color: 'var(--accent)' }}
            onClick={toggleTheme}
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? 'Light mode' : 'Dark mode'}
          </button>
        </div>
      </header>
      <Nav current={view} onGo={go} />
      <main className="mx-3 flex flex-1 flex-col gap-3" aria-label={current.label}>
        <SimContext.Provider value={sim}>
          <ViewHost id={view} />
        </SimContext.Provider>
      </main>
      <footer className="p-4 text-center text-sm" style={{ color: 'var(--text-dim)' }}>
        Research and education tool. Not investment advice.
      </footer>
      {help && <ShortcutHelp onClose={() => setHelp(false)} />}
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
