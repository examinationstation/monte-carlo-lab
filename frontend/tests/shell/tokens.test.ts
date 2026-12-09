/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'
import { contrastRatio, lerpColor, parseColor } from '../../src/charts/plotTheme'

const css = readFileSync(resolve(process.cwd(), 'src/theme.css'), 'utf8') // vitest runs from frontend/
const mainTsx = readFileSync(resolve(process.cwd(), 'src/main.tsx'), 'utf8')
const indexHtml = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8')

/** Variables declared in the first rule whose selector matches `selector`. */
function vars(selector: RegExp): Record<string, string> {
  const m = css.match(new RegExp(String.raw`${selector.source}\s*\{([\s\S]*?)\n\}`))
  if (!m) throw new Error(`no rule for ${selector}`)
  const out: Record<string, string> = {}
  for (const d of m[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[d[1]] = d[2].trim()
  return out
}

const dark = vars(/:root,\s*:root\[data-theme="dark"\]/)
const lightBlock = vars(/:root\[data-theme="light"\]/)
const light = { ...dark, ...lightBlock }
const motion = vars(/:root/) // the plain :root block: motion and layout tokens (no colours)

type Tokens = Record<string, string>
interface Variant { palette: string; theme: 'dark' | 'light'; tokens: Tokens; block: Tokens }
const VARIANTS: Variant[] = [
  { palette: 'observatory', theme: 'dark', tokens: dark, block: dark },
  { palette: 'observatory', theme: 'light', tokens: light, block: lightBlock },
]

/** Resolve var(--x) and flatten any alpha over `over`. */
function solid(v: string, theme: Record<string, string>, over: string): string {
  const ref = v.match(/^var\((--[\w-]+)\)$/)
  const val = ref ? theme[ref[1]] : v
  if (val === undefined) throw new Error(`unknown token ${v}`)
  if (/^var\(/.test(val)) return solid(val, theme, over)
  const p = parseColor(val)
  if (!p) throw new Error(`cannot parse ${val}`)
  return p[3] < 1 ? lerpColor(over, `rgb(${p[0]},${p[1]},${p[2]})`, p[3]) : `rgb(${p[0]},${p[1]},${p[2]})`
}

const color = (theme: Record<string, string>, name: string, over = '#000000') => solid(`var(${name})`, theme, over)
const ratio = (theme: Record<string, string>, fg: string, bg: string) => contrastRatio(color(theme, fg), color(theme, bg))

/** A token at `alpha` composited over `under` (a resolved colour). */
const over = (theme: Record<string, string>, name: string, alpha: number, under: string) => lerpColor(under, color(theme, name), alpha)

/** Hue in degrees (0 to 360) of a token colour. */
function hue(theme: Record<string, string>, name: string): number {
  const [r, g, b] = parseColor(color(theme, name))!.map((x) => x / 255)
  const max = Math.max(r, g, b)
  const d = max - Math.min(r, g, b)
  if (d === 0) return 0
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return (h * 60 + 360) % 360
}
const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b))

// ---- design-system 1.8: body text, 4.5:1 ----

const BODY_TEXT = [
  ['--text-1', '--bg'], ['--text-1', '--surface'], ['--text-1', '--surface-raised'],
  ['--text-2', '--surface'], ['--text-2', '--surface-2'], ['--text-2', '--surface-raised'],
  ['--text-3', '--bg'], ['--text-3', '--surface'], ['--text-3', '--surface-2'], ['--text-3', '--surface-raised'],
  ['--accent', '--surface'], ['--accent', '--bg'], ['--accent', '--surface-raised'], ['--accent', '--accent-soft'],
  ['--on-accent', '--accent'], ['--on-accent', '--accent-hover'],
  ['--gain', '--surface'], ['--gain', '--bg'], ['--gain', '--surface-raised'],
  ['--loss', '--surface'], ['--loss', '--bg'], ['--loss', '--surface-raised'],
  ['--warning', '--surface'], ['--warning', '--bg'], ['--warning', '--surface-raised'],
  ['--gain', '--gain-soft'], ['--loss', '--loss-soft'], ['--warning', '--warning-soft'],
] as const

// ---- 3:1: UI boundaries and chart marks ----

const GRAPHICS = [
  ['--control-border', '--surface'], ['--control-border', '--bg'],
  ['--focus-ring', '--surface'], ['--focus-ring', '--bg'],
  ['--c2', '--surface'], ['--c5', '--surface'], ['--c7', '--surface'], ['--c8', '--surface'],
  ['--c1', '--surface'], ['--c3', '--surface'], ['--c4', '--surface'], ['--c6', '--surface'],
] as const

const COLOUR_TOKENS = [
  '--bg', '--surface', '--surface-raised', '--surface-2', '--border', '--border-soft', '--border-strong', '--control-border',
  '--text-1', '--text-2', '--text-3',
  '--accent', '--accent-hover', '--on-accent', '--accent-soft', '--focus-ring', '--gain', '--loss', '--warning',
  '--gain-soft', '--loss-soft', '--warning-soft', '--c1', '--c2', '--c3', '--c4', '--c5', '--c6', '--c7', '--c8',
  '--band-tail-alpha', '--band-outer-alpha', '--band-inner-alpha', '--path-alpha',
  '--shadow-1', '--shadow-2', '--shadow-3', '--scrim', '--surface-texture',
]

for (const { palette, theme: name, tokens: theme } of VARIANTS) {
  const tag = `${palette} ${name}`

  test(`${tag}: every body text pair of design-system 1.8 meets 4.5:1`, () => {
    const bad: string[] = []
    for (const [fg, bg] of BODY_TEXT) {
      const r = ratio(theme, fg, bg)
      if (r < 4.5) bad.push(`${fg} on ${bg}: ${r.toFixed(2)}`)
    }
    expect(bad).toEqual([])
  })

  test(`${tag}: UI boundaries, focus ring and categorical marks meet 3:1`, () => {
    const bad: string[] = []
    for (const [fg, bg] of GRAPHICS) {
      const r = ratio(theme, fg, bg)
      if (r < 3) bad.push(`${fg} on ${bg}: ${r.toFixed(2)}`)
    }
    expect(bad).toEqual([])
  })

  test(`${tag}: the median line (3:1) and the labels (4.5:1) read on the inner band of the fan`, () => {
    for (const under of ['--surface', '--surface-raised']) {
      const base = color(theme, under)
      const inner = over(theme, '--accent', Number(theme['--band-inner-alpha']), base)
      expect(contrastRatio(color(theme, '--accent'), inner), under).toBeGreaterThanOrEqual(3)
      expect(contrastRatio(color(theme, '--text-1'), inner), under).toBeGreaterThanOrEqual(4.5)
    }
  })

  test(`${tag}: histogram bars (grey, below start, above target) reach 3:1 against the surface`, () => {
    const surface = color(theme, '--surface')
    const marks: [string, string, string][] = [
      ['bar', '--text-3', '--hist-bar-alpha'],
      ['below start', '--loss', '--hist-below-alpha'],
      ['above target', '--gain', '--hist-above-alpha'],
    ]
    for (const [label, tok, alphaTok] of marks) {
      const bar = over(theme, tok, Number(theme[alphaTok]), surface)
      expect(contrastRatio(bar, surface), label).toBeGreaterThanOrEqual(3)
    }
  })

  test(`${tag}: the chart alphas are numbers between 0 and 1`, () => {
    for (const k of ['--band-tail-alpha', '--band-outer-alpha', '--band-inner-alpha', '--path-alpha', '--hist-bar-alpha', '--hist-below-alpha', '--hist-above-alpha']) {
      const v = Number(theme[k])
      expect(v, k).toBeGreaterThan(0)
      expect(v, k).toBeLessThan(1)
    }
  })

  test(`${tag}: every colour and depth token exists`, () => {
    for (const k of COLOUR_TOKENS) expect(theme[k], `${tag} ${k}`).toBeTruthy()
  })

  test(`${tag}: the soft border is quieter than the border, which is quieter than the strong border`, () => {
    const surface = color(theme, '--surface')
    const soft = contrastRatio(color(theme, '--border-soft'), surface)
    const normal = contrastRatio(color(theme, '--border'), surface)
    const strong = contrastRatio(color(theme, '--border-strong'), surface)
    expect(soft).toBeLessThan(normal)
    expect(normal).toBeLessThan(strong)
    expect(soft).toBeGreaterThanOrEqual(1.02) // visible at all
    // about half the contrast of --border (in terms of the excess over 1:1), within a generous tolerance
    const share = (soft - 1) / (normal - 1)
    expect(share, `${tag} border-soft share ${share.toFixed(2)}`).toBeGreaterThan(0.25)
    expect(share, `${tag} border-soft share ${share.toFixed(2)}`).toBeLessThan(0.75)
  })

  test(`${tag}: the raised surface sits above the surface (brighter in dark, at least as bright in light)`, () => {
    const lum = (n: string) => contrastRatio(color(theme, n), '#000000')
    if (name === 'dark') expect(lum('--surface-raised')).toBeGreaterThan(lum('--surface'))
    else expect(lum('--surface-raised')).toBeGreaterThanOrEqual(lum('--surface'))
  })

  test(`${tag}: no purple, violet or indigo hue in any token value`, () => {
    for (const [k, v] of Object.entries(theme)) {
      const p = /^#|^rgb\(/.test(v) ? parseColor(v) : null
      if (!p) continue
      const [r, g, b] = p
      expect(b > g + 20 && r > g + 20, `${tag} ${k} ${v}`).toBe(false)
    }
  })

  test(`${tag}: the bronze accent hue stays at least 40 degrees from gain and loss (warning is amber and may sit near it)`, () => {
    const a = hue(theme, '--accent')
    for (const n of ['--gain', '--loss']) {
      expect(hueGap(a, hue(theme, n)), `${tag} accent vs ${n}`).toBeGreaterThanOrEqual(40)
    }
    // the accent is a muted bronze: hue between 30 and 45
    expect(a).toBeGreaterThanOrEqual(30)
    expect(a).toBeLessThanOrEqual(45)
  })

  test(`${tag}: gain, loss and warning keep their hue families`, () => {
    const g = hue(theme, '--gain')
    const l = hue(theme, '--loss')
    const w = hue(theme, '--warning')
    expect(g).toBeGreaterThan(130)
    expect(g).toBeLessThan(170)
    expect(l < 15 || l > 345).toBe(true)
    expect(w).toBeGreaterThan(25)
    expect(w).toBeLessThan(50)
  })

  test(`${tag}: the categorical palette starts with the accent and follows the semantic colours`, () => {
    expect(theme['--c1']).toBe(theme['--accent'])
    expect(theme['--c3']).toBe(theme['--gain'])
    expect(theme['--c4']).toBe(theme['--warning'])
    expect(theme['--c6']).toBe(theme['--loss'])
    expect(theme['--c8']).toBe(theme['--text-3'])
  })

  test(`${tag}: depth shadows are two layers`, () => {
    for (const k of ['--shadow-1', '--shadow-2', '--shadow-3']) {
      expect(theme[k].split(/\)\s*,\s*/).length, `${tag} ${k}`).toBe(2)
    }
  })

  test(`${tag}: the page texture is an SVG noise at an opacity of 0.04 or less (not a gradient)`, () => {
    const t = theme['--surface-texture']
    expect(t).toMatch(/^url\("data:image\/svg\+xml/)
    expect(t).toContain('feTurbulence')
    expect(t).not.toMatch(/gradient/i)
    const op = Number(t.match(/opacity='([\d.]+)'/)?.[1])
    expect(op).toBeGreaterThan(0)
    expect(op).toBeLessThanOrEqual(0.04)
  })
}

test('depth shadows get lighter in light themes and the dark ones are darker', () => {
  const alphas = (t: Tokens) => [...t['--shadow-2'].matchAll(/\/\s*([\d.]+)\)/g)].map((m) => Number(m[1]))
  expect(Math.max(...alphas(dark))).toBeGreaterThan(Math.max(...alphas(light)))
})

test('--texture-opacity is a number of 0.04 or less in the dark base block; --shadow-pop stays as an alias of --shadow-3', () => {
  expect(Number(dark['--texture-opacity'])).toBeLessThanOrEqual(0.04)
  expect(dark['--shadow-pop']).toBe('var(--shadow-3)')
})

test('a single palette: no data-palette selector remains in theme.css, and the neutrals are warm (red at least blue)', () => {
  expect(css).not.toMatch(/data-palette/)
  for (const v of VARIANTS) {
    for (const n of ['--bg', '--surface', '--surface-2']) {
      const [r, , b] = parseColor(color(v.tokens, n))!
      expect(r, `${v.theme} ${n}`).toBeGreaterThanOrEqual(b)
    }
  }
})

test('the light cream canvas is warm but not yellow: hue 35 to 45 degrees, saturation under 0.12', () => {
  const [r, g, b] = parseColor(color(light, '--bg'))!.map((x) => x / 255)
  const sat = (Math.max(r, g, b) - Math.min(r, g, b)) / Math.max(r, g, b)
  expect(hue(light, '--bg')).toBeGreaterThanOrEqual(35)
  expect(hue(light, '--bg')).toBeLessThanOrEqual(45)
  expect(sat).toBeLessThan(0.12)
})

test('Observatory values: warm near-black neutrals with a bronze accent, warm ivory light', () => {
  expect(dark['--bg']).toBe('#0f0e0c')
  expect(dark['--surface']).toBe('#151412')
  expect(dark['--surface-raised']).toBe('#1b1a17')
  expect(dark['--border']).toBe('#2e2b26')
  expect(dark['--text-1']).toBe('#f1ece2')
  expect(dark['--accent']).toBe('#b8995f')
  expect(dark['--gain']).toBe('#4cb86e')
  expect(dark['--loss']).toBe('#e5646e')
  expect(dark['--warning']).toBe('#e6b43c')
  expect(light['--bg']).toBe('#f3eee3')
  expect(light['--surface']).toBe('#faf7f0')
  expect(light['--text-1']).toBe('#1c1812')
  expect(light['--accent']).toBe('#7d5a1c')
  expect(light['--loss']).toBe('#b5303c')
  expect(light['--warning']).toBe('#8f5a00')
})

test('the outer fan bands are clearly visible in dark: the outer band differs from the surface by at least 1.25:1', () => {
  const surface = color(dark, '--surface')
  const outer = over(dark, '--accent', Number(dark['--band-outer-alpha']), surface)
  expect(contrastRatio(outer, surface)).toBeGreaterThanOrEqual(1.25)
})

test('--focus-ring is the accent, and the unused --grid token is gone', () => {
  for (const v of VARIANTS) {
    expect(v.tokens['--grid'], `${v.palette} ${v.theme}`).toBeUndefined()
    expect(color(v.tokens, '--focus-ring'), `${v.palette} ${v.theme}`).toBe(color(v.tokens, '--accent'))
  }
})

test('the legacy token names and Tailwind colour names are gone', () => {
  for (const legacy of ['--text', '--text-dim', '--up', '--down', '--warn', '--info', '--elevated', '--hover', '--accent-1', '--accent-2', '--accent-3', '--panel', '--panel-border', '--glass', '--grad', '--font-display']) {
    expect(css, legacy).not.toMatch(new RegExp(`${legacy}\\s*:`))
  }
  for (const legacy of ['up', 'down', 'warn', 'info', 'cyan', 'violet', 'hover', 'elevated']) expect(css, legacy).not.toContain(`--color-${legacy}:`)
})

/** theme.css without its token blocks (the two base blocks). */
function outsideTokens(text: string): string {
  return text
    .replace(/:root,\s*:root\[data-theme="dark"\]\s*\{[\s\S]*?\n\}/, '')
    .replace(/:root\[data-theme="light"\]\s*\{[\s\S]*?\n\}/, '')
    .replace(/:root\[data-palette="[a-z]+"\][^{]*\{[\s\S]*?\n\}/g, '')
}

test('flat: no gradient, blur, glow, glass, mesh or clip path in the stylesheet; the texture and colour literals live in token blocks only', () => {
  expect(outsideTokens(css)).not.toMatch(/linear-gradient|radial-gradient|conic-gradient|repeating-linear-gradient/) // only the --spark-fill token
  expect(css).not.toMatch(/backdrop-filter|-webkit-backdrop-filter/)
  expect(css).not.toMatch(/clip-path|skewX/)
  expect(css).not.toMatch(/--glow|--sheen|--mesh-a:\s*rgb|--screen-bg|--wash/)
  expect(css).not.toMatch(/var\(--mx|var\(--my/) // no pointer sheen
  const outside = outsideTokens(css)
  expect(outside).not.toMatch(/feTurbulence/)
  expect(outside).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
  expect(outside).not.toMatch(/rgba?\(/)
})

test('type: IBM Plex Sans for UI text, IBM Plex Mono for code, tabular lining figures for numbers', () => {
  expect(css).toMatch(/--font-sans:\s*"IBM Plex Sans Variable"/)
  expect(css).toMatch(/--font-mono:\s*"IBM Plex Mono"/)
  expect(css).toMatch(/tabular-nums lining-nums/)
  expect(css).toMatch(/\.num\b/)
  expect(css).not.toMatch(/Inter Variable|Space Grotesk|JetBrains Mono/)
  expect(mainTsx).toMatch(/@fontsource-variable\/ibm-plex-sans/)
  expect(mainTsx).toMatch(/@fontsource\/ibm-plex-mono/)
  expect(mainTsx).not.toMatch(/inter|space-grotesk|jetbrains/i)
  expect(indexHtml).not.toMatch(/Inter|Space Grotesk|JetBrains/)
  expect(css).toMatch(/body\s*\{[\s\S]*?font-size: 14px;[\s\S]*?line-height: 20px/)
})

test('type scale: the default Tailwind sizes are reset and exactly six remain (12, 14, 16, 20, 28, 40)', () => {
  expect(css).toMatch(/--text-\*:\s*initial/)
  const sizes = [...css.matchAll(/--text-(xs|sm|base|lg|xl|2xl|3xl|4xl):\s*([\d.]+)rem;/g)].map((m) => [m[1], Number(m[2]) * 16])
  expect(sizes).toEqual([['xs', 12], ['sm', 14], ['base', 16], ['lg', 20], ['xl', 28], ['2xl', 40]])
})

test('display type classes: .type-kpi is 32/40 at 300, .type-display is 40/48 (32/40 below 768 px) at 300', () => {
  expect(css).toMatch(/\.type-kpi\s*\{[^}]*font-size: 2rem;[^}]*line-height: 2\.5rem;[^}]*font-weight: 300;[^}]*tabular-nums/)
  expect(css).toMatch(/\.type-display\s*\{[^}]*font-size: 2\.5rem;[^}]*line-height: 3rem;[^}]*font-weight: 300;[^}]*letter-spacing: -0\.025em/)
  expect(css).toMatch(/@media \(max-width: 767px\)\s*\{\s*\.type-display\s*\{[^}]*font-size: 2rem;[^}]*line-height: 2\.5rem/)
})

