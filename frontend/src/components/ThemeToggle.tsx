import { Moon, Sun } from 'lucide-react'
import { useUiStore } from '../state/uiStore'
import { IconButton } from './Button'

/** Light/dark switch. Persisted in uiStore + localStorage; the first visit follows prefers-color-scheme. */
export function ThemeToggle() {
  const theme = useUiStore((s) => s.theme)
  const toggle = useUiStore((s) => s.toggleTheme)
  return (
    <IconButton
      icon={theme === 'dark' ? Sun : Moon}
      label="Toggle theme"
      tip={theme === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme'}
      data-theme-state={theme}
      onClick={toggle}
    />
  )
}
