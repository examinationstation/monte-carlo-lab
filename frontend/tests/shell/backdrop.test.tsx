import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Backdrop, BackdropEngine, GROUP_PALETTE, HeroArt, MAX_DPR, MAX_FPS, heroArtSpec, lerpPalette, paletteForGroup } from '../../src/components/backdrop'
import { PageHeader } from '../../src/components'
import { VIEWS, VIEW_GROUPS } from '../../src/views/meta'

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
  // warm hue families: Overview sunrise amber, Simulate amber to rose, Strategy teal then amber, Predict violet-magenta, Workspace dusk blue
  const [r, g, b] = GROUP_PALETTE.Overview[0]
  expect(r).toBeGreaterThan(b) // amber leads
  expect(r).toBeGreaterThan(g)
  expect(GROUP_PALETTE.Simulate[0][0]).toBeGreaterThan(200)
  expect(GROUP_PALETTE.Strategy[0][1]).toBeGreaterThan(GROUP_PALETTE.Strategy[0][0]) // teal
  expect(GROUP_PALETTE.Strategy[2][0]).toBeGreaterThan(200) // amber has a strong red channel
  expect(GROUP_PALETTE.Workspace[1][2]).toBeGreaterThan(GROUP_PALETTE.Workspace[1][0]) // dusk blue
  expect(GROUP_PALETTE.Predict[1][0]).toBeGreaterThan(200) // magenta
  expect(GROUP_PALETTE.Predict[1][2]).toBeGreaterThan(200)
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

test('hero art is deterministic per view id, decorative, and different between views', () => {
  expect(heroArtSpec('simulate')).toEqual(heroArtSpec('simulate'))
  expect(heroArtSpec('simulate').ridges[0].d).not.toBe(heroArtSpec('forecast').ridges[0].d)
  const a = render(<HeroArt seed="regime" />)
  const first = a.container.innerHTML
  a.unmount()
  const b = render(<HeroArt seed="regime" />)
  expect(b.container.innerHTML).toBe(first)
  const art = screen.getByTestId('hero-art')
  expect(art).toHaveAttribute('aria-hidden', 'true')
  expect(art.textContent).toBe('') // no labels, no numbers
})

test('PageHeader sits on its group art scene with a scrim, an eyebrow, and keeps its title, question and advice chip', () => {
  render(<PageHeader view="simulate" />)
  const header = screen.getByTestId('page-header')
  const art = header.querySelector('[data-testid="group-art"]')
  expect(art).not.toBeNull()
  expect(art).toHaveAttribute('data-group', 'Simulate')
  expect(art).toHaveAttribute('aria-hidden', 'true')
  expect(art!.textContent).toBe('') // decorative: no labels, no numbers
  expect(header).toHaveTextContent('Simulate')
  expect(header.querySelector('[data-testid="hero-scrim"]')).not.toBeNull()
  expect(screen.getByRole('heading', { level: 1, name: 'Path Fan' })).toBeInTheDocument()
  expect(screen.getByText('Research only · not investment advice')).toBeInTheDocument()
})

test('every view question is one short line (at most 60 characters)', () => {
  for (const v of VIEWS) {
    expect(v.question.length, v.id).toBeLessThanOrEqual(60)
    expect(v.question, v.id).not.toMatch(/\n/)
  }
})

test('hero art has a base layer and a boosted right-hand layer (glow plus bright contours), both decorative', () => {
  render(<HeroArt seed="backtest" />)
  const art = screen.getByTestId('hero-art')
  const boost = screen.getByTestId('hero-boost')
  expect(art.contains(boost)).toBe(true)
  expect(boost.querySelectorAll('svg').length).toBeGreaterThanOrEqual(2)
  expect(boost.querySelectorAll('path').length).toBeGreaterThan(art.querySelectorAll('svg')[0].querySelectorAll('path').length)
  expect(art.textContent).toBe('')
})