test('Tailwind aliases of the tokens exist', () => {
  for (const [alias, token] of [
    ['bg', 'bg'], ['surface', 'surface'], ['surface-raised', 'surface-raised'], ['surface-2', 'surface-2'], ['line', 'border'],
    ['line-soft', 'border-soft'], ['line-strong', 'border-strong'],
    ['control', 'control-border'], ['ink', 'text-1'], ['ink-2', 'text-2'], ['muted', 'text-3'], ['accent', 'accent'],
    ['accent-hover', 'accent-hover'], ['on-accent', 'on-accent'], ['accent-soft', 'accent-soft'], ['gain', 'gain'], ['loss', 'loss'],
    ['warning', 'warning'], ['gain-soft', 'gain-soft'], ['loss-soft', 'loss-soft'], ['warning-soft', 'warning-soft'],
  ]) expect(css, alias).toContain(`--color-${alias}: var(--${token});`)
  expect(css).toMatch(/--radius-sm: 4px[\s\S]*--radius-md: 6px[\s\S]*--radius-lg: 8px/)
})

test('theme classes exist: .num .card .card-raised .card-interactive .hover-lift .pressable .reveal-item .skeleton .type-kpi .type-display .chart-bleed .sticky-summary .texture .field .view-enter', () => {
  for (const c of ['.num', '.card', '.card-raised', '.card-interactive', '.hover-lift', '.pressable', '.reveal-item', '.skeleton', '.type-kpi', '.type-display', '.chart-bleed', '.sticky-summary', '.texture', '.field', '.view-enter']) expect(css, c).toContain(c)
  expect(css).toMatch(/\.card\s*\{[\s\S]*?border: 1px solid var\(--border-soft\)[\s\S]*?border-radius: var\(--radius-lg\)/)
  expect(css).toMatch(/\.card\s*\{[\s\S]*?padding: 16px/)
  expect(css).toMatch(/\.card\s*\{[\s\S]*?background: var\(--surface\)[\s\S]*?box-shadow: var\(--shadow-1\)/)
  expect(css).toMatch(/\.card-raised\s*\{[^}]*background: var\(--surface-raised\)[^}]*box-shadow: var\(--shadow-2\)/)
  expect(css).toMatch(/\.texture\s*\{\s*background-image: var\(--surface-texture\)/)
  expect(css).toMatch(/body\s*\{[^}]*background-image: var\(--surface-texture\)/)
  expect(css).toMatch(/\.sticky-summary\s*\{[^}]*position: sticky;[^}]*bottom: 0;[^}]*var\(--shadow-3\)[^}]*background: var\(--surface\)|\.sticky-summary\s*\{[^}]*position: sticky;[^}]*bottom: 0;[^}]*background: var\(--surface\);[^}]*var\(--shadow-3\)/)
  expect(css).toMatch(/\.chart-bleed\s*\{[^}]*margin-inline: calc\(var\(--page-pad\) \* -1\)/)
  expect(css).toMatch(/forced-colors: active[\s\S]*--surface-texture: none/)
})

