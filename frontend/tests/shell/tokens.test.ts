/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'
import { contrastRatio, lerpColor, parseColor } from '../../src/charts/plotTheme'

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
  expect(dark['--text-dim']).toBe('#8b95a9')
  expect(dark['--accent-1']).toBe('#22d3ee')
  expect(dark['--accent-2']).toBe('#8b5cf6')
  expect(light['--bg']).toBe('#f5f7fb')
  expect(light['--text']).toBe('#0f172a')
  expect(light['--text-dim']).toBe('#5b6577')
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
