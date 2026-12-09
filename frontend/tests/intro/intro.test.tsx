import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fanColors, readThemeTokens } from '../../src/charts/plotTheme'
import { bandOf, chanceOfGain, gbmPaths, mulberry32, shocks, theoreticalMedian } from '../../src/views/intro/fan'
import IntroView from '../../src/views/intro'
import { driftText } from '../../src/views/intro/FanIllustration'

beforeEach(() => localStorage.clear())
afterEach(cleanup)

describe('intro view', () => {
  it('renders headings and calls to action', () => {
    render(<IntroView />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/what might happen/)
    for (const t of ['What you can do', 'How to read a fan', 'Built to stay honest']) expect(screen.getByText(t)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Enter the lab' })).toHaveAttribute('href', '#/home')
    expect(screen.getByRole('link', { name: 'Run a first simulation' })).toHaveAttribute('href', '#/simulate?run=1')
    expect(screen.getByRole('button', { name: 'New paths' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Path Fan' })).toHaveAttribute('href', '#/simulate')
  })

  it('sets the seen flag', () => {
    render(<IntroView />)
    expect(localStorage.getItem('omega-intro-seen')).toBe('1')
  })

  it('says the fan is an illustration and states the trust line', () => {
    render(<IntroView />)
    expect(screen.getByTestId('intro-illustration-note')).toHaveTextContent('Illustration, not market data')
    expect(screen.getByTestId('intro-trust').textContent).toMatch(/not investment advice/i)
  })

  it('has no underscores, hyphens or dashes in visible text, and stays under 220 words', () => {
    const { container } = render(<IntroView />)
    const text = container.textContent ?? ''
    expect(text).not.toMatch(/[_\-–—]/)
    const words = (container.innerText ?? text).trim().split(/\s+/).length
    const spaced = text.replace(/([a-z.%])([A-Z])/g, '$1 $2').trim().split(/\s+/).length
    expect(Math.max(words, spaced)).toBeLessThan(220)
  })
})

describe('seeded fan generator', () => {
  it('is deterministic for a seed and differs across seeds', () => {
    const a = mulberry32(5)
    const b = mulberry32(5)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
    expect(Array.from(shocks(3, 10, 1)[0])).toEqual(Array.from(shocks(3, 10, 1)[0]))
    expect(Array.from(shocks(3, 10, 1)[0])).not.toEqual(Array.from(shocks(3, 10, 2)[0]))
    const p1 = gbmPaths(shocks(4, 20, 9), 100, 0.08, 0.2)
    const p2 = gbmPaths(shocks(4, 20, 9), 100, 0.08, 0.2)
    expect(p1.map((p) => Array.from(p))).toEqual(p2.map((p) => Array.from(p)))
    expect(p1[0][0]).toBe(100)
    expect(p1[0].length).toBe(21)
  })

  it('has the GBM median drift (known answer) and an ordered band', () => {
    const steps = 126
    const [mu, sigma] = [0.1, 0.3]
    const paths = gbmPaths(shocks(6000, steps, 42), 100, mu, sigma)
    const band = bandOf(paths)
    const want = theoreticalMedian(100, mu, sigma, steps)
    expect(Math.abs(band.p50[steps] / want - 1)).toBeLessThan(0.02)
    for (let t = 0; t <= steps; t++) {
      expect(band.p05[t]).toBeLessThanOrEqual(band.p50[t])
      expect(band.p50[t]).toBeLessThanOrEqual(band.p95[t])
    }
    // chance of a gain: P(S_T > S0) = Phi(d), d = (mu - sigma^2/2) sqrt(T) / sigma
    const T = steps / 252
    const d = ((mu - 0.5 * sigma * sigma) * Math.sqrt(T)) / sigma
    const phi = 0.5 * (1 + erf(d / Math.SQRT2))
    expect(Math.abs(chanceOfGain(paths) - phi)).toBeLessThan(0.02)
  })

  it('zero volatility is a straight exponential at the drift', () => {
    const p = gbmPaths(shocks(2, 252, 3), 100, 0.05, 0)
    expect(p[0][252]).toBeCloseTo(100 * Math.exp(0.05), 3)
  })
})

function erf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x))
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x)
  return x >= 0 ? y : -y
}

describe('drift text', () => {
  it('uses the word minus, never a dash or the minus sign', () => {
    expect(driftText(-0.05)).toBe('minus 5%')
    expect(driftText(0.1)).toBe('10%')
    expect(driftText(-0.001)).toBe('0%')
    for (const v of [-0.2, -0.05, 0, 0.4]) expect(driftText(v)).not.toMatch(/[-−–—]/)
  })
})