test('focus: a 2 px ring in the focus-ring colour, 2 px offset', () => {
  expect(css).toMatch(/:focus-visible\s*\{\s*outline: 2px solid var\(--focus-ring\);\s*outline-offset: 2px/)
})

test('motion tokens: the Wave 14 scale, the four easings and the stagger step', () => {
  expect(motion['--dur-fast']).toBe('150ms')
  expect(motion['--dur-base']).toBe('220ms')
  expect(motion['--dur-slow']).toBe('320ms')
  expect(motion['--dur-draw']).toBe('400ms')
  expect(motion['--ease-out']).toBe('cubic-bezier(0.22, 1, 0.36, 1)')
  expect(motion['--ease-in']).toBe('cubic-bezier(0.4, 0, 1, 1)')
  expect(motion['--ease-in-out']).toBe('cubic-bezier(0.65, 0, 0.35, 1)')
  expect(motion['--ease-spring']).toBe('cubic-bezier(0.34, 1.12, 0.64, 1)')
  expect(motion['--stagger']).toBe('40ms')
})

test('reduced motion: the media query zeroes every duration and disables animation; html[data-motion="off"] does the same', () => {
  expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*--dur-fast: 0ms;[\s\S]*--dur-base: 0ms;[\s\S]*--dur-slow: 0ms;[\s\S]*--dur-draw: 0ms[\s\S]*animation: none !important/)
  expect((css.match(/@media \(prefers-reduced-motion: reduce\)/g) ?? []).length).toBe(1)
  expect(css).toMatch(/html\[data-motion="off"\]\s*\{[^}]*--dur-fast: 0ms;[^}]*--dur-base: 0ms;[^}]*--dur-slow: 0ms;[^}]*--dur-draw: 0ms/)
  expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*\.pressable:active\s*\{\s*transform: none !important/)
})

