import { useEffect, useMemo, useState } from 'react'

export interface ThemeTokens {
  bg: string
  panel: string
  text: string
  textDim: string
  /** text-safe accent (indigo) */
  accent: string
  /** c1..c8 categorical palette: indigo (the accent), violet, mint, amber, sky, rose, pink, slate. The index meaning is stable: c3 good, c4 caution, c5 neutral blue, c6 bad. */
  c: string[]
  grid: string
  // Optional extras (readThemeTokens always fills them; hand-built tokens may omit them).
  /** 'dark' | 'light' from the data-theme attribute */
  mode?: 'dark' | 'light'
  surface?: string
  elevated?: string
  /** violet end of the accent gradient */
  accent2?: string
  up?: string
  down?: string
  warn?: string
  info?: string
  fontSans?: string
  fontMono?: string
}

/** ThemeTokens with every optional field present. */
export type FullTokens = Required<ThemeTokens>

// Fallbacks only used when a CSS variable is missing (e.g. tests / SSR).
const FALLBACK: Omit<FullTokens, "mode" | "grid"> = {
  bg: '#0a0c12',
  panel: '#141824',
  surface: '#11141f',
  elevated: '#181c2a',
  text: '#eef1f7',
  textDim: '#a3acbf',
  accent: '#8b8cff',
  accent2: '#b49cff',
  up: '#34d399',
  down: '#fb7185',
  warn: '#fbbf24',
  info: '#7dd3fc',
  c: ['#8b8cff', '#b49cff', '#34d399', '#fbbf24', '#7dd3fc', '#fb7185', '#f0abfc', '#a3acbf'],
  fontSans: '"Inter Variable", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  fontMono: '"JetBrains Mono Variable", ui-monospace, Consolas, monospace',
}

