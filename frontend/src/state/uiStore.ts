import { create } from 'zustand'

export type Theme = 'dark' | 'light'
const KEY = 'omega-theme'

function readTheme(): Theme {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'light' || v === 'dark') return v
  } catch {
    /* storage unavailable */
  }
  return 'dark'
}

function apply(theme: Theme) {
  document.documentElement.setAttribute('data-theme', theme)
}

interface UiState {
  theme: Theme
  setTheme: (t: Theme) => void
  toggleTheme: () => void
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
  return { theme, setTheme, toggleTheme: () => setTheme(get().theme === 'dark' ? 'light' : 'dark') }
})