test('no CSS rule carries an animation fill mode of both or forwards on a view or section wrapper', () => {
  // Exit animations of layers that are unmounted when they end (data-state="closing") and view transition pseudo elements
  // are exempt: they never stay on a finished view, so no transform is left behind.
  const exempt = /[^{}]*(data-state="closing"|::view-transition)[^{}]*\{[^}]*\}/g
  expect(css.replace(exempt, '')).not.toMatch(/animation:[^;]*\b(both|forwards)\b[^;]*;/)
})

test('hover and press motion is limited to the lift (translateY(-1px)) and the press (scale(0.98)); nothing else moves on interaction', () => {
  const moves = [...css.matchAll(/([^{}]*:(?:hover|active|focus-visible)[^{}]*)\{([^}]*(?:translate|scale)\([^}]*)\}/g)]
  for (const [, selector, body] of moves) {
    const sel = selector.trim()
    if (/none/.test(body)) continue // reset rules under reduced motion
    if (/translateY\(-1px\)/.test(body)) expect(sel, sel).toMatch(/\.card-interactive:hover|\.hover-lift:hover/)
    else if (/scale\(0\.98\)/.test(body)) expect(sel, sel).toMatch(/\.pressable:active/)
    else throw new Error(`unexpected interaction transform: ${sel} ${body}`)
  }
  expect(moves.length).toBeGreaterThan(0)
  expect(css).toMatch(/@media \(hover: hover\)\s*\{[\s\S]*?translateY\(-1px\)/)
})

