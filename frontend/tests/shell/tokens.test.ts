/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'
import { contrastRatio, lerpColor, parseColor } from '../../src/charts/plotTheme'
import { GROUP_PALETTE } from '../../src/components/backdrop/hues'

const css = readFileSync(resolve(process.cwd(), 'src/theme.css'), 'utf8') // vitest runs from frontend/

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

/** Resolve var(--x) and flatten any alpha over `over`. */
function solid(v: string, theme: Record<string, string>, over: string): string {
  const ref = v.match(/^var\((--[\w-]+)\)$/)
  const val = ref ? theme[ref[1]] : v
  const p = parseColor(val)
  if (!p) throw new Error(`cannot parse ${val}`)
  return p[3] < 1 ? lerpColor(over, `rgb(${p[0]},${p[1]},${p[2]})`, p[3]) : `rgb(${p[0]},${p[1]},${p[2]})`
}

const BODY_TEXT = [
  ['--text', '--bg'], ['--text', '--surface'], ['--text', '--elevated'],
  ['--text-dim', '--bg'], ['--text-dim', '--surface'], ['--text-dim', '--elevated'],
  ['--accent', '--bg'], ['--accent', '--surface'], ['--accent', '--elevated'],
  ['--up', '--surface'], ['--down', '--surface'], ['--warn', '--surface'], ['--info', '--surface'],
  ['--up', '--elevated'], ['--down', '--elevated'], ['--warn', '--elevated'], ['--info', '--elevated'],
  ['--on-btn', '--btn-from'], ['--on-btn', '--btn-to'],
] as const

for (const [name, theme] of [['dark', dark], ['light', light]] as const) {
  test(`${name} theme: every text/background pair meets WCAG AA (4.5:1)`, () => {
    const bad: string[] = []
    for (const [fg, bg] of BODY_TEXT) {
      const b = solid(`var(${bg})`, theme, theme['--bg'])
      const f = solid(`var(${fg})`, theme, b)
      const r = contrastRatio(f, b)
      if (r < 4.5) bad.push(`${fg} on ${bg}: ${r.toFixed(2)}`)
    }
    expect(bad).toEqual([])
  })

  test(`${name} theme: tinted badge/chip backgrounds keep text AA`, () => {
    const bad: string[] = []
    const surface = solid('var(--surface)', theme, theme['--bg'])
    for (const tone of ['--up', '--down', '--warn', '--info', '--accent'] as const) {
      const fg = solid(`var(${tone})`, theme, surface)
      const tint = lerpColor(surface, fg, 0.15) // bg-<tone>/15
      const r = contrastRatio(fg, tint)
      if (r < 4.5) bad.push(`${tone} on its 15% tint: ${r.toFixed(2)}`)
    }
    expect(bad).toEqual([])
  })

  test(`${name} theme: control borders reach 3:1 against the surface (WCAG 1.4.11)`, () => {
    const surface = solid('var(--surface)', theme, theme['--bg'])
    expect(contrastRatio(solid('var(--control-border)', theme, surface), surface)).toBeGreaterThanOrEqual(3)
  })
}

