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

test('brief palette values are used as specified', () => {
  expect(dark['--bg']).toBe('#070b14')
  expect(dark['--surface']).toBe('#0d1322')
  expect(dark['--elevated']).toBe('#131b2f')
  expect(dark['--text']).toBe('#e6eaf2')
  expect(dark['--text-dim']).toBe('#a9b3c6') // raised from #8b95a9 in Wave 9 (real-pixel contrast on glass)
  expect(dark['--accent-1']).toBe('#22d3ee')
  expect(dark['--accent-2']).toBe('#8b5cf6')
  expect(light['--bg']).toBe('#f5f7fb')
  expect(light['--text']).toBe('#0f172a')
  expect(light['--text-dim']).toBe('#4b5567') // darkened from #5b6577 in Wave 9
  expect(light['--accent-1']).toBe('#0891b2')
  expect(light['--accent-2']).toBe('#7c3aed')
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

// ---- Wave 9: glass over the animated backdrop, and the hero artwork scrim ----

const GLASS_TEXT = ['--text', '--text-dim', '--accent'] as const
/** Brightest (dark) / darkest (light) aurora colour the backdrop can put behind a panel, and how much of it. */
// Taken from the engine itself, not guessed: the brightest (dark) / darkest (light) ribbon colour in GROUP_PALETTE, at the
// strongest composite the aurora can reach. Dark is additive ('lighter'), so overlapping blobs can add up to ~full colour
// (strength cap 0.78 x 0.95 draw alpha x up to 4 overlapping blobs); light is source-over at 0.45 x up to 4 blobs.
const ALL_RIBBONS = Object.values(GROUP_PALETTE).flat()
const lumOf = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
const BRIGHTEST = ALL_RIBBONS.reduce((a, b) => (lumOf(b) > lumOf(a) ? b : a))
const DARKEST = ALL_RIBBONS.reduce((a, b) => (lumOf(b) < lumOf(a) ? b : a))
const BACKDROP_WORST = {
  dark: { color: `rgb(${BRIGHTEST.join(',')})`, alpha: 0.85 },
  light: { color: `rgb(${DARKEST.join(',')})`, alpha: 0.6 },
} as const

for (const [name, theme] of [['dark', dark], ['light', light]] as const) {
  test(`${name} theme: text on glass stays AA over the worst-case backdrop`, () => {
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

  test(`${name} theme: header text stays AA on the strongest hero artwork pixel behind the scrim`, () => {
    const bg = solid('var(--bg)', theme, theme['--bg'])
    const artMax = Number(theme['--art-max'] ?? dark['--art-max'])
    const scrimMin = Number(theme['--scrim-min'] ?? dark['--scrim-min'])
    expect(artMax).toBeGreaterThan(0)
    expect(scrimMin).toBeGreaterThan(0.5)
    const bad: string[] = []
    for (const art of ['--accent-1', '--accent-2']) {
      // the artwork stroke at its strongest, then the scrim (page background at its weakest alpha) on top
      const stroke = lerpColor(bg, solid(`var(${art})`, theme, bg), artMax)
      const pixel = lerpColor(stroke, bg, scrimMin)
      for (const fg of GLASS_TEXT) {
        const r = contrastRatio(solid(`var(${fg})`, theme, pixel), pixel)
        if (r < 4.5) bad.push(`${fg} on ${art} art: ${r.toFixed(2)}`)
      }
    }
    expect(bad).toEqual([])
  })
}

test('glass grain is faint (inline SVG feTurbulence, opacity at most 0.05) and the sheen reads the shared --mx/--my', () => {
  expect(css).toMatch(/feTurbulence/)
  const grain = css.match(/<\/filter>|%3C\/filter%3E[^"]*opacity='([\d.]+)'/)
  expect(grain && grain[1] ? Number(grain[1]) : 0.05).toBeLessThanOrEqual(0.05)
  expect(css).toMatch(/var\(--mx/)
  expect(css).toMatch(/var\(--my/)
  expect(css).toMatch(/scroll-behavior:\s*smooth/)
})

// ---- Wave 9 fix round: Home hero plate and the boosted hero artwork ----

for (const [name, theme] of [['dark', dark], ['light', light]] as const) {
  test(`${name} theme: Home hero text (ink at 90%, chips, dim text) is AA on the glass plate over the brightest backdrop`, () => {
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

test('the boosted hero artwork only shows beyond the scrim text zone (same 42rem stop), and glass has a strong specular edge', () => {
  const scrim = css.match(/\.hero-scrim\s*\{[\s\S]*?\}/)![0]
  const boost = css.match(/\.hero-boost\s*\{[\s\S]*?\}/)![0]
  const stop = (t: string) => Number(/var\(--scrim-min\) \* 100%\), transparent\) (\d+)rem|transparent (\d+)rem/.exec(t)?.slice(1).find(Boolean))
  expect(stop(scrim)).toBeGreaterThanOrEqual(42) // icon + max-w-xl question + padding
  expect(stop(boost)).toBeGreaterThanOrEqual(stop(scrim))
  expect(Number(/--glass-edge-hi:\s*rgb\(255 255 255 \/ ([\d.]+)\)/.exec(css)![1])).toBeGreaterThanOrEqual(0.8)
})
