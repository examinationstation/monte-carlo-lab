import { useEffect, useMemo, useState } from 'react'

export interface ThemeTokens {
  bg: string
  /** legacy alias of surface (removed in 13c) */
  panel: string
  /** text-1: primary text */
  text: string
  /** text-2 (legacy name textDim, removed in 13c) */
  textDim: string
  /** accent: slate blue */
  accent: string
  /** c1..c8 categorical palette: slate blue (the accent), teal, green, amber, grey blue, red, sand, slate grey. The index meaning is stable: c3 good, c4 caution, c5 neutral blue, c6 bad. */
  c: string[]
  /** horizontal gridlines (= border) */
  grid: string
  // Optional extras (readThemeTokens always fills them; hand-built tokens may omit them).
  /** 'dark' | 'light' from the data-theme attribute */
  mode?: 'dark' | 'light'
  surface?: string
  surface2?: string
  border?: string
  borderStrong?: string
  /** text-3: muted (ticks, captions) */
  text3?: string
  gain?: string
  loss?: string
  warning?: string
  accentSoft?: string
  /** Opacity of the percentile fan regions (--band-*-alpha). */
  bandAlpha?: { tail: number; outer: number; inner: number }
  /** Opacity of individual paths (--path-alpha). */
  pathAlpha?: number
  /** Opacity of histogram bars (--hist-*-alpha). */
  histAlpha?: { bar: number; below: number; above: number }
  /** @deprecated legacy alias of surface (removed in 13c) */
  elevated?: string
  /** @deprecated alias of c[1] (removed in 13c) */
  accent2?: string
  /** @deprecated alias of gain */
  up?: string
  /** @deprecated alias of loss */
  down?: string
  /** @deprecated alias of warning */
  warn?: string
  /** @deprecated alias of accent */
  info?: string
  fontSans?: string
  fontMono?: string
}

/** ThemeTokens with every optional field present. */
export type FullTokens = Required<ThemeTokens>

// Fallbacks only used when a CSS variable is missing (e.g. tests / SSR). They mirror the dark tokens of docs/design-system.md.
const FALLBACK: Omit<FullTokens, 'mode' | 'grid'> = {
  bg: '#0e0f11',
  panel: '#16181b',
  surface: '#16181b',
  surface2: '#1d2024',
  elevated: '#16181b',
  border: '#2a2e33',
  borderStrong: '#3a3f46',
  text: '#ecedef',
  textDim: '#bac0c8',
  text3: '#969ca6',
  accent: '#7aa7cf',
  accentSoft: '#1b2733',
  accent2: '#5fb3c6',
  gain: '#4cb386',
  loss: '#e07a72',
  warning: '#e3a24a',
  up: '#4cb386',
  down: '#e07a72',
  warn: '#e3a24a',
  info: '#7aa7cf',
  c: ['#7aa7cf', '#5fb3c6', '#4cb386', '#e3a24a', '#9db4cc', '#e07a72', '#bfa987', '#969ca6'],
  bandAlpha: { tail: 0.08, outer: 0.16, inner: 0.41 },
  pathAlpha: 0.18,
  histAlpha: { bar: 0.75, below: 0.75, above: 0.8 },
  fontSans: '"IBM Plex Sans Variable", "IBM Plex Sans", ui-sans-serif, system-ui, "Segoe UI", Roboto, sans-serif',
  fontMono: '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
}

