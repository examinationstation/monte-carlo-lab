import { act, cleanup, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  CountUp,
  MOTION,
  SkeletonFan,
  SkeletonStat,
  SkeletonText,
  Stagger,
  StaggerItem,
  ViewSwap,
  setMotionInTest,
  usePressable,
  useMotionPrefs,
  withViewTransition,
} from '../../src/components'
import { MISSING } from '../../src/lib/words'

/** matchMedia where only the queries accepted by `on` match. */
function media(on: (q: string) => boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((q: string) => ({ matches: on(q), media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined })),
  )
}
const REDUCED = (q: string) => q.includes('prefers-reduced-motion')
const fmt = (n: number) => String(Math.round(n))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
})
afterEach(() => {
  cleanup()
  setMotionInTest(false)
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.documentElement.removeAttribute('data-motion')
  delete (document as unknown as { startViewTransition?: unknown }).startViewTransition
})

/** Advance fake time in small steps so animation frames run. */
function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

// ---------- prefs ----------

describe('useMotionPrefs', () => {
  test('is off in tests unless setMotionInTest(true)', () => {
    const { result } = renderHook(() => useMotionPrefs())
    expect(result.current).toEqual({ reduced: false, enabled: false })
    setMotionInTest(true)
    const again = renderHook(() => useMotionPrefs())
    expect(again.result.current.enabled).toBe(true)
  })

  test('reduced motion turns everything off, even with motion on in tests', () => {
    setMotionInTest(true)
    media(REDUCED)
    const { result } = renderHook(() => useMotionPrefs())
    expect(result.current).toEqual({ reduced: true, enabled: false })
  })

  test('html[data-motion="off"] turns motion off', () => {
    setMotionInTest(true)
    document.documentElement.setAttribute('data-motion', 'off')
    const { result } = renderHook(() => useMotionPrefs())
    expect(result.current.enabled).toBe(false)
  })
})

// ---------- CountUp ----------

describe('CountUp', () => {
  test('shows the final text at once when motion is off (tests)', () => {
    render(<CountUp value={1234} format={fmt} data-testid="cu" />)
    expect(screen.getByTestId('cu')).toHaveTextContent('1234')
    expect(screen.getByTestId('cu')).toHaveClass('num')
  })

  test('shows MISSING for null, undefined and NaN', () => {
    const { rerender } = render(<CountUp value={null} format={fmt} data-testid="cu" />)
    expect(screen.getByTestId('cu')).toHaveTextContent(MISSING)
    rerender(<CountUp value={undefined} format={fmt} data-testid="cu" />)
    expect(screen.getByTestId('cu')).toHaveTextContent(MISSING)
    rerender(<CountUp value={Number.NaN} format={fmt} data-testid="cu" />)
    expect(screen.getByTestId('cu')).toHaveTextContent(MISSING)
  })

  test('tweens to the exact final text with motion on, and the tween is in progress part way', () => {
    setMotionInTest(true)
    const { rerender } = render(<CountUp value={10} format={fmt} data-testid="cu" />)
    expect(screen.getByTestId('cu')).toHaveTextContent('10')
    rerender(<CountUp value={100} format={fmt} data-testid="cu" />)
    advance(60)
    const mid = screen.getByTestId('cu').textContent ?? ''
    expect(mid).not.toBe('100')
    expect(Number(mid)).toBeGreaterThan(10)
    advance(MOTION.draw + 100)
    expect(screen.getByTestId('cu')).toHaveTextContent(fmt(100))
    expect(screen.getByTestId('cu').textContent).toBe(fmt(100))
  })

  test('delayMs holds the tween back', () => {
    setMotionInTest(true)
    const { rerender } = render(<CountUp value={0} format={fmt} delayMs={200} data-testid="cu" />)
    rerender(<CountUp value={50} format={fmt} delayMs={200} data-testid="cu" />)
    advance(100)
    expect(screen.getByTestId('cu').textContent).toBe('0')
    advance(MOTION.draw + 300)
    expect(screen.getByTestId('cu').textContent).toBe('50')
  })

  test('reduced motion shows the final value on the same render', () => {
    setMotionInTest(true)
    media(REDUCED)
    const { rerender } = render(<CountUp value={10} format={fmt} data-testid="cu" />)
    rerender(<CountUp value={900} format={fmt} data-testid="cu" />)
    expect(screen.getByTestId('cu').textContent).toBe('900')
  })
})

// ---------- Stagger ----------

describe('Stagger', () => {
  const eight = Array.from({ length: 8 }, (_, i) => <span key={i}>item {i}</span>)

  test('with motion off every item shows with no reveal class', () => {
    const { container } = render(<Stagger as="ul" data-testid="st">{eight}</Stagger>)
    const items = container.querySelectorAll('li')
    expect(items).toHaveLength(8)
    expect(container.querySelector('.reveal-item')).toBeNull()
    expect(screen.getByText('item 7')).toBeInTheDocument()
  })

  test('with motion on, items stagger with the delay capped at the sixth item', () => {
    setMotionInTest(true)
    const { container } = render(<Stagger as="ul" data-testid="st">{eight}</Stagger>)
    const items = Array.from(container.querySelectorAll<HTMLElement>('li'))
    expect(items).toHaveLength(8)
    expect(items.every((li) => li.classList.contains('reveal-item'))).toBe(true)
    const delay = (i: number) => items[i].style.getPropertyValue('--reveal-delay')
    expect(delay(0)).toBe('0ms')
    expect(delay(3)).toBe(`${3 * MOTION.stagger}ms`)
    expect(delay(5)).toBe(`${(MOTION.staggerMax - 1) * MOTION.stagger}ms`)
    expect(delay(6)).toBe(delay(5))
    expect(delay(7)).toBe(delay(5))
  })

  test('StaggerItem renders its own wrapper and keeps children', () => {
    setMotionInTest(true)
    render(
      <Stagger>
        <StaggerItem>first</StaggerItem>
        <StaggerItem>second</StaggerItem>
      </Stagger>,
    )
    expect(screen.getByText('second').closest('.reveal-item')).not.toBeNull()
  })

  test('under reduced motion there is no reveal class', () => {
    setMotionInTest(true)
    media(REDUCED)
    const { container } = render(<Stagger>{eight.slice(0, 3)}</Stagger>)
    expect(container.querySelector('.reveal-item')).toBeNull()
    expect(screen.getByText('item 2')).toBeInTheDocument()
  })
})

