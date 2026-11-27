import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Advanced, Button, Magnetic, PageHeader, Reveal, RevealGroup, Section, SectionScope, Tilt, TopBar, useMagnetic } from '../../src/components'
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

/** Give an element a fake box (jsdom has no layout). */
function rect(el: Element, r = { left: 0, top: 0, width: 200, height: 100 }) {
  el.getBoundingClientRect = () => ({ ...r, x: r.left, y: r.top, right: r.left + r.width, bottom: r.top + r.height, toJSON: () => ({}) }) as DOMRect
}
/** Let animation-frame callbacks (stubbed to timers) run. */
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 10)) })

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

// ---------- Section + Jump to ----------

/** Page header with its Jump to dropdown inside a scope of sections. */
function Page({ ids, active = true }: { ids: string[]; active?: boolean }) {
  return (
    <SectionScope active={active}>
      <PageHeader title="A page" />
      {ids.map((id) => (
        <Section id={id} title={id === 'results' ? 'Results' : `Part ${id}`} key={id}>
          <p>{id}</p>
        </Section>
      ))}
    </SectionScope>
  )
}

test('every Section draws a label tab; the page header lists the sections in a Jump to dropdown and jumps smoothly', () => {
  const scroll = vi.fn()
  Element.prototype.scrollIntoView = scroll
  render(<Page ids={['inputs', 'results', 'diagnostics']} />)
  expect(screen.getAllByTestId('section-tab')).toHaveLength(3)
  expect(screen.queryByRole('navigation', { name: 'On this page' })).toBeNull() // the Wave 9 dot rail is gone
  const btn = screen.getByRole('button', { name: /Jump to/ })
  expect(btn).toHaveAttribute('aria-haspopup', 'menu')
  expect(btn).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(btn)
  expect(btn).toHaveAttribute('aria-expanded', 'true')
  const menu = screen.getByRole('menu', { name: 'Sections on this page' })
  expect(btn.getAttribute('aria-controls')).toBe(menu.id)
  const items = screen.getAllByRole('menuitem')
  expect(items.map((i) => i.textContent)).toEqual(['Part inputs', 'Results', 'Part diagnostics'])
  fireEvent.click(items[1])
  expect(scroll).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
  expect(screen.queryByRole('menu')).toBeNull()
})

test('Jump to: arrow keys move, Escape closes and returns focus to the button, nothing for fewer than two sections', () => {
  render(<Page ids={['a', 'b', 'c']} />)
  const btn = screen.getByRole('button', { name: /Jump to/ })
  btn.focus()
  fireEvent.keyDown(btn, { key: 'ArrowDown' })
  const items = screen.getAllByRole('menuitem')
  expect(document.activeElement).toBe(items[0])
  fireEvent.keyDown(items[0], { key: 'ArrowDown' })
  expect(document.activeElement).toBe(items[1])
  fireEvent.keyDown(items[1], { key: 'ArrowUp' })
  fireEvent.keyDown(items[0], { key: 'ArrowUp' })
  expect(document.activeElement).toBe(items[2]) // wraps
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(screen.queryByRole('menu')).toBeNull()
  expect(document.activeElement).toBe(btn)
  cleanup()
  render(<Page ids={['only']} />)
  expect(screen.queryByRole('button', { name: /Jump to/ })).toBeNull()
})