/** Fill any missing optional token from the defaults (dark theme). */
export function fullTokens(t: ThemeTokens): FullTokens {
  const base: FullTokens = { ...FALLBACK, mode: 'dark', grid: t.grid ?? FALLBACK.border }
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

function cssNum(name: string, fallback: number): number {
  const v = parseFloat(cssVar(name, ''))
  return Number.isFinite(v) ? v : fallback
}

/** Resolve theme tokens from the live CSS custom properties. */
export function readThemeTokens(): FullTokens {
  const mode = typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'
  const F = FALLBACK
  const surface = cssVar('--surface', F.surface)
  const border = cssVar('--border', F.border)
  const text = cssVar('--text-1', F.text)
  const accent = cssVar('--accent', F.accent)
  const gain = cssVar('--gain', F.gain)
  const loss = cssVar('--loss', F.loss)
  const warning = cssVar('--warning', F.warning)
  const c = F.c.map((f, i) => cssVar(`--c${i + 1}`, f))
  return {
    mode,
    bg: cssVar('--bg', F.bg),
    panel: surface,
    surface,
    surface2: cssVar('--surface-2', F.surface2),
    elevated: surface,
    border,
    borderStrong: cssVar('--border-strong', F.borderStrong),
    text,
    textDim: cssVar('--text-2', F.textDim),
    text3: cssVar('--text-3', F.text3),
    accent,
    accentSoft: cssVar('--accent-soft', F.accentSoft),
    accent2: c[1],
    gain,
    loss,
    warning,
    up: gain,
    down: loss,
    warn: warning,
    info: accent,
    c,
    grid: border,
    bandAlpha: {
      tail: cssNum('--band-tail-alpha', F.bandAlpha.tail),
      outer: cssNum('--band-outer-alpha', F.bandAlpha.outer),
      inner: cssNum('--band-inner-alpha', F.bandAlpha.inner),
    },
    pathAlpha: cssNum('--path-alpha', F.pathAlpha),
    histAlpha: {
      bar: cssNum('--hist-bar-alpha', F.histAlpha.bar),
      below: cssNum('--hist-below-alpha', F.histAlpha.below),
      above: cssNum('--hist-above-alpha', F.histAlpha.above),
    },
    fontSans: cssVar('--font-sans', F.fontSans),
    fontMono: cssVar('--font-mono', F.fontMono),
  }
}

/**
 * @deprecated 3D only (13c deletes this).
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

/** @deprecated Named camera positions for gl3d scenes (Plotly `scene.camera`); 13c deletes this. */
export const CAMERA_PRESETS = {
  iso: { eye: { x: 1.35, y: 1.35, z: 0.85 }, up: { x: 0, y: 0, z: 1 }, center: { x: 0, y: 0, z: -0.1 } },
  top: { eye: { x: 0.001, y: 0.001, z: 2.6 }, up: { x: 0, y: 1, z: 0 }, center: { x: 0, y: 0, z: 0 } },
  side: { eye: { x: 2.4, y: 0.001, z: 0.35 }, up: { x: 0, y: 0, z: 1 }, center: { x: 0, y: 0, z: -0.05 } },
} as const
export type CameraPreset = keyof typeof CAMERA_PRESETS

/** @deprecated gl3d is removed in Wave 13 (13c deletes this). Themed gl3d scene: transparent background, hairline grids, muted ticks. Merge your axis titles/ranges over it. */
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

/** Sequential scale for heatmaps (density, time by price): surface-2 to the accent. One hue. */
export function sequentialScale(tokens: ThemeTokens = readThemeTokens()): [number, string][] {
  const t = fullTokens(tokens)
  return [[0, t.surface2], [0.5, lerpColor(t.surface2, t.accent, 0.5)], [1, t.accent]]
}

/** Diverging scale through a neutral: low is loss red, the middle surface-2, high the accent blue (readable for red green colour blindness). */
export function divergingScale(tokens: ThemeTokens = readThemeTokens()): [number, string][] {
  const t = fullTokens(tokens)
  return [[0, t.loss], [0.5, t.surface2], [1, t.accent]]
}

/** Series colour i of the categorical palette (wraps after eight). */
export function categorical(tokens: ThemeTokens, i: number): string {
  const t = fullTokens(tokens)
  return t.c[((i % 8) + 8) % 8]
}

const DASHES = ['solid', 'dot', 'dash', 'longdash'] as const
/** Line dash for series i, so lines differ without colour when there are more than four series. */
export function dashFor(i: number): (typeof DASHES)[number] {
  return DASHES[((i % 4) + 4) % 4]
}

/** X axis settings for a vertical crosshair (merge into `xaxis`; pair with `hovermode: 'x'`). No horizontal spike. */
export function crosshairX(tokens: ThemeTokens = readThemeTokens()) {
  const t = fullTokens(tokens)
  return {
    showspikes: true,
    spikemode: 'across' as const,
    spikesnap: 'cursor' as const,
    spikethickness: 1,
    spikedash: 'dot',
    spikecolor: t.borderStrong,
  }
}

/** The themed Plotly hover label for charts that keep it. */
export function hoverLabel(tokens: ThemeTokens = readThemeTokens()) {
  const t = fullTokens(tokens)
  return {
    bgcolor: t.surface,
    bordercolor: t.borderStrong,
    font: { color: t.text, size: 12, family: t.fontSans },
  }
}

/** Colours of the percentile fan (design-system 5.3), as rgba strings. Bands share the accent hue at stepped opacity. */
export function fanColors(tokens: ThemeTokens = readThemeTokens()) {
  const t = fullTokens(tokens)
  return {
    tail: withAlpha(t.accent, t.bandAlpha.tail),
    outer: withAlpha(t.accent, t.bandAlpha.outer),
    inner: withAlpha(t.accent, t.bandAlpha.inner),
    median: withAlpha(t.accent, 1),
    mean: withAlpha(t.text3, 1),
    start: withAlpha(t.borderStrong, 1),
    target: withAlpha(t.gain, 1),
    stop: withAlpha(t.warning, 1),
    path: withAlpha(t.textDim, t.pathAlpha),
    pathHover: withAlpha(t.accent, 1),
    history: withAlpha(t.textDim, 1),
  }
}

/** Colours of the outcome histogram (design-system 5.4): bars grey, at or below start loss, at or above target gain. */
export function histColors(tokens: ThemeTokens = readThemeTokens()) {
  const t = fullTokens(tokens)
  return {
    bar: withAlpha(t.text3, t.histAlpha.bar),
    below: withAlpha(t.loss, t.histAlpha.below),
    above: withAlpha(t.gain, t.histAlpha.above),
    percentile: withAlpha(t.accent, 1),
    start: withAlpha(t.borderStrong, 1),
    target: withAlpha(t.gain, 1),
  }
}

/** Plotly layout base (design-system 5.1): transparent backgrounds, 12 px fonts, y gridlines only, no axis lines, legend and titles off. */
export function plotBaseLayout(tokens: ThemeTokens = readThemeTokens()) {
  const t = fullTokens(tokens)
  const axis = {
    showgrid: false,
    zeroline: false,
    showline: false,
    ticks: '',
    nticks: 6,
    tickfont: { color: t.text3, size: 12, family: t.fontSans },
    title: { font: { color: t.textDim, size: 12, family: t.fontSans } },
    automargin: true,
  }
  return {
    paper_bgcolor: 'rgba(0,0,0,0)',
    plot_bgcolor: 'rgba(0,0,0,0)',
    font: { color: t.textDim, family: t.fontSans, size: 12 },
    colorway: t.c,
    xaxis: { ...axis },
    yaxis: { ...axis, showgrid: true, gridcolor: t.grid, gridwidth: 1, zerolinecolor: t.borderStrong, zerolinewidth: 1 },
    /** @deprecated gl3d scene, kept until the last 3D chart is gone (13c). */
    scene: sceneLayout(t),
    hoverlabel: hoverLabel(t),
    showlegend: false,
    legend: { orientation: 'h' as const, x: 0, y: 1, xanchor: 'left' as const, yanchor: 'bottom' as const, font: { color: t.textDim, size: 12, family: t.fontSans }, bgcolor: 'rgba(0,0,0,0)', borderwidth: 0 },
    modebar: { bgcolor: 'rgba(0,0,0,0)', color: t.text3, activecolor: t.accent },
    margin: { l: 56, r: 16, t: 16, b: 40 },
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
