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
  const m = css.match(new RegExp(`${selector.source}\\s*\\{([\\s\\S]*?)\\n\\}`))
  if (!m) throw new Error(`no rule for ${selector}`)
  const out: Record<string, string> = {}
  for (const d of m[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[d[1]] = d[2].trim()
  return out
}

const dark = vars(/:root,\s*:root\[data-theme="dark"\]/)
const light = { ...dark, ...vars(/:root\[data-theme="light"\]/) }
const THEMES = [['dark', dark], ['light', light]] as const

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

// ---- design-system 1.8: body text, 4.5:1 ----

const BODY_TEXT = [
  ['--text-1', '--bg'], ['--text-1', '--surface'],
  ['--text-2', '--surface'], ['--text-2', '--surface-2'],
  ['--text-3', '--bg'], ['--text-3', '--surface'], ['--text-3', '--surface-2'],
  ['--accent', '--surface'], ['--accent', '--bg'], ['--accent', '--accent-soft'],
  ['--on-accent', '--accent'], ['--on-accent', '--accent-hover'],
  ['--gain', '--surface'], ['--gain', '--bg'],
  ['--loss', '--surface'], ['--loss', '--bg'],
  ['--warning', '--surface'], ['--warning', '--bg'],
  ['--gain', '--gain-soft'], ['--loss', '--loss-soft'], ['--warning', '--warning-soft'],
] as const

// ---- 3:1: UI boundaries and chart marks ----

const GRAPHICS = [
  ['--control-border', '--surface'], ['--control-border', '--bg'],
  ['--focus-ring', '--surface'],
  ['--c2', '--surface'], ['--c5', '--surface'], ['--c7', '--surface'], ['--c8', '--surface'],
  ['--c1', '--surface'], ['--c3', '--surface'], ['--c4', '--surface'], ['--c6', '--surface'],
] as const

for (const [name, theme] of THEMES) {
  test(`${name} theme: every body text pair of design-system 1.8 meets 4.5:1`, () => {
    const bad: string[] = []
    for (const [fg, bg] of BODY_TEXT) {
      const r = ratio(theme, fg, bg)
      if (r < 4.5) bad.push(`${fg} on ${bg}: ${r.toFixed(2)}`)
    }
    expect(bad).toEqual([])
  })

  test(`${name} theme: UI boundaries, focus ring and categorical marks meet 3:1`, () => {
    const bad: string[] = []
    for (const [fg, bg] of GRAPHICS) {
      const r = ratio(theme, fg, bg)
      if (r < 3) bad.push(`${fg} on ${bg}: ${r.toFixed(2)}`)
    }
    expect(bad).toEqual([])
  })

  test(`${name} theme: the median line (3:1) and the labels (4.5:1) read on the inner band of the fan`, () => {
    const surface = color(theme, '--surface')
    const inner = over(theme, '--accent', Number(theme['--band-inner-alpha']), surface)
    expect(contrastRatio(color(theme, '--accent'), inner)).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(color(theme, '--text-1'), inner)).toBeGreaterThanOrEqual(4.5)
  })

  test(`${name} theme: histogram bars (grey, below start, above target) reach 3:1 against the surface`, () => {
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

  test(`${name} theme: the percentile line (accent) on the surface is at least 3:1`, () => {
    expect(ratio(theme, '--accent', '--surface')).toBeGreaterThanOrEqual(3)
  })

  test(`${name} theme: the chart alphas are numbers between 0 and 1`, () => {
    for (const k of ['--band-tail-alpha', '--band-outer-alpha', '--band-inner-alpha', '--path-alpha', '--hist-bar-alpha', '--hist-below-alpha', '--hist-above-alpha']) {
      const v = Number(theme[k])
      expect(v, k).toBeGreaterThan(0)
      expect(v, k).toBeLessThan(1)
    }
  })

  test(`${name} theme: every new token exists`, () => {
    for (const k of [
      '--bg', '--surface', '--surface-2', '--border', '--border-strong', '--control-border', '--text-1', '--text-2', '--text-3',
      '--accent', '--accent-hover', '--on-accent', '--accent-soft', '--focus-ring', '--gain', '--loss', '--warning',
      '--gain-soft', '--loss-soft', '--warning-soft', '--c1', '--c2', '--c3', '--c4', '--c5', '--c6', '--c7', '--c8',
      '--grid', '--band-tail-alpha', '--band-outer-alpha', '--band-inner-alpha', '--path-alpha', '--shadow-pop', '--scrim',
      '--dur-fast', '--dur-base', '--dur-slow', '--ease-out', '--ease-in',
    ]) expect(theme[k], `${name} ${k}`).toBeTruthy()
  })
}

test('Plain Ledger values are used as specified (neutral greys, one slate blue accent)', () => {
  expect(dark['--bg']).toBe('#0e0f11')
  expect(dark['--surface']).toBe('#16181b')
  expect(dark['--surface-2']).toBe('#1d2024')
  expect(dark['--border']).toBe('#2a2e33')
  expect(dark['--border-strong']).toBe('#3a3f46')
  expect(dark['--control-border']).toBe('#6e757f')
  expect(dark['--text-3']).toBe('#969ca6')
  expect(dark['--text-2']).toBe('#bac0c8')
  expect(dark['--text-1']).toBe('#ecedef')
  expect(dark['--accent']).toBe('#7aa7cf')
  expect(dark['--accent-hover']).toBe('#94badb')
  expect(dark['--on-accent']).toBe('#0e0f11')
  expect(dark['--accent-soft']).toBe('#1b2733')
  expect(dark['--gain']).toBe('#4cb386')
  expect(dark['--loss']).toBe('#e07a72')
  expect(dark['--warning']).toBe('#e3a24a')
  expect(light['--bg']).toBe('#f7f7f8')
  expect(light['--surface']).toBe('#ffffff')
  expect(light['--surface-2']).toBe('#f1f2f4')
  expect(light['--border']).toBe('#e2e4e8')
  expect(light['--border-strong']).toBe('#c9cdd3')
  expect(light['--control-border']).toBe('#858b94')
  expect(light['--text-3']).toBe('#5e6570')
  expect(light['--text-2']).toBe('#454b54')
  expect(light['--text-1']).toBe('#16181d')
  expect(light['--accent']).toBe('#2f5f8a')
  expect(light['--accent-hover']).toBe('#264e72')
  expect(light['--on-accent']).toBe('#ffffff')
  expect(light['--accent-soft']).toBe('#e8eff6')
  expect(light['--gain']).toBe('#1f7a4d')
  expect(light['--loss']).toBe('#b23b3b')
  expect(light['--warning']).toBe('#9a5800')
  expect(dark['--band-inner-alpha']).toBe('0.41')
  expect(light['--band-inner-alpha']).toBe('0.33')
  expect(dark['--shadow-pop']).toMatch(/rgb\(0 0 0 \/ 0\.4\)/)
  expect(light['--shadow-pop']).toMatch(/rgb\(22 24 29 \/ 0\.08\)/)
})

test('the categorical palette starts with the accent, follows the semantic colours and has no purple, pink or violet', () => {
  for (const theme of [dark, light]) {
    expect(theme['--c1']).toBe(theme['--accent'])
    expect(theme['--c3']).toBe(theme['--gain'])
    expect(theme['--c4']).toBe(theme['--warning'])
    expect(theme['--c6']).toBe(theme['--loss'])
    expect(theme['--c8']).toBe(theme['--text-3'])
    for (let i = 1; i <= 8; i++) {
      const p = parseColor(color(theme, `--c${i}`))!
      const [r, g, b] = p
      // purple, violet and pink have blue above green and red above green (or red near blue with green far lower)
      const purpleish = b > g + 20 && r > g + 20
      expect(purpleish, `--c${i} ${theme[`--c${i}`]}`).toBe(false)
    }
  }
})

test('the legacy names that unmigrated code still reads are aliases of the new tokens in both themes', () => {
  for (const [name, theme] of THEMES) {
    const same = (legacy: string, current: string) => expect(color(theme, legacy), `${name} ${legacy}`).toBe(color(theme, current))
    same('--text', '--text-1')
    same('--text-dim', '--text-2')
    same('--up', '--gain')
    same('--down', '--loss')
    same('--warn', '--warning')
    same('--info', '--accent')
    same('--elevated', '--surface')
    same('--accent-1', '--accent')
    same('--accent-2', '--c2')
    same('--panel', '--surface')
    same('--panel-border', '--border')
    same('--grid', '--border')
    same('--focus-ring', '--accent')
  }
  expect(css).toMatch(/--font-display: var\(--font-sans\)/)
})

test('flat: no gradient, blur, glow, glass, mesh, clip path or grain in the stylesheet', () => {
  expect(css).not.toMatch(/linear-gradient|radial-gradient|conic-gradient|repeating-linear-gradient/)
  expect(css).not.toMatch(/backdrop-filter|-webkit-backdrop-filter/)
  expect(css).not.toMatch(/clip-path|feTurbulence|skewX/)
  expect(css).not.toMatch(/--glow|--sheen|--mesh-a:\s*rgb|--screen-bg|--wash/)
  expect(css).not.toMatch(/var\(--mx|var\(--my/) // no pointer sheen
  // the stylesheet carries no colour literal outside the token blocks
  const outside = css.replace(/:root,\s*:root\[data-theme="dark"\]\s*\{[\s\S]*?\n\}/, '').replace(/:root\[data-theme="light"\]\s*\{[\s\S]*?\n\}/, '')
  expect(outside).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
  expect(outside).not.toMatch(/rgba?\(/)
})

test('no purple: no violet or indigo hue in any token value', () => {
  for (const [name, theme] of THEMES) {
    for (const [k, v] of Object.entries(theme)) {
      const p = /^#|^rgb/.test(v) ? parseColor(v) : null
      if (!p) continue
      const [r, g, b] = p
      expect(b > g + 20 && r > g + 20, `${name} ${k} ${v}`).toBe(false)
    }
  }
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

test('Tailwind aliases of the tokens exist, plus the legacy names that 13c removes', () => {
  for (const [alias, token] of [
    ['bg', 'bg'], ['surface', 'surface'], ['surface-2', 'surface-2'], ['line', 'border'], ['line-strong', 'border-strong'],
    ['control', 'control-border'], ['ink', 'text-1'], ['ink-2', 'text-2'], ['muted', 'text-3'], ['accent', 'accent'],
    ['accent-hover', 'accent-hover'], ['on-accent', 'on-accent'], ['accent-soft', 'accent-soft'], ['gain', 'gain'], ['loss', 'loss'],
    ['warning', 'warning'], ['gain-soft', 'gain-soft'], ['loss-soft', 'loss-soft'], ['warning-soft', 'warning-soft'],
  ]) expect(css, alias).toContain(`--color-${alias}: var(--${token});`)
  for (const legacy of ['up', 'down', 'warn', 'info', 'cyan', 'violet', 'hover', 'elevated']) expect(css, legacy).toContain(`--color-${legacy}:`)
  expect(css).toMatch(/--radius-sm: 4px[\s\S]*--radius-md: 6px[\s\S]*--radius-lg: 8px/)
})

test('base classes exist: .num .card .card-interactive .field .skeleton .view-enter', () => {
  for (const c of ['.num', '.card', '.card-interactive', '.field', '.skeleton', '.view-enter']) expect(css, c).toContain(c)
  expect(css).toMatch(/\.card\s*\{[\s\S]*?border-radius: var\(--radius-lg\)/)
  expect(css).toMatch(/\.card\s*\{[\s\S]*?padding: 16px/)
})

test('focus: a 2 px ring in the focus-ring colour, 2 px offset', () => {
  expect(css).toMatch(/:focus-visible\s*\{\s*outline: 2px solid var\(--focus-ring\);\s*outline-offset: 2px/)
})

test('motion tokens: 150, 200 and 300 ms and the two easings; reduced motion zeroes them and disables animation', () => {
  expect(dark['--dur-fast']).toBe('150ms')
  expect(dark['--dur-base']).toBe('200ms')
  expect(dark['--dur-slow']).toBe('300ms')
  expect(dark['--ease-out']).toBe('cubic-bezier(0.2, 0, 0, 1)')
  expect(dark['--ease-in']).toBe('cubic-bezier(0.4, 0, 1, 1)')
  expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*--dur-base: 0ms[\s\S]*animation: none !important/)
  expect((css.match(/@media \(prefers-reduced-motion: reduce\)/g) ?? []).length).toBe(1)
})

test('no CSS rule carries an animation fill mode of both or forwards on a view or section wrapper', () => {
  // Exit animations of layers that are unmounted when they end (data-state="closing") and view transition pseudo elements
  // are exempt: they never stay on a finished view, so no transform is left behind.
  const exempt = /[^{}]*(data-state="closing"|::view-transition)[^{}]*\{[^}]*\}/g
  expect(css.replace(exempt, '')).not.toMatch(/animation:[^;]*\b(both|forwards)\b[^;]*;/)
})

test('no hover or press motion: no translate or scale on interaction', () => {
  expect(css).not.toMatch(/:(hover|active|focus-visible)[^{]*\{[^}]*(translate|scale)\(/)
})