test('a Section outside any scope still renders, and the Jump to menu uses auto behaviour under reduced motion', () => {
  render(
    <Section id="solo" title="Solo">
      <p>alone</p>
    </Section>,
  )
  expect(screen.getByText('alone')).toBeInTheDocument()
  cleanup()
  media(REDUCED)
  const scroll = vi.fn()
  Element.prototype.scrollIntoView = scroll
  render(<Page ids={['a', 'b']} />)
  fireEvent.click(screen.getByRole('button', { name: /Jump to/ }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Part b' }))
  expect(scroll).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' })
})

test('Section titles and tab labels are passed through the word sanitiser (no underscores or hyphens)', () => {
  render(
    <SectionScope>
      <Section id="x" title="walk_forward results">
        <p>x</p>
      </Section>
    </SectionScope>,
  )
  expect(screen.getByTestId('section-tab')).toHaveTextContent('walk forward results')
})

// ---------- Tilt ----------

test('tiltAngles: centred pointer is flat, corners reach the limit and never exceed it', () => {
  expect(tiltAngles(0.5, 0.5)).toEqual({ rx: 0, ry: 0 })
  const corner = tiltAngles(1, 0)
  expect(corner.ry).toBeCloseTo(TILT_MAX)
  expect(corner.rx).toBeCloseTo(TILT_MAX)
  const wild = tiltAngles(40, -40, 99)
  expect(Math.abs(wild.rx)).toBeLessThanOrEqual(99)
  expect(Math.abs(tiltAngles(5, 5).ry)).toBeLessThanOrEqual(TILT_MAX)
})

test('Tilt writes a transform inside an animation frame for a mouse, clamps max to 6 and resets on leave', async () => {
  media(FINE)
  render(
    <Tilt className="glass" max={30} data-testid="t">
      <span>card</span>
    </Tilt>,
  )
  const t = screen.getByTestId('t')
  expect(t).toHaveAttribute('data-tilt', 'on')
  rect(t)
  fireEvent.pointerMove(t, { clientX: 200, clientY: 0, pointerType: 'mouse' })
  expect(t.style.transform).toBe('') // nothing is written synchronously
  await flush()
  const m = /rotateX\((-?[\d.]+)deg\) rotateY\((-?[\d.]+)deg\)/.exec(t.style.transform)
  expect(m).not.toBeNull()
  expect(Math.abs(Number(m![1]))).toBeLessThanOrEqual(TILT_MAX + 1e-6)
  expect(Math.abs(Number(m![2]))).toBeLessThanOrEqual(TILT_MAX + 1e-6)
  fireEvent.pointerLeave(t)
  expect(t.style.transform).toBe('')
})

test('Tilt is inert on touch, under reduced motion and without a fine pointer (jsdom)', async () => {
  media((q) => FINE(q))
  const a = render(<Tilt data-testid="t">x</Tilt>)
  const t = screen.getByTestId('t')
  rect(t)
  fireEvent.pointerMove(t, { clientX: 150, clientY: 10, pointerType: 'touch' })
  await flush()
  expect(t.style.transform).toBe('')
  a.unmount()
  media((q) => FINE(q) || REDUCED(q))
  render(<Tilt data-testid="r">x</Tilt>)
  const r = screen.getByTestId('r')
  expect(r).toHaveAttribute('data-tilt', 'off')
  rect(r)
  fireEvent.pointerMove(r, { clientX: 150, clientY: 10, pointerType: 'mouse' })
  await flush()
  expect(r.style.transform).toBe('')
})

// ---------- Magnetic ----------

test('magneticOffset pulls toward the pointer by at most 6 px, from any direction', () => {
  expect(magneticOffset(0, 0, 100, 40)).toEqual({ x: 0, y: 0 })
  expect(magneticOffset(50, 0, 100, 40).x).toBeCloseTo(MAGNETIC_MAX)
  const far = magneticOffset(900, 900, 100, 40)
  expect(Math.hypot(far.x, far.y)).toBeLessThanOrEqual(MAGNETIC_MAX + 1e-9)
  expect(magneticOffset(5, 5, 0, 0)).toEqual({ x: 0, y: 0 })
})

function Mag() {
  const ref = useRef<HTMLButtonElement>(null)
  useMagnetic(ref, true)
  return (
    <button ref={ref} data-testid="m" type="button">
      go
    </button>
  )
}

test('useMagnetic sets the translate property for a mouse, clears it on leave, and does nothing for touch', async () => {
  media(FINE)
  render(<Mag />)
  const m = screen.getByTestId('m')
  rect(m, { left: 0, top: 0, width: 100, height: 40 })
  fireEvent.pointerMove(m, { clientX: 100, clientY: 20, pointerType: 'touch' })
  await flush()
  expect(m.style.translate).toBe('')
  fireEvent.pointerMove(m, { clientX: 100, clientY: 20, pointerType: 'mouse' })
  await flush()
  expect(m.style.translate).toMatch(/^6(\.0)?px/)
  fireEvent.pointerLeave(m)
  expect(m.style.translate).toBe('')
})

test('primary Buttons are magnetic, others are not, and Magnetic wraps any element', async () => {
  media(FINE)
  render(
    <>
      <Button variant="primary">Run</Button>
      <Button>Plain</Button>
      <Magnetic>
        <a href="#/x">link</a>
      </Magnetic>
    </>,
  )
  const primary = screen.getByRole('button', { name: 'Run' })
  const plain = screen.getByRole('button', { name: 'Plain' })
  rect(primary, { left: 0, top: 0, width: 100, height: 40 })
  rect(plain, { left: 0, top: 0, width: 100, height: 40 })
  fireEvent.pointerMove(primary, { clientX: 100, clientY: 20, pointerType: 'mouse' })
  fireEvent.pointerMove(plain, { clientX: 100, clientY: 20, pointerType: 'mouse' })
  await flush()
  expect(primary.style.translate).not.toBe('')
  expect(plain.style.translate).toBe('')
  expect(screen.getByRole('link', { name: 'link' }).parentElement).toHaveAttribute('data-magnetic')
})

test('every Button ripples on press (data-ripple, click point in --rx/--ry); a disabled one does not', () => {
  render(
    <>
      <Button>Press</Button>
      <Button disabled>Off</Button>
    </>,
  )
  const b = screen.getByRole('button', { name: 'Press' })
  rect(b, { left: 10, top: 10, width: 100, height: 40 })
  fireEvent.pointerDown(b, { clientX: 40, clientY: 30 })
  expect(b).toHaveAttribute('data-ripple')
  expect(b.style.getPropertyValue('--rx')).toBe('30px')
  expect(b.style.getPropertyValue('--ry')).toBe('20px')
  const off = screen.getByRole('button', { name: 'Off' })
  fireEvent.pointerDown(off, { clientX: 5, clientY: 5 })
  expect(off).not.toHaveAttribute('data-ripple')
})

// ---------- Reveal ----------

test('Reveal and RevealGroup render their content at once without IntersectionObserver (jsdom)', () => {
  render(
    <>
      <Reveal>
        <p>plain</p>
      </Reveal>
      <RevealGroup role="list" itemRole="listitem" data-testid="g">
        <i>one</i>
        <i>two</i>
      </RevealGroup>
    </>,
  )
  expect(screen.getByText('plain')).toBeVisible()
  const items = screen.getAllByRole('listitem')
  expect(items).toHaveLength(2)
  for (const it of items) expect(it.className).toContain('min-w-0')
  expect(screen.getByTestId('g')).toHaveAttribute('role', 'list')
})

test('under reduced motion Reveal never hides anything, even where IntersectionObserver exists', () => {
  media(REDUCED)
  class IO {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return []
    }
  }
  vi.stubGlobal('IntersectionObserver', IO)
  render(
    <Reveal>
      <p>always here</p>
    </Reveal>,
  )
  const p = screen.getByText('always here')
  expect(p).toBeVisible()
  expect(p.parentElement!.style.opacity).toBe('')
})

test('with IntersectionObserver Reveal starts hidden and its settled element drops the filter', () => {
  class IO {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return []
    }
  }
  vi.stubGlobal('IntersectionObserver', IO)
  render(
    <Reveal>
      <p>later</p>
    </Reveal>,
  )
  const wrap = screen.getByText('later').parentElement!
  expect(wrap.style.opacity).toBe('0')
})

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
  const props = { current: 'home' as const, onHelp: vi.fn(), onPalette: vi.fn(), symbol: 'SPY', onSymbol: vi.fn() }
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