test('Midnight Indigo palette values are used as specified (blue black and cool porcelain, one indigo to violet accent)', () => {
  expect(dark['--bg']).toBe('#0a0c12')
  expect(dark['--glass']).toBe('rgb(20 24 36 / 0.72)')
  expect(dark['--text']).toBe('#eef1f7')
  expect(dark['--text-dim']).toBe('#a3acbf')
  expect(dark['--accent']).toBe('#8b8cff') // indigo
  expect(dark['--accent-2']).toBe('#b49cff') // violet, the gradient end
  expect(dark['--up']).toBe('#34d399')
  expect(dark['--down']).toBe('#fb7185')
  expect(dark['--warn']).toBe('#fbbf24')
  expect(dark['--info']).toBe('#7dd3fc')
  expect(light['--bg']).toBe('#f5f6fa') // cool porcelain
  expect(light['--glass']).toBe('rgb(255 255 255 / 0.72)')
  expect(light['--text']).toBe('#0f1222')
  expect(light['--text-dim']).toBe('#4c5468')
  expect(light['--accent']).toBe('#4f46e5')
  expect(light['--accent-2']).toBe('#7c3aed')
  expect(light['--up']).toBe('#047050') // #047857 from the brief, tuned a few percent darker to pass AA on its tint
  expect(light['--down']).toBe('#be123c')
  expect(light['--warn']).toBe('#a64a08') // #b45309 from the brief, tuned darker for the same reason
  expect(light['--info']).toBe('#0369a1')
  // not the warm peach, amber and coral of Wave 10
  for (const theme of [dark, light]) {
    for (const k of ['--accent', '--accent-1', '--accent-2']) expect(theme[k], k).not.toMatch(/^#(ffb066|ff6f8e|ffc58f|e07a1f|d6336c|9a3a0c)$/i)
  }
  // the categorical colourway starts with the accent, then violet
  expect(dark['--c1']).toBe(dark['--accent'])
  expect(dark['--c2']).toBe(dark['--accent-2'])
  expect(light['--c1']).toBe(light['--accent'])
  expect(light['--c2']).toBe(light['--accent-2'])
})

test('the glass is minimal: a 20 px blur, one specular top hairline, soft shadows, one radius family and a light label tab (no bevel, grain, chamfer or brushed metal)', () => {
  expect(css).toMatch(/--glass-edge-hi:/) // the specular hairline
  expect(css).toMatch(/\.glass::before\s*\{[\s\S]*?linear-gradient\(180deg, var\(--glass-edge-hi\), transparent 3px\)/)
  expect(css).toMatch(/--shadow-1:[^;]*,[^;]*;/) // a tight contact shadow plus a wide ambient one
  expect(css).toMatch(/\.glass\s*\{[\s\S]*?backdrop-filter: blur\(20px\)/)
  expect(css).toMatch(/\.glass\s*\{[\s\S]*?border-radius: 16px/)
  expect(css).toMatch(/\.plate-tab\s*\{/) // the label tab stays
  expect(css).toMatch(/\.plate-tab\s*\{[\s\S]*?border-radius: 999px/)
  expect(css).toMatch(/\.btn:active:not\(:disabled\)\s*\{[\s\S]*?translateY\(1px\)/) // tactile press
  expect(css).not.toMatch(/clip-path/) // no chamfered corners
  expect(css).not.toMatch(/conic-gradient/) // no brushed metal or conic coins
  expect(css).not.toMatch(/feTurbulence/) // no grain
  expect(css).not.toMatch(/--glass-edge-dark|omega-caustic|omega-ripple|skewX/) // no bevel, caustics, ripple or slanted tab
  expect(css).not.toMatch(/border-radius: \d+px \d+px \d+px \d+px/) // no asymmetric radii
  expect(css).toMatch(/--radius-panel: 16px/)
  expect(css).toMatch(/--radius-control: 12px/)
})

test('type: Inter for UI text, Space Grotesk only for the page title and big numbers', () => {
  expect(css).toMatch(/h1\s*\{\s*font-family: var\(--font-display\)/)
  expect(css).toMatch(/h2,\s*h3,\s*h4\s*\{\s*font-family: var\(--font-sans\)/)
  expect(css).toMatch(/\.num-lg\s*\{\s*font-family: var\(--font-display\)/)
  expect(css).toMatch(/tabular-nums/)
})

test('no CSS file carries an animation fill mode of both or forwards on a view or section wrapper', () => {
  // Exit animations of layers that are unmounted when they end (data-state="closing") and view transition pseudo elements
  // are exempt: they never stay on a finished view, so no transform is left behind.
  const exempt = /[^{}]*(data-state="closing"|::view-transition)[^{}]*\{[^}]*\}/g
  expect(css.replace(exempt, '')).not.toMatch(/animation:[^;]*\b(both|forwards)\b[^;]*;/)
})

test('legacy variable names that old views and the Plotly theme read still exist in both themes', () => {
  for (const k of ['--bg', '--panel', '--panel-border', '--text', '--text-dim', '--accent', '--c1', '--c2', '--c3', '--c4', '--c5', '--c6', '--c7', '--c8']) {
    expect(dark[k], `dark ${k}`).toBeTruthy()
    expect(light[k], `light ${k}`).toBeTruthy()
  }
})

test('reduced motion disables animation globally', () => {
  expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*animation: none !important/)
})

// ---- Glass over the calm backdrop ----

const GLASS_TEXT = ['--text', '--text-dim', '--accent'] as const
/**
 * Brightest (dark) / darkest (light) glow colour the backdrop can put behind a panel, and how much of it. Taken from the
 * engine itself, not guessed: the brightest (dark) / darkest (light) colour in GROUP_PALETTE at the strongest composite
 * the glow can reach. The glow is dim by design: strength 0.30 (dark) or 0.20 (light) x blob alpha 0.27 x draw alpha 0.9,
 * with up to 7 overlapping blobs per colour; additive in dark, source over in light. 0.5 and 0.35 are generous caps.
 */
const ALL_HUES = Object.values(GROUP_PALETTE).flat()
const lumOf = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
const BRIGHTEST = ALL_HUES.reduce((a, b) => (lumOf(b) > lumOf(a) ? b : a))
const DARKEST = ALL_HUES.reduce((a, b) => (lumOf(b) < lumOf(a) ? b : a))
const BACKDROP_WORST = {
  dark: { color: `rgb(${BRIGHTEST.join(',')})`, alpha: 0.5 },
  light: { color: `rgb(${DARKEST.join(',')})`, alpha: 0.35 },
} as const

for (const [name, theme] of [['dark', dark], ['light', light]] as const) {
  test(`${name} theme: text on glass stays AA over the worst case backdrop`, () => {
    const bg = solid('var(--bg)', theme, theme['--bg'])
    const worst = BACKDROP_WORST[name]
    const behind = lerpColor(bg, worst.color, worst.alpha)
    const g = parseColor(theme['--glass'])!
    const glass = lerpColor(behind, `rgb(${g[0]},${g[1]},${g[2]})`, g[3])
    const bad: string[] = []
    for (const fg of GLASS_TEXT) {
      const f = solid(`var(${fg})`, theme, glass)
      const r = contrastRatio(f, glass)
      if (r < 4.5) bad.push(`${fg} on glass: ${r.toFixed(2)}`)
    }
    expect(bad).toEqual([])
  })

  test(`${name} theme: header text stays AA on the strongest page header wash (group hue at 22% over the ground)`, () => {
    const bg = solid('var(--bg)', theme, theme['--bg'])
    const bad: string[] = []
    for (const hue of ALL_HUES) {
      const wash = lerpColor(bg, `rgb(${hue.join(',')})`, 0.22)
      const g = parseColor(theme['--glass'])!
      const pixel = lerpColor(wash, `rgb(${g[0]},${g[1]},${g[2]})`, g[3])
      for (const fg of GLASS_TEXT) {
        const r = contrastRatio(solid(`var(${fg})`, theme, pixel), pixel)
        if (r < 4.5) bad.push(`${fg} on wash ${hue.join(',')}: ${r.toFixed(2)}`)
      }
    }
    expect(bad).toEqual([])
  })

  test(`${name} theme: Home hero text (ink at 90%, dim text, accent) is AA on the glass plate over the brightest backdrop`, () => {
    const bg = solid('var(--bg)', theme, theme['--bg'])
    const worst = BACKDROP_WORST[name]
    const behind = lerpColor(bg, worst.color, worst.alpha)
    const g = parseColor(theme['--glass'])!
    const glass = lerpColor(behind, `rgb(${g[0]},${g[1]},${g[2]})`, g[3])
    const ink = lerpColor(glass, solid('var(--text)', theme, glass), 0.9)
    expect(contrastRatio(ink, glass)).toBeGreaterThanOrEqual(4.5)
    for (const fg of ['--accent', '--text-dim']) expect(contrastRatio(solid(`var(${fg})`, theme, glass), glass), fg).toBeGreaterThanOrEqual(4.5)
  })
}

test('the pointer sheen reads the shared --mx/--my, only on interactive cards (.lift), and smooth scroll is on', () => {
  expect(css).toMatch(/var\(--mx/)
  expect(css).toMatch(/var\(--my/)
  expect(css).toMatch(/\.glass\.lift::after/)
  expect(css).not.toMatch(/\.glass::after/)
  expect(css).toMatch(/scroll-behavior:\s*smooth/)
})
