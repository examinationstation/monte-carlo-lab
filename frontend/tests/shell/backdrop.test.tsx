import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Backdrop, BackdropEngine, GROUP_PALETTE, HeroArt, MAX_DPR, MAX_FPS, heroArtSpec, lerpPalette, paletteForGroup } from '../../src/components/backdrop'
import { PageHeader } from '../../src/components'
import { GROUP_INFO, VIEWS, VIEW_GROUPS } from '../../src/views/meta'

/** A 2D context stub: every method is a no-op, gradients take colour stops. Counts clearRect calls (one per frame). */
function fakeCtx() {
  const calls = { clear: 0 }  // `clear` counts frames drawn to the main canvas (drawImage of the aurora happens once per frame)
  const target: Record<string, unknown> = {
    drawImage: () => {
      calls.clear++
    },
    createRadialGradient: () => ({ addColorStop: () => undefined }),
  }
  const ctx = new Proxy(target, {
    get: (t, k: string) => (k in t ? t[k] : () => undefined),
    set: () => true,
  }) as unknown as CanvasRenderingContext2D
  return { ctx, calls }
}

function media(reduced: boolean) {
  vi.stubGlobal('matchMedia', vi.fn((q: string) => ({ matches: reduced && q.includes('reduced'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined })))
}

let raf: ReturnType<typeof vi.fn>
beforeEach(() => {
  raf = vi.fn(() => 1)
  vi.stubGlobal('requestAnimationFrame', raf)
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('no 2D context (jsdom): renders the canvas and does not throw', () => {
  expect(() => render(<Backdrop group="Simulate" />)).not.toThrow()
  const c = screen.getByTestId('backdrop') as HTMLCanvasElement
  expect(c.tagName).toBe('CANVAS')
  expect(c).toHaveAttribute('aria-hidden', 'true')
  expect(raf).not.toHaveBeenCalled() // nothing to animate
})

test('a context that throws is survived too', () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
    throw new Error('no canvas')
  })
  expect(() => render(<Backdrop group="Overview" />)).not.toThrow()
})

test('animated: schedules frames; paused while the tab is hidden', () => {
  media(false)
  const { ctx } = fakeCtx()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never)
  render(<Backdrop group="Predict" />)
  expect(screen.getByTestId('backdrop')).toHaveAttribute('data-motion', 'animated')
  expect(raf).toHaveBeenCalledTimes(1)
  cleanup()
  raf.mockClear()
  Object.defineProperty(document, 'hidden', { value: true, configurable: true })
  try {
    render(<Backdrop group="Predict" />)
    expect(raf).not.toHaveBeenCalled()
  } finally {
    Object.defineProperty(document, 'hidden', { value: false, configurable: true })
  }
})

test('reduced motion draws ONE static frame and never starts the animation loop', () => {
  media(true)
  const { ctx, calls } = fakeCtx()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never)
  const { rerender } = render(<Backdrop group="Strategy" />)
  expect(screen.getByTestId('backdrop')).toHaveAttribute('data-motion', 'static')
  expect(raf).not.toHaveBeenCalled()
  expect(calls.clear).toBe(1)
  // a group change redraws the one static frame, still without a loop
  rerender(<Backdrop group="Workspace" />)
  expect(raf).not.toHaveBeenCalled()
  expect(calls.clear).toBe(2)
})

test('every nav group has its own palette, and the group of every view resolves', () => {
  const key = (g: (typeof VIEW_GROUPS)[number]) => JSON.stringify(GROUP_PALETTE[g])
  expect(new Set(VIEW_GROUPS.map(key)).size).toBe(VIEW_GROUPS.length)
  for (const v of VIEWS) expect(paletteForGroup(v.group)).toBe(GROUP_PALETTE[v.group])
  // Midnight Indigo: every hue is a variation of indigo, violet or blue (blue is always the strongest channel, red never leads)
  for (const g of VIEW_GROUPS) {
    for (const [r, gr, b] of GROUP_PALETTE[g]) {
      expect(b, `${g} blue channel leads`).toBeGreaterThan(r)
      expect(b, `${g} blue channel leads green`).toBeGreaterThan(gr)
      expect(b).toBeGreaterThanOrEqual(180)
    }
  }
})

test('lerpPalette blends smoothly between two groups', () => {
  const a = GROUP_PALETTE.Overview
  const b = GROUP_PALETTE.Strategy
  expect(lerpPalette(a, b, 0)).toEqual(a)
  expect(lerpPalette(a, b, 1)).toEqual(b)
  const mid = lerpPalette(a, b, 0.5)
  expect(mid[0][0]).toBeCloseTo((a[0][0] + b[0][0]) / 2)
})

