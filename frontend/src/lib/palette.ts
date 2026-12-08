/**
 * Colour palette switch (Wave 14). Three candidates, selected by `data-palette` on <html>; `ledger` is the default and
 * lives in the base token blocks of theme.css, so its attribute is absent. Selection order: `?palette=<id>` in the query
 * string, then in the hash query (`#/simulate?palette=harbor`), then localStorage `omega-palette`, then `ledger`.
 * The override persists. The palette blocks are temporary (see theme.css).
 */
export const PALETTES = ['ledger', 'linen', 'harbor'] as const
export type PaletteId = (typeof PALETTES)[number]
export const DEFAULT_PALETTE: PaletteId = 'ledger'
export const PALETTE_KEY = 'omega-palette'

export function isPaletteId(v: unknown): v is PaletteId {
  return typeof v === 'string' && (PALETTES as readonly string[]).includes(v)
}

function paramOf(query: string): string | null {
  const q = query.startsWith('?') ? query.slice(1) : query
  return new URLSearchParams(q).get('palette')
}

function storedPalette(): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(PALETTE_KEY)
  } catch {
    return null
  }
}

/** The palette to show: query > hash query > storage > default. Invalid values are skipped. */
export function readPalette(loc?: { search: string; hash: string }): PaletteId {
  const l = loc ?? (typeof window === 'undefined' ? { search: '', hash: '' } : window.location)
  const fromSearch = paramOf(l.search ?? '')
  if (isPaletteId(fromSearch)) return fromSearch
  const hash = l.hash ?? ''
  const at = hash.indexOf('?')
  const fromHash = at >= 0 ? paramOf(hash.slice(at + 1)) : null
  if (isPaletteId(fromHash)) return fromHash
  const stored = storedPalette()
  return isPaletteId(stored) ? stored : DEFAULT_PALETTE
}

/** Sets or removes html[data-palette] (absent for the default) and persists the choice. */
export function applyPalette(id: PaletteId): void {
  if (typeof document !== 'undefined') {
    const root = document.documentElement
    if (id === DEFAULT_PALETTE) root.removeAttribute('data-palette')
    else root.setAttribute('data-palette', id)
  }
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(PALETTE_KEY, id)
  } catch {
    /* storage unavailable (private mode): the attribute still applies for this page */
  }
}

/** Reads the palette and applies it. main.tsx calls this before createRoot().render. */
export function initPalette(): PaletteId {
  const id = readPalette()
  applyPalette(id)
  return id
}
