import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, test } from 'vitest'

/** Source-wide guards of the Observatory design system (docs/design-system.md): they fail when old habits creep back. */
const SRC = join(__dirname, '..', '..', 'src')

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(ts|tsx|css)$/.test(name) && !name.endsWith('.d.ts')) out.push(p)
  }
  return out
}

interface SrcFile {
  rel: string
  /** The source with comments removed (rules apply to code, not to prose about what is banned). */
  code: string
}

function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\w])\/\/.*$/gm, '$1')
}

const FILES: SrcFile[] = walk(SRC).map((p) => ({ rel: relative(SRC, p).split(sep).join('/'), code: stripComments(readFileSync(p, 'utf8')) }))
const TS_FILES = FILES.filter((f) => !f.rel.endsWith('.css'))

/** Every file with a match of `re`, as "file: match" strings (empty when clean). */
function hits(files: SrcFile[], re: RegExp): string[] {
  const out: string[] = []
  for (const f of files) for (const m of f.code.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`))) out.push(`${f.rel}: ${m[0]}`)
  return out
}

/** theme.css without its token blocks (the two base blocks), and plotTheme.ts without its FALLBACK object. */
function outsideTokenBlocks(f: SrcFile): string {
  if (f.rel === 'theme.css') {
    return f.code
      .replace(/:root,\s*:root\[data-theme="dark"\]\s*\{[\s\S]*?\n\}/, '')
      .replace(/:root\[data-theme="light"\]\s*\{[\s\S]*?\n\}/, '')
      .replace(/:root\[data-palette="[a-z]+"\][^{]*\{[\s\S]*?\n\}/g, '')
  }
  if (f.rel === 'charts/plotTheme.ts') return f.code.replace(/const FALLBACK[\s\S]*?\n\}/, '')
  return f.code
}

describe('source guards', () => {
  test('no data-palette remains in src (one palette only)', () => {
    expect(hits(FILES, /data-palette/)).toEqual([])
  })

  test('the scan finds the source tree', () => {
    expect(FILES.length).toBeGreaterThan(100)
    expect(FILES.some((f) => f.rel === 'theme.css')).toBe(true)
    expect(FILES.some((f) => f.rel === 'charts/plotTheme.ts')).toBe(true)
  })

  test('no hex, rgb or hsl colour literal outside the theme.css token blocks and the plotTheme FALLBACK', () => {
    const found: string[] = []
    for (const f of FILES) {
      const text = outsideTokenBlocks(f).replace(/'rgba\(0,0,0,0\)'/g, "''") // the fully transparent constant is not a colour choice
      for (const m of text.matchAll(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(\s*[\d.]/g)) found.push(`${f.rel}: ${m[0]}`)
    }
    expect(found).toEqual([])
  })

  test('the theme.css token blocks and the plotTheme FALLBACK are the only places with colour literals (sanity)', () => {
    const css = FILES.find((f) => f.rel === 'theme.css')!
    expect(css.code).toMatch(/--accent:\s*#[0-9a-f]{6}/)
    const plot = FILES.find((f) => f.rel === 'charts/plotTheme.ts')!
    expect(plot.code).toMatch(/const FALLBACK[\s\S]*#[0-9a-f]{6}/)
    expect(outsideTokenBlocks(plot)).not.toMatch(/#[0-9a-fA-F]{6}/)
  })

  test('no gradient anywhere except the --spark-fill token in the theme.css token blocks', () => {
    const found: string[] = []
    for (const f of FILES) for (const m of outsideTokenBlocks(f).matchAll(/(?:linear|radial|conic)-gradient|(?<![A-Za-z])gradient\(/gi)) found.push(`${f.rel}: ${m[0]}`)
    expect(found).toEqual([])
  })

  test('fillgradient (Plotly band fills) appears only in charts/sim/fanFigure.ts and its helper charts/plotTheme.ts', () => {
    const files = FILES.filter((f) => /fillgradient/.test(f.code)).map((f) => f.rel)
    for (const rel of files) expect(['charts/sim/fanFigure.ts', 'charts/plotTheme.ts'], rel).toContain(rel)
    expect(files).toContain('charts/plotTheme.ts') // bandFill() builds it
    expect(files.some((r) => r.endsWith('.css'))).toBe(false)
  })

  test('the page texture (an SVG noise data URI) lives in the theme.css token blocks only', () => {
    expect(FILES.filter((f) => /feTurbulence/.test(f.code)).map((f) => f.rel)).toEqual(['theme.css'])
    expect(outsideTokenBlocks(FILES.find((f) => f.rel === 'theme.css')!)).not.toMatch(/feTurbulence/)
  })

  test('no purple, violet, indigo or cyan in code, class names or tokens', () => {
    expect(hits(FILES, /\b(?:purple|violet|indigo|cyan)\b/i)).toEqual([])
  })

  test('type: no arbitrary text size, nothing above text-2xl, no font-display', () => {
    expect(hits(TS_FILES, /\btext-\[/)).toEqual([])
    expect(hits(TS_FILES, /\btext-(?:[3-9]xl)\b/)).toEqual([])
    expect(hits(FILES, /font-display/)).toEqual([])
  })

  test('numbers are formatted in lib/format.ts only: no toFixed, toLocaleString or Intl.NumberFormat elsewhere', () => {
    const others = TS_FILES.filter((f) => f.rel !== 'lib/format.ts')
    expect(hits(others, /\.toFixed\(|\.toLocaleString\(|Intl\.NumberFormat/)).toEqual([])
  })

  test('no 3D trace types or imports: scatter3d, surface, mesh3d (and the other gl3d traces)', () => {
    expect(hits(TS_FILES, /\b(?:scatter3d|mesh3d|isosurface|streamtube)\b/)).toEqual([])
    expect(hits(TS_FILES, /type:\s*['"](?:surface|volume|cone)['"]/)).toEqual([])
    expect(hits(TS_FILES, /\bscene\d*:\s*\{|\bzaxis\b|\bgl3d\b/)).toEqual([])
  })

  test('the deleted legacy tokens and Tailwind names are not used', () => {
    expect(hits(FILES, /var\(--(?:text-dim|up|down|warn|info|elevated|hover|accent-[123]|panel|panel-border|glass|grad)\)/)).toEqual([])
    expect(hits(TS_FILES, /\b(?:bg|text|border|ring|fill|stroke)-(?:up|down|warn|info|hover|elevated|accent-[12]|panel)\b/)).toEqual([])
  })
})