test('engine eases toward the new group hue and caps the device pixel ratio and frame rate', () => {
  const { ctx } = fakeCtx()
  const canvas = document.createElement('canvas')
  const eng = new BackdropEngine(canvas, ctx)
  eng.setTarget(GROUP_PALETTE.Overview, false, true)
  eng.resize(1440, 900, 3)
  expect(canvas.width).toBe(Math.floor(1440 * MAX_DPR)) // 3x displays are drawn at 1.5x
  expect(MAX_DPR).toBe(1.5)
  expect(MAX_FPS).toBeLessThanOrEqual(30)
  eng.setTarget(GROUP_PALETTE.Predict, false)
  const before = eng.palette[0][0]
  eng.frame(1, 0.033, { scrollY: 0, px: 0.5, py: 0.5 })
  const after = eng.palette[0][0]
  expect(after).not.toBe(before) // moved toward Predict
  for (let i = 0; i < 400; i++) eng.frame(i, 0.033, { scrollY: 300, px: 0.2, py: 0.8 })
  expect(eng.converged).toBe(true)
  expect(eng.frames).toBe(401)
})

test('the hero wash is deterministic per view id, decorative, and different between views', () => {
  expect(heroArtSpec('simulate')).toEqual(heroArtSpec('simulate'))
  expect(heroArtSpec('simulate')).not.toEqual(heroArtSpec('forecast'))
  const a = render(<HeroArt seed="regime" />)
  const first = a.container.innerHTML
  a.unmount()
  const b = render(<HeroArt seed="regime" />)
  expect(b.container.innerHTML).toBe(first)
  const art = screen.getByTestId('hero-art')
  expect(art).toHaveAttribute('aria-hidden', 'true')
  expect(art.textContent).toBe('') // no labels, no numbers
})

test('PageHeader sits on a soft wash in its group hue (no art band), with an eyebrow, and keeps its title, question and advice chip', () => {
  render(<PageHeader view="simulate" />)
  const header = screen.getByTestId('page-header')
  const wash = header.querySelector('[data-testid="header-wash"]')
  expect(wash).not.toBeNull()
  expect(wash).toHaveAttribute('data-group', 'Simulate')
  expect(wash).toHaveAttribute('aria-hidden', 'true')
  expect(wash!.textContent).toBe('') // decorative: no labels, no numbers
  expect(wash!.querySelector('svg')).toBeNull() // a wash, not a scene
  expect(header).toHaveTextContent('Simulate')
  expect(header.querySelector('[data-testid="hero-scrim"]')).toBeNull()
  expect(header.querySelector('[data-testid="hero-art"]')).toBeNull()
  expect(screen.getByRole('heading', { level: 1, name: 'Path Fan' })).toBeInTheDocument()
  expect(screen.getByText('Research only')).toBeInTheDocument()
})

test('every view question is at most 7 words, every blurb and group blurb at most 6 (Wave 11)', () => {
  const words = (t: string) => t.trim().split(/\s+/).length
  for (const v of VIEWS) {
    expect(words(v.question), `${v.id}: ${v.question}`).toBeLessThanOrEqual(7)
    expect(words(v.blurb), `${v.id}: ${v.blurb}`).toBeLessThanOrEqual(6)
    expect(v.question, v.id).not.toMatch(/\n/)
  }
  for (const g of VIEW_GROUPS) expect(words(GROUP_INFO[g].blurb), g).toBeLessThanOrEqual(6)
})

test('the one backdrop draws no isolines and no aurora ribbons: a glow and at most a few dozen stars, none on the light theme', () => {
  const calls = { arc: 0, rect: 0, stroke: 0 }
  const target: Record<string, unknown> = {
    drawImage: () => undefined,
    createRadialGradient: () => ({ addColorStop: () => undefined }),
    fillRect: () => { calls.rect++ },
    stroke: () => { calls.stroke++ },
  }
  const ctx = new Proxy(target, { get: (t, k: string) => (k in t ? t[k] : () => undefined), set: () => true }) as unknown as CanvasRenderingContext2D
  const eng = new BackdropEngine(document.createElement('canvas'), ctx)
  eng.resize(1440, 900, 1)
  eng.setTarget(GROUP_PALETTE.Overview, false, true)
  eng.frame(1, 0.03, { scrollY: 0, px: 0.5, py: 0.5 })
  expect(calls.stroke).toBe(0) // no contour lines
  expect(calls.rect).toBeLessThanOrEqual(36 + 7 * 3) // stars plus the glow blobs
  const dark = calls.rect
  calls.rect = 0
  eng.setTarget(GROUP_PALETTE.Overview, true, true)
  eng.frame(1, 0.03, { scrollY: 0, px: 0.5, py: 0.5 })
  expect(calls.rect).toBeLessThan(dark) // the stars are dark theme only
})
