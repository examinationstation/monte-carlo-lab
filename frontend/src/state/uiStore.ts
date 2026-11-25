import { create } from 'zustand'

export type Theme = 'dark' | 'light'
const KEY = 'omega-theme'
const RECENT_KEY = 'omega-recent-symbols'
export const RECENT_MAX = 6

/** Saved choice, else the OS preference (prefers-color-scheme), else dark. */
export function readTheme(): Theme {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'light' || v === 'dark') return v
  } catch {
    /* storage unavailable */
  }
  try {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches) return 'light'
  } catch {
    /* matchMedia unavailable (tests) */
  }
  return 'dark'
}

function apply(theme: Theme) {
  document.documentElement.setAttribute('data-theme', theme)
}

function readRecents(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]')
    if (Array.isArray(raw)) return raw.filter((s): s is string => typeof s === 'string').slice(0, RECENT_MAX)
  } catch {
    /* ignore */
  }
  return []
}

interface UiState {
  theme: Theme
  setTheme: (t: Theme) => void
  toggleTheme: () => void
  /** Most recently used symbols (newest first), persisted in localStorage. */
  recentSymbols: string[]
  pushRecentSymbol: (s: string) => void
}

export const useUiStore = create<UiState>()((set, get) => {
  const theme = readTheme()
  apply(theme)
  const setTheme = (t: Theme) => {
    apply(t)
    try {
      localStorage.setItem(KEY, t)
    } catch {
      /* ignore */
    }
    set({ theme: t })
  }
  return {
    theme,
    setTheme,
    toggleTheme: () => setTheme(get().theme === 'dark' ? 'light' : 'dark'),
    recentSymbols: readRecents(),
    pushRecentSymbol: (raw) => {
      const s = raw.trim().toUpperCase()
      if (!s) return
      const next = [s, ...get().recentSymbols.filter((x) => x !== s)].slice(0, RECENT_MAX)
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next))
      } catch {
        /* ignore */
      }
      set({ recentSymbols: next })
    },
  }
})