// ---------- skeletons ----------

describe('skeletons', () => {
  test('SkeletonFan is a status region with the default and a custom name, and draws no text', () => {
    const { rerender } = render(<SkeletonFan height={240} />)
    const fan = screen.getByRole('status', { name: 'Loading chart' })
    expect(fan).toHaveAttribute('data-testid', 'skeleton-fan')
    expect(fan.style.height).toBe('240px')
    expect(fan.textContent).toBe('')
    expect(fan.querySelector('svg')).not.toBeNull()
    rerender(<SkeletonFan height={120} label="Loading paths" />)
    expect(screen.getByRole('status', { name: 'Loading paths' })).toBeInTheDocument()
  })

  test('SkeletonStat renders count blocks, four by default', () => {
    const { rerender } = render(<SkeletonStat />)
    expect(screen.getByTestId('skeleton-stat').children).toHaveLength(4)
    rerender(<SkeletonStat count={2} />)
    expect(screen.getByTestId('skeleton-stat').children).toHaveLength(2)
  })

  test('SkeletonText shortens the last line', () => {
    render(<SkeletonText lines={3} width="80%" />)
    const lines = Array.from(screen.getByTestId('skeleton-text').children) as HTMLElement[]
    expect(lines).toHaveLength(3)
    expect(lines[0].style.width).toBe('80%')
    expect(lines[2].style.width).toBe('60%')
  })
})

// ---------- ViewSwap ----------

describe('ViewSwap', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('shows the current view and keeps the outgoing height during the swap', () => {
    setMotionInTest(true)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(240)
    const { rerender, container } = render(
      <ViewSwap viewKey="fan">
        <p>fan view</p>
      </ViewSwap>,
    )
    expect(screen.getByText('fan view')).toBeInTheDocument()
    rerender(
      <ViewSwap viewKey="histogram">
        <p>histogram view</p>
      </ViewSwap>,
    )
    const wrap = container.querySelector<HTMLElement>('[data-view-key="histogram"]')!
    expect(wrap.style.minHeight).toBe('240px')
    expect(screen.getByText('histogram view')).toBeInTheDocument()
    advance(MOTION.base + 50)
    expect(wrap.style.minHeight).toBe('')
  })

  test('an explicit height is the minimum height', () => {
    render(
      <ViewSwap viewKey="a" height={300}>
        <p>a</p>
      </ViewSwap>,
    )
    expect(document.querySelector<HTMLElement>('[data-view-key="a"]')!.style.minHeight).toBe('300px')
  })

  test('under reduced motion the swap is instant and holds no height', () => {
    setMotionInTest(true)
    media(REDUCED)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(240)
    const { rerender, container } = render(
      <ViewSwap viewKey="fan">
        <p>one</p>
      </ViewSwap>,
    )
    rerender(
      <ViewSwap viewKey="paths">
        <p>two</p>
      </ViewSwap>,
    )
    expect(container.querySelector<HTMLElement>('[data-view-key="paths"]')!.style.minHeight).toBe('')
    expect(screen.getByText('two')).toBeInTheDocument()
  })
})

// ---------- withViewTransition ----------

describe('withViewTransition', () => {
  test('falls back to a plain update when the API is missing', () => {
    setMotionInTest(true)
    const update = vi.fn()
    withViewTransition(update)
    expect(update).toHaveBeenCalledTimes(1)
  })

  test('runs the plain update in tests (motion off) even when the API exists', () => {
    const start = vi.fn()
    ;(document as unknown as { startViewTransition?: unknown }).startViewTransition = start
    const update = vi.fn()
    withViewTransition(update)
    expect(update).toHaveBeenCalledTimes(1)
    expect(start).not.toHaveBeenCalled()
  })

  test('starts a transition with motion on and clears the marker when it finishes', async () => {
    setMotionInTest(true)
    const start = vi.fn((cb: () => void) => {
      cb()
      return { finished: Promise.resolve(), ready: Promise.resolve() }
    })
    ;(document as unknown as { startViewTransition?: unknown }).startViewTransition = start
    const update = vi.fn()
    withViewTransition(update, { name: 'swap' })
    expect(start).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenCalledTimes(1)
    await act(async () => {
      await Promise.resolve()
    })
    expect(document.documentElement.hasAttribute('data-vt')).toBe(false)
  })

  test('reduced motion never starts a transition', () => {
    setMotionInTest(true)
    media(REDUCED)
    const start = vi.fn()
    ;(document as unknown as { startViewTransition?: unknown }).startViewTransition = start
    const update = vi.fn()
    withViewTransition(update)
    expect(start).not.toHaveBeenCalled()
    expect(update).toHaveBeenCalledTimes(1)
  })
})

// ---------- pressable ----------

test('usePressable returns the pressable class', () => {
  const { result } = renderHook(() => usePressable())
  expect(result.current.className).toBe('pressable')
})
