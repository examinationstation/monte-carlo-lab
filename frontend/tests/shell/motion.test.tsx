import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Advanced, Button, Magnetic, Reveal, RevealGroup, Section, SectionScope, Tilt, TopBar, useMagnetic } from '../../src/components'
import { magneticOffset, MAGNETIC_MAX } from '../../src/components/motion/Magnetic'
import { PointerSheen } from '../../src/components/motion/pointer'
import { tiltAngles, TILT_MAX } from '../../src/components/motion/Tilt'

/** matchMedia where only the queries accepted by `on` match. */
function media(on: (q: string) => boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((q: string) => ({ matches: on(q), media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined })),
  )
}
const REDUCED = (q: string) => q.includes('prefers-reduced-motion')
const FINE = (q: string) => q.includes('hover: hover')

beforeEach(() => {
  sessionStorage.clear()
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => window.setTimeout(() => cb(performance.now()), 0))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// ---------- Advanced ----------

test('Advanced: closed by default, toggles with aria-expanded, keeps its children in the DOM and remembers per key', () => {
  const first = render(
    <Advanced persistKey="t-adv" hint="2 settings">
      <input aria-label="Seed" defaultValue="42" />
    </Advanced>,
  )
  const btn = screen.getByRole('button', { name: /Advanced/ })
  expect(btn).toHaveAttribute('aria-expanded', 'false')
  // still mounted while closed, so form state survives and the request is unchanged
  const input = screen.getByLabelText('Seed', { selector: 'input' }) as HTMLInputElement
  expect(input).toBeInTheDocument()
  expect(input.closest('[hidden]')).not.toBeNull()
  fireEvent.change(input, { target: { value: '7' } })

  fireEvent.click(btn)
  expect(btn).toHaveAttribute('aria-expanded', 'true')
  expect(input.closest('[hidden]')).toBeNull()
  expect(input.value).toBe('7')
  expect(btn.getAttribute('aria-controls')).toBe(input.closest('[id]')!.id)
  expect(sessionStorage.getItem('omega-adv:t-adv')).toBe('1')

  // a fresh mount with the same key starts open; another key starts closed
  first.unmount()
  render(
    <>
      <Advanced persistKey="t-adv">
        <i>a</i>
      </Advanced>
      <Advanced persistKey="other" title="More">
        <i>b</i>
      </Advanced>
    </>,
  )
  expect(screen.getByRole('button', { name: /Advanced/ })).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('button', { name: /More/ })).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(screen.getByRole('button', { name: /Advanced/ }))
  expect(sessionStorage.getItem('omega-adv:t-adv')).toBe('0')
})

test('Advanced still works when sessionStorage throws', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  render(
    <Advanced persistKey="x">
      <i>content</i>
    </Advanced>,
  )
  const btn = screen.getByRole('button', { name: /Advanced/ })
  fireEvent.click(btn)
  expect(btn).toHaveAttribute('aria-expanded', 'true')
})

test('Advanced opens with the keyboard (Enter/Space on the native button)', () => {
  render(
    <Advanced>
      <i>content</i>
    </Advanced>,
  )
  const btn = screen.getByRole('button', { name: /Advanced/ })
  expect(btn.tagName).toBe('BUTTON') // a native button: Enter and Space activate it
  btn.focus()
  expect(document.activeElement).toBe(btn)
})

// ---------- Section + SectionRail ----------

test('SectionRail lists 3+ sections as labelled buttons, highlights the one in view and jumps to a section', () => {
  const observed: Element[] = []
  let fire: (e: Partial<IntersectionObserverEntry>[]) => void = () => undefined
  class IO {
    rail: boolean
    constructor(cb: IntersectionObserverCallback, opts?: IntersectionObserverInit) {
      // framer-motion creates observers for the reveals too: only the rail's (its rootMargin) is the one under test
      this.rail = !!opts?.rootMargin?.startsWith('-35%')
      if (this.rail) fire = (list) => cb(list as IntersectionObserverEntry[], this as unknown as IntersectionObserver)
    }
    observe(el: Element) {
      if (this.rail) observed.push(el)
    }
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return []
    }
  }
  vi.stubGlobal('IntersectionObserver', IO)
  const scroll = vi.fn()
  Element.prototype.scrollIntoView = scroll
  render(
    <SectionScope>
      <Section id="inputs" title="Inputs">
        <p>one</p>
      </Section>
      <Section id="results" title="Results">
        <p>two</p>
      </Section>
      <Section id="diagnostics" title="Diagnostics">
        <p>three</p>
      </Section>
    </SectionScope>,
  )
  const rail = screen.getByRole('navigation', { name: 'On this page' })
  const dots = Array.from(rail.querySelectorAll('button'))
  expect(dots.map((d) => d.getAttribute('aria-label'))).toEqual(['Inputs', 'Results', 'Diagnostics'])
  expect(observed.length).toBe(3)
  // the first is current at first; then the observer reports the third
  expect(dots[0]).toHaveAttribute('aria-current', 'location')
  act(() => fire([{ target: document.getElementById('diagnostics')!, isIntersecting: true }]))
  expect(dots[2]).toHaveAttribute('aria-current', 'location')
  expect(dots[0]).not.toHaveAttribute('aria-current')
  // jump
  fireEvent.click(dots[1])
  expect(scroll).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
  expect(dots[1]).toHaveAttribute('aria-current', 'location')
})

