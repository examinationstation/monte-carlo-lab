import { useEffect, useState } from 'react'

export interface ThemeTokens {
  bg: string
  panel: string
  text: string
  textDim: string
  accent: string
  /** c1..c8 categorical palette */
  c: string[]
  grid: string
}

// Fallbacks only used when a CSS variable is missing (e.g. tests / SSR).
const FALLBACK = {
  bg: '#0b1220',
  panel: '#162034',
  text: '#e8eef8',
  textDim: '#9fb0c8',
  accent: '#22d3ee',
  c: ['#e69f00', '#56b4e9', '#009e73', '#f0e442', '#0072b2', '#d55e00', '#cc79a7', '#a8b3c4'],
}

function cssVar(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return v || fallback
}

/** Parse #rgb, #rrggbb, rgb(), rgba() into [r,g,b,a]; null when unparseable. */
export function parseColor(input: string): [number, number, number, number] | null {
  const s = input.trim()
  if (s.startsWith('#')) {
    let h = s.slice(1)
    if (h.length === 3) h = h.split('').map((c) => c + c).join('')
    if (h.length !== 6 && h.length !== 8) return null
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16)
    const a = h.length === 8 ? n(6) / 255 : 1
    if ([n(0), n(2), n(4)].some(Number.isNaN)) return null
    return [n(0), n(2), n(4), a]
  }
  const m = s.match(/^rgba?\(([^)]+)\)$/i)
  if (m) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number)
    if (p.length >= 3 && p.slice(0, 3).every((x) => !Number.isNaN(x))) {
      return [p[0], p[1], p[2], p.length > 3 && !Number.isNaN(p[3]) ? p[3] : 1]
    }
  }
  return null
}

/** Return `color` with the given alpha (multiplied by any existing alpha). Plotly cannot read CSS vars. */
export function withAlpha(color: string, alpha: number): string {
  const p = parseColor(color)
  if (!p) return color
  return `rgba(${Math.round(p[0])},${Math.round(p[1])},${Math.round(p[2])},${+(p[3] * alpha).toFixed(3)})`
}

/** Resolve theme tokens from the live CSS custom properties. */
export function readThemeTokens(): ThemeTokens {
  const text = cssVar('--text', FALLBACK.text)
  return {
    bg: cssVar('--bg', FALLBACK.bg),
    panel: cssVar('--panel', FALLBACK.panel),
    text,
    textDim: cssVar('--text-dim', FALLBACK.textDim),
    accent: cssVar('--accent', FALLBACK.accent),
    c: FALLBACK.c.map((f, i) => cssVar(`--c${i + 1}`, f)),
    grid: withAlpha(text, 0.1),
  }
}

/** Plotly layout base: transparent backgrounds, themed fonts, gridlines and hover labels. */
export function plotBaseLayout(t: ThemeTokens = readThemeTokens()) {
  const axis = {
    gridcolor: t.grid,
    zerolinecolor: withAlpha(t.text, 0.2),
    linecolor: withAlpha(t.text, 0.25),
    tickfont: { color: t.textDim },
    title: { font: { color: t.textDim } },
    automargin: true,
  }
  return {
    paper_bgcolor: 'rgba(0,0,0,0)',
    plot_bgcolor: 'rgba(0,0,0,0)',
    font: { color: t.text, family: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', size: 12 },
    colorway: t.c,
    xaxis: { ...axis },
    yaxis: { ...axis },
    hoverlabel: {
      bgcolor: t.bg,
      bordercolor: t.accent,
      font: { color: t.text, size: 12 },
    },
    legend: { font: { color: t.textDim }, bgcolor: 'rgba(0,0,0,0)' },
    margin: { l: 56, r: 24, t: 40, b: 40 },
  }
}

/**
 * Increments whenever the `data-theme` attribute on <html> changes. Put the returned
 * number in a render effect's deps so charts recolour on theme toggle.
 */
export function useThemeVersion(): number {
  const [version, setVersion] = useState(0)
  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return
    const obs = new MutationObserver(() => setVersion((v) => v + 1))
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => obs.disconnect()
  }, [])
  return version
}

/** Linear RGB mix of two CSS colours (f=0 -> a, f=1 -> b). Falls back to `a` if unparseable. */
export function lerpColor(a: string, b: string, f: number): string {
  const pa = parseColor(a)
  const pb = parseColor(b)
  if (!pa || !pb) return a
  const k = Math.min(1, Math.max(0, f))
  const m = (i: number) => Math.round(pa[i] + (pb[i] - pa[i]) * k)
  return `rgb(${m(0)},${m(1)},${m(2)})`
}

function luminance(c: string): number {
  const p = parseColor(c)
  if (!p) return 0
  const lin = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * lin(p[0]) + 0.7152 * lin(p[1]) + 0.0722 * lin(p[2])
}

export function contrastRatio(a: string, b: string): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** Token colour (t.text or t.bg) with the better contrast against a cell fill. */
export function readableOn(fill: string, t: ThemeTokens): string {
  return contrastRatio(fill, t.text) >= contrastRatio(fill, t.bg) ? t.text : t.bg
}
