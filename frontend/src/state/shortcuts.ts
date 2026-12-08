import { useEffect, useRef } from 'react'

export type ShortcutGroup = 'General' | 'Simulator'

export interface ShortcutDef {
  id: string
  keys: string
  label: string
  group: ShortcutGroup
  run: () => void
  allowInInputs?: boolean
  enabled?: () => boolean
}

export const STATIC_SHORTCUTS: { keys: string; label: string; group: ShortcutGroup }[] = [
  { keys: 'Ctrl+K', label: 'Search commands', group: 'General' },
  { keys: 'Alt+1 to Alt+0', label: 'Switch view', group: 'General' },
  { keys: '?', label: 'Keyboard shortcuts', group: 'General' },
  { keys: 'Esc', label: 'Close dialog or menu', group: 'General' },
]

/** 'Ctrl+Enter' matches Ctrl or Meta; modifiers must match exactly; the key compares case insensitively. */
export function matchKeys(e: KeyboardEvent, keys: string): boolean {
  const parts = keys.split('+')
  const key = parts.pop() ?? ''
  const mods = new Set(parts.map((p) => p.toLowerCase()))
  if ((e.ctrlKey || e.metaKey) !== mods.has('ctrl')) return false
  if (e.altKey !== mods.has('alt')) return false
  // Shift is part of how punctuation is typed ('+', '?'), so it only counts for letters and named keys.
  const punctuation = key.length === 1 && key.toLowerCase() === key.toUpperCase()
  if (!punctuation && e.shiftKey !== mods.has('shift')) return false
  return typeof e.key === 'string' && e.key.toLowerCase() === key.toLowerCase()
}

const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image'])

export function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null
  if (!el || typeof el.tagName !== 'string') return false
  const tag = el.tagName.toUpperCase()
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (tag === 'INPUT') return !NON_TEXT_INPUTS.has(((el as HTMLInputElement).type || 'text').toLowerCase())
  if (el.isContentEditable) return true
  const role = el.getAttribute?.('role')
  return role === 'textbox' || role === 'combobox' || role === 'searchbox'
}

const registry: ShortcutDef[] = []
const subscribers = new Set<() => void>()
let installed = false

function notify() {
  subscribers.forEach((cb) => cb())
}

function onKeyDown(e: KeyboardEvent) {
  if (e.defaultPrevented) return
  if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
  const typing = isTypingTarget(e.target)
  const modified = e.ctrlKey || e.metaKey || e.altKey
  for (const def of [...registry].reverse()) {
    if (!matchKeys(e, def.keys)) continue
    if (typing && !def.allowInInputs && !modified) continue
    if (def.enabled && !def.enabled()) continue
    e.preventDefault()
    def.run()
    return
  }
}

function sync() {
  if (registry.length > 0 && !installed) {
    window.addEventListener('keydown', onKeyDown)
    installed = true
  } else if (registry.length === 0 && installed) {
    window.removeEventListener('keydown', onKeyDown)
    installed = false
  }
}

/** Registers one shortcut; the single window listener is installed on first use. Returns the unregister function. */
export function registerShortcut(def: ShortcutDef): () => void {
  registry.push(def)
  sync()
  notify()
  return () => {
    const i = registry.indexOf(def)
    if (i >= 0) registry.splice(i, 1)
    sync()
    notify()
  }
}

/** Registers while mounted; the latest `run` and `enabled` are used through a ref. `deps` re-registers. */
export function useShortcut(def: ShortcutDef | null, deps: unknown[] = []): void {
  const ref = useRef(def)
  useEffect(() => {
    ref.current = def
  })
  const present = def !== null
  const id = def?.id
  const keys = def?.keys
  const label = def?.label
  const group = def?.group
  const allowInInputs = def?.allowInInputs
  useEffect(() => {
    if (!present || id === undefined || keys === undefined || label === undefined || group === undefined) return
    return registerShortcut({
      id,
      keys,
      label,
      group,
      allowInInputs,
      run: () => ref.current?.run(),
      enabled: () => ref.current?.enabled?.() ?? true,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [present, id, keys, label, group, allowInInputs, ...deps])
}

export function listShortcuts(): { keys: string; label: string; group: ShortcutGroup }[] {
  const seen = new Set<string>()
  const out: { keys: string; label: string; group: ShortcutGroup }[] = []
  for (const s of [...STATIC_SHORTCUTS, ...registry]) {
    const k = `${s.keys}|${s.label}`
    if (seen.has(k)) continue
    seen.add(k)
    out.push({ keys: s.keys, label: s.label, group: s.group })
  }
  return out
}

export function subscribeShortcuts(cb: () => void): () => void {
  subscribers.add(cb)
  return () => {
    subscribers.delete(cb)
  }
}