test('Observatory: the dark ground is a warm near-black (luminance under 0.01), panels one step lighter, and the new class names exist', () => {
  const lum = (n: string) => contrastRatio(color(dark, n), '#000000')
  expect(lum("--bg")).toBeLessThan(1.3)
  expect(lum('--surface')).toBeGreaterThan(lum('--bg'))
  for (const c of ['.eyebrow', '.panel', '.panel-grid', '.status-dot', '.chip-outline', '.title-glyph', '.search-pill', '.metric-triplet', '.type-display']) {
    expect(css, c).toContain(c)
  }
  for (const v of ['ok', 'warn', 'idle', 'err']) expect(css).toContain(`.status-dot.${v}`)
  expect(css).toMatch(/--spark-fill:\s*linear-gradient/)
  expect(css).toMatch(/\.type-display \{[^}]*font-weight: 300/)
})

test('A2 and A5: forced colours mark selected states, and coarse pointers get 44 px minimums', () => {
  expect(css).toMatch(/forced-colors: active[\s\S]*\[aria-checked="true"][\s\S]*Highlight/)
  for (const a of ['aria-selected="true"', 'aria-pressed="true"', 'role="switch"']) expect(css).toContain(a)
  expect(css).toMatch(/pointer: coarse[\s\S]*input\[type="range"][\s\S]*min-height: 44px/)
})