/** Fill any missing optional token from the defaults (dark theme). */
export function fullTokens(t: ThemeTokens): FullTokens {
  const base: FullTokens = { ...FALLBACK, mode: 'dark', grid: t.grid }
  const out = { ...base } as Record<string, unknown>
  for (const [k, v] of Object.entries(t)) if (v !== undefined) out[k] = v
  return out as unknown as FullTokens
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

/** Linear RGB mix of two CSS colours (f=0 -> a, f=1 -> b). Falls back to `a` if unparseable. */
export function lerpColor(a: string, b: string, f: number): string {
  const pa = parseColor(a)
  const pb = parseColor(b)
  if (!pa || !pb) return a
  const k = Math.min(1, Math.max(0, f))
  const m = (i: number) => Math.round(pa[i] + (pb[i] - pa[i]) * k)
  return `rgb(${m(0)},${m(1)},${m(2)})`
}

/** Resolve theme tokens from the live CSS custom properties. */
export function readThemeTokens(): FullTokens {
  const text = cssVar('--text', FALLBACK.text)
  const mode = typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'
  return {
    mode,
    bg: cssVar('--bg', FALLBACK.bg),
    panel: cssVar('--panel', FALLBACK.panel),
    surface: cssVar('--surface', FALLBACK.surface),
    elevated: cssVar('--elevated', FALLBACK.elevated),
    text,
    textDim: cssVar('--text-dim', FALLBACK.textDim),
    accent: cssVar('--accent', FALLBACK.accent),
    accent2: cssVar('--accent-2', FALLBACK.accent2),
    up: cssVar('--up', FALLBACK.up),
    down: cssVar('--down', FALLBACK.down),
    warn: cssVar('--warn', FALLBACK.warn),
    info: cssVar('--info', FALLBACK.info),
    c: FALLBACK.c.map((f, i) => cssVar(`--c${i + 1}`, f)),
    grid: withAlpha(text, 0.1),
    fontSans: cssVar('--font-sans', FALLBACK.fontSans),
    fontMono: cssVar('--font-mono', FALLBACK.fontMono),
  }
}

/**
 * Realistic lighting for any 3D surface / mesh trace: spread the result into the trace
 * (`{ type: 'surface', ...surfaceLighting(t), ... }`). Values follow the Wave 9 brief: ambient 0.55, diffuse 0.7,
 * specular 0.35, roughness 0.5, fresnel 0.2, lit from the upper left so ridges cast a readable gradient.
 * The theme tokens are accepted for symmetry with the other helpers; the light is the same in both themes.
 */
export function surfaceLighting(_t?: ThemeTokens) {
  return {
    lighting: { ambient: 0.55, diffuse: 0.7, specular: 0.35, roughness: 0.5, fresnel: 0.2 },
    lightposition: { x: -2200, y: 1800, z: 3600 },
  }
}

/** Named camera positions for gl3d scenes (Plotly `scene.camera`). */
export const CAMERA_PRESETS = {
  iso: { eye: { x: 1.35, y: 1.35, z: 0.85 }, up: { x: 0, y: 0, z: 1 }, center: { x: 0, y: 0, z: -0.1 } },
  top: { eye: { x: 0.001, y: 0.001, z: 2.6 }, up: { x: 0, y: 1, z: 0 }, center: { x: 0, y: 0, z: 0 } },
  side: { eye: { x: 2.4, y: 0.001, z: 0.35 }, up: { x: 0, y: 0, z: 1 }, center: { x: 0, y: 0, z: -0.05 } },
} as const
export type CameraPreset = keyof typeof CAMERA_PRESETS

/** Themed gl3d scene: transparent background, hairline grids, muted ticks. Merge your axis titles/ranges over it. */
export function sceneLayout(tokens: ThemeTokens = readThemeTokens()) {
  const t = fullTokens(tokens)
  const axis = {
    gridcolor: withAlpha(t.text, 0.12),
    zerolinecolor: withAlpha(t.text, 0.25),
    linecolor: withAlpha(t.text, 0.3),
    showbackground: false,
    backgroundcolor: 'rgba(0,0,0,0)',
    color: t.textDim,
    tickfont: { color: t.textDim, size: 10, family: t.fontMono },
    title: { font: { color: t.textDim, size: 12, family: t.fontSans } },
  }
  return {
    bgcolor: 'rgba(0,0,0,0)',
    xaxis: { ...axis },
    yaxis: { ...axis },
    zaxis: { ...axis },
    camera: CAMERA_PRESETS.iso,
  }
}

/** Sequential scale for densities and surfaces: ground -> violet -> indigo -> pale (dark) or pale -> indigo -> violet (light). */
export function sequentialScale(tokens: ThemeTokens = readThemeTokens()): [number, string][] {
  const t = fullTokens(tokens)
  if (t.mode === 'light') {
    return [[0, lerpColor('#ffffff', t.accent, 0.3)], [0.5, t.accent], [1, t.accent2]]
  }
  return [
    [0, lerpColor(t.bg, t.accent2, 0.18)],
    [0.4, lerpColor(t.bg, t.accent2, 0.85)],
    [0.75, t.accent],
    [1, lerpColor(t.accent, '#ffffff', 0.6)],
  ]
}

/** Diverging scale through a neutral: low -> rose, high -> sky (dark) or indigo (light). */
export function divergingScale(tokens: ThemeTokens = readThemeTokens()): [number, string][] {
  const t = fullTokens(tokens)
  const neutral = t.mode === 'light' ? '#f1f3f9' : lerpColor(t.surface, t.text, 0.18)
  return [[0, t.c[5]], [0.5, neutral], [1, t.mode === 'light' ? t.c[0] : t.c[4]]]
}

/** Plotly layout base: transparent backgrounds, themed fonts, gridlines, hover labels and a gl3d scene. */
export function plotBaseLayout(tokens: ThemeTokens = readThemeTokens()) {
  const t = fullTokens(tokens)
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
    font: { color: t.text, family: t.fontSans, size: 12 },
    colorway: t.c,
    xaxis: { ...axis },
    yaxis: { ...axis },
    scene: sceneLayout(t),
    hoverlabel: {
      bgcolor: t.elevated,
      bordercolor: t.accent,
      font: { color: t.text, size: 12, family: t.fontSans },
    },
    legend: { font: { color: t.textDim }, bgcolor: 'rgba(0,0,0,0)' },
    modebar: { bgcolor: 'rgba(0,0,0,0)', color: t.textDim, activecolor: t.accent },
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

/** Theme tokens that refresh when the theme toggles (use in render; plain `readThemeTokens()` is fine inside builders). */
export function useThemeTokens(): FullTokens {
  const v = useThemeVersion()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => readThemeTokens(), [v])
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

/** WCAG contrast ratio of two opaque colours. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** Token colour (t.text or t.bg) with the better contrast against a cell fill. */
export function readableOn(fill: string, t: ThemeTokens): string {
  return contrastRatio(fill, t.text) >= contrastRatio(fill, t.bg) ? t.text : t.bg
}