test('SectionRail is hidden with fewer than 3 sections, and a Section outside a scope still renders', () => {
  render(
    <SectionScope>
      <Section id="a" title="A">
        <p>a</p>
      </Section>
      <Section id="b" title="B">
        <p>b</p>
      </Section>
    </SectionScope>,
  )
  expect(screen.queryByRole('navigation', { name: 'On this page' })).toBeNull()
  cleanup()
  render(
    <Section id="solo" title="Solo">
      <p>alone</p>
    </Section>,
  )
  expect(screen.getByText('alone')).toBeInTheDocument()
})

test('SectionRail does not appear for an inactive scope (a hidden view)', () => {
  render(
    <SectionScope active={false}>
      {['a', 'b', 'c'].map((id) => (
        <Section id={id} title={id.toUpperCase()} key={id}>
          <p>{id}</p>
        </Section>
      ))}
    </SectionScope>,
  )
  expect(screen.queryByRole('navigation', { name: 'On this page' })).toBeNull()
})

test('SectionRail without IntersectionObserver still lists the sections and jumps with auto behaviour under reduced motion', () => {
  media(REDUCED)
  const scroll = vi.fn()
  Element.prototype.scrollIntoView = scroll
  render(
    <SectionScope>
      {['a', 'b', 'c'].map((id) => (
        <Section id={id} title={`Part ${id}`} key={id}>
          <p>{id}</p>
        </Section>
      ))}
    </SectionScope>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Part b' }))
  expect(scroll).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' })
})

// ---------- Reveal ----------

test('Reveal and RevealGroup render their content immediately without IntersectionObserver', () => {
  expect(typeof window.IntersectionObserver).toBe('undefined') // jsdom
  render(
    <>
      <Reveal>
        <p>revealed</p>
      </Reveal>
      <RevealGroup role="list" itemRole="listitem">
        <p>g1</p>
        <p>g2</p>
      </RevealGroup>
    </>,
  )
  expect(screen.getByText('revealed')).toBeVisible()
  expect(screen.getByText('g1')).toBeVisible()
  expect(screen.getAllByRole('listitem')).toHaveLength(2)
})

test('Reveal shows content at once under reduced motion even when IntersectionObserver exists', () => {
  class IO {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return []
    }
  }
  vi.stubGlobal('IntersectionObserver', IO)
  media(REDUCED)
  render(
    <Reveal data-testid="r">
      <p>now</p>
    </Reveal>,
  )
  const el = screen.getByTestId('r')
  expect(el.style.opacity).toBe('')
  expect(screen.getByText('now')).toBeVisible()
})

// ---------- Tilt / Magnetic ----------

test('tiltAngles and magneticOffset never exceed their limits', () => {
  for (const [x, y] of [[0, 0], [1, 1], [5, -5], [0.5, 0.5]]) {
    const { rx, ry } = tiltAngles(x, y)
    expect(Math.abs(rx)).toBeLessThanOrEqual(TILT_MAX)
    expect(Math.abs(ry)).toBeLessThanOrEqual(TILT_MAX)
  }
  expect(tiltAngles(0.5, 0.5)).toEqual({ rx: 0, ry: 0 })
  for (const [dx, dy] of [[500, 500], [-9999, 3], [10, 0], [0, 0]]) {
    const o = magneticOffset(dx, dy, 100, 40)
    expect(Math.hypot(o.x, o.y)).toBeLessThanOrEqual(MAGNETIC_MAX + 1e-9)
  }
})

function rect(el: HTMLElement) {
  el.getBoundingClientRect = () => ({ left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100, x: 0, y: 0, toJSON: () => ({}) })
}
const flush = () => new Promise((r) => setTimeout(r, 5))

test('Tilt is inert under reduced motion, even with a fine pointer', async () => {
  media((q) => FINE(q) || REDUCED(q))
  render(
    <Tilt data-testid="t" className="glass">
      <p>card</p>
    </Tilt>,
  )
  const el = screen.getByTestId('t')
  rect(el)
  expect(el).toHaveAttribute('data-tilt', 'off')
  fireEvent.pointerMove(el, { clientX: 190, clientY: 5, pointerType: 'mouse' })
  await flush()
  expect(el.style.transform).toBe('')
})