describe('hero', () => {
  it('has one primary call to action to a pre filled run, and Enter the lab as a plain link', () => {
    render(<IntroView />)
    const cta = screen.getByTestId('hero-cta')
    expect(cta).toHaveAttribute('href', '#/simulate?run=1')
    expect(cta).toHaveTextContent('Run a first simulation')
    expect(screen.getAllByRole('link', { name: /first simulation/ })).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'Enter the lab' })).not.toHaveAttribute('data-testid')
  })

  it('shows the illustration 5th, median and 95th values on pointer hover and hides them on leave', () => {
    render(<IntroView />)
    const stage = screen.getByTestId('intro-fan-stage')
    stage.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1016, bottom: 360, width: 1016, height: 360, x: 0, y: 0, toJSON: () => ({}) })
    expect(screen.queryByTestId('intro-readout')).toBeNull()
    fireEvent.pointerMove(stage, { clientX: 508, clientY: 100 })
    const r = screen.getByTestId('intro-readout')
    expect(r).toHaveTextContent('Illustration, day 63 of 126')
    expect(r).toHaveTextContent(/95th percentile \d/)
    expect(r).toHaveTextContent(/Median \d/)
    expect(r).toHaveTextContent(/5th percentile \d/)
    expect(r).toHaveAttribute('aria-live', 'off')
    expect(screen.getByTestId('intro-crosshair')).toBeInTheDocument()
    fireEvent.pointerLeave(stage)
    expect(screen.queryByTestId('intro-readout')).toBeNull()
  })

  it('has the same readout from the keyboard, announced politely, and Escape clears it', () => {
    render(<IntroView />)
    const stage = screen.getByTestId('intro-fan-stage')
    expect(stage).toHaveAttribute('tabindex', '0')
    fireEvent.keyDown(stage, { key: 'ArrowRight' })
    const r = screen.getByTestId('intro-readout')
    expect(r).toHaveTextContent('day 64 of 126')
    expect(r).toHaveAttribute('aria-live', 'polite')
    fireEvent.keyDown(stage, { key: 'End' })
    expect(screen.getByTestId('intro-readout')).toHaveTextContent('day 126 of 126')
    fireEvent.keyDown(stage, { key: 'Home' })
    expect(screen.getByTestId('intro-readout')).toHaveTextContent('day 0 of 126')
    fireEvent.keyDown(stage, { key: 'Escape' })
    expect(screen.queryByTestId('intro-readout')).toBeNull()
  })

  it('shows its final state at once under reduced motion (no reveal classes, final slider values)', () => {
    const { container } = render(<IntroView />)
    expect(container.querySelector('.reveal-item')).toBeNull()
    expect(screen.getByTestId('intro-gain').textContent).toMatch(/Chance of a gain \d+%/)
  })

  it('keeps the illustration label next to the fan', () => {
    render(<IntroView />)
    expect(screen.getByTestId('intro-illustration-note')).toHaveTextContent('Illustration, not market data')
  })
})

describe('flat welcome page', () => {
  it('has a display headline, a 1100 px hero, and no gradient text, tilt or magnetic wrappers', () => {
    const { container } = render(<IntroView />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveClass('type-display')
    expect(screen.getByTestId('intro-view').className).toMatch(/max-w-\[1100px\]/)
    expect(container.querySelector('.grad-text')).toBeNull()
    expect(container.querySelector('[data-tilt],[data-magnetic]')).toBeNull()
    expect(container.innerHTML).not.toMatch(/gradient/)
  })

  it('draws the canvas fan only with token colours (accent bands at the band alphas, accent median)', () => {
    const used: { fill: string[]; stroke: string[] } = { fill: [], stroke: [] }
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k) => (k in t ? t[k as string] : () => undefined),
      set: (t, k, v) => {
        t[k as string] = v
        if (k === 'fillStyle') used.fill.push(String(v))
        if (k === 'strokeStyle') used.stroke.push(String(v))
        return true
      },
    })
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never)
    render(<IntroView />)
    spy.mockRestore()
    const colors = fanColors(readThemeTokens())
    expect(used.fill).toContain(colors.outer)
    expect(used.stroke).toContain(colors.median)
    expect(used.stroke).toContain(colors.inner)
    for (const c of [...used.fill, ...used.stroke]) expect(c).toMatch(/^rgba\(/)
  })
})