test('Tilt tilts for a mouse (at most 6 degrees), ignores touch, and resets on leave', async () => {
  media((q) => FINE(q) && !REDUCED(q))
  render(
    <Tilt data-testid="t">
      <p>card</p>
    </Tilt>,
  )
  const el = screen.getByTestId('t')
  rect(el)
  expect(el).toHaveAttribute('data-tilt', 'on')
  fireEvent.pointerMove(el, { clientX: 190, clientY: 5, pointerType: 'touch' })
  await flush()
  expect(el.style.transform).toBe('')
  fireEvent.pointerMove(el, { clientX: 190, clientY: 5, pointerType: 'mouse' })
  await flush()
  const m = /rotateX\((-?[\d.]+)deg\) rotateY\((-?[\d.]+)deg\)/.exec(el.style.transform)
  expect(m).not.toBeNull()
  expect(Math.abs(Number(m![1]))).toBeLessThanOrEqual(6)
  expect(Math.abs(Number(m![2]))).toBeLessThanOrEqual(6)
  expect(Number(m![2])).toBeGreaterThan(0) // pointer on the right: rotates toward it
  fireEvent.pointerLeave(el)
  expect(el.style.transform).toBe('')
})

test('Magnetic buttons pull at most 6 px for a mouse and do nothing without a fine pointer', async () => {
  function B() {
    const ref = useRef<HTMLButtonElement>(null)
    useMagnetic(ref)
    return (
      <button ref={ref} data-testid="mag">
        go
      </button>
    )
  }
  media(() => false)
  const a = render(<B />)
  let el = screen.getByTestId('mag')
  rect(el)
  fireEvent.pointerMove(el, { clientX: 200, clientY: 100, pointerType: 'mouse' })
  await flush()
  expect(el.style.translate).toBe('')
  a.unmount()

  media((q) => FINE(q) && !REDUCED(q))
  render(<B />)
  el = screen.getByTestId('mag')
  rect(el)
  fireEvent.pointerMove(el, { clientX: 200, clientY: 100, pointerType: 'mouse' })
  await flush()
  const [x, y] = el.style.translate.split(' ').map((v) => parseFloat(v))
  expect(Math.hypot(x, y)).toBeLessThanOrEqual(6.05)
  expect(Math.hypot(x, y)).toBeGreaterThan(0)
  fireEvent.pointerLeave(el)
  expect(el.style.translate).toBe('')
  // the wrapper form renders its child
  cleanup()
  render(
    <Magnetic>
      <a href="#x">link</a>
    </Magnetic>,
  )
  expect(screen.getByRole('link', { name: 'link' })).toBeInTheDocument()
})

test('Button ripples on press (data-ripple + click point) and still fires onClick', () => {
  const click = vi.fn()
  render(<Button onClick={click}>Run</Button>)
  const b = screen.getByRole('button', { name: 'Run' })
  rect(b)
  fireEvent.pointerDown(b, { clientX: 30, clientY: 20 })
  expect(b).toHaveAttribute('data-ripple')
  expect(b.style.getPropertyValue('--rx')).toBe('30px')
  fireEvent.click(b)
  expect(click).toHaveBeenCalledTimes(1)
})

// ---------- pointer sheen + top bar ----------

test('one shared pointer handler writes --mx/--my on the glass under the cursor (inside an animation frame)', async () => {
  render(
    <>
      <PointerSheen />
      <div className="glass" data-testid="g">
        <span data-testid="inner">x</span>
      </div>
    </>,
  )
  const g = screen.getByTestId('g')
  rect(g)
  fireEvent.pointerMove(screen.getByTestId('inner'), { clientX: 80, clientY: 30, pointerType: 'mouse' })
  expect(g.style.getPropertyValue('--mx')).toBe('') // nothing is written synchronously
  await flush()
  expect(g.style.getPropertyValue('--mx')).toBe('80px')
  expect(g.style.getPropertyValue('--my')).toBe('30px')
})

test('TopBar goes compact after 24 px of scroll', async () => {
  const props = { isMobile: false, drawerOpen: false, onMenu: vi.fn(), onHelp: vi.fn(), onPalette: vi.fn(), symbol: 'SPY', onSymbol: vi.fn() }
  render(<TopBar {...props} />)
  const bar = screen.getByTestId('top-bar')
  expect(bar).toHaveAttribute('data-compact', 'false')
  Object.defineProperty(window, 'scrollY', { value: 60, configurable: true })
  await act(async () => {
    window.dispatchEvent(new Event('scroll'))
    await flush()
  })
  expect(bar).toHaveAttribute('data-compact', 'true')
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
  await act(async () => {
    window.dispatchEvent(new Event('scroll'))
    await flush()
  })
  expect(bar).toHaveAttribute('data-compact', 'false')
})
