import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen, waitFor, act, cleanup } from '@testing-library/react'
import { CountUp } from '../../src/components/motion/CountUp'
import { setMotionInTest } from '../../src/components/motion/prefs'
import { MISSING } from '../../src/lib/words'

const fmt = (n: number) => n.toFixed(2)

function stubReducedMotion(reduce: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: reduce && q.includes('prefers-reduced-motion'),
    media: q, onchange: null, addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  }))
}

beforeEach(() => {
  stubReducedMotion(false)
})
afterEach(() => {
  cleanup()
  setMotionInTest(false)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('CountUp', () => {
  test('rerendering to the same value shows the same exact text', () => {
    const { rerender } = render(<CountUp value={12.5} format={fmt} testId="cu" />)
    rerender(<CountUp value={12.5} format={fmt} testId="cu" />)
    expect(screen.getByTestId('cu')).toHaveTextContent('12.50')
  })

  test('counting to a negative value ends exactly on the formatted negative number', () => {
    const { rerender } = render(<CountUp value={10} format={fmt} testId="cu" />)
    rerender(<CountUp value={-3.5} format={fmt} testId="cu" />)
    expect(screen.getByTestId('cu')).toHaveTextContent('-3.50')
  })

  test('null, undefined and NaN show MISSING', () => {
    const { rerender } = render(<CountUp value={null} format={fmt} testId="cu" />)
    expect(screen.getByTestId('cu')).toHaveTextContent(MISSING)
    rerender(<CountUp value={NaN} format={fmt} testId="cu" />)
    expect(screen.getByTestId('cu')).toHaveTextContent(MISSING)
    rerender(<CountUp value={undefined} format={fmt} testId="cu" />)
    expect(screen.getByTestId('cu')).toHaveTextContent(MISSING)
  })

  test('reduced motion: the final value shows at once after a change', () => {
    stubReducedMotion(true)
    const raf = vi.fn()
    vi.stubGlobal('requestAnimationFrame', raf)
    const { rerender } = render(<CountUp value={1} format={fmt} testId="cu" />)
    rerender(<CountUp value={100} format={fmt} testId="cu" />)
    expect(screen.getByTestId('cu')).toHaveTextContent('100.00')
    expect(raf).not.toHaveBeenCalled()
  })

  test('motion on (setMotionInTest): the tween ends on exactly the formatted value', async () => {
    setMotionInTest(true)
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now() + 10_000), 0) as unknown as number)
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
    const { rerender } = render(<CountUp value={1} format={fmt} testId="cu" />)
    await act(async () => {
      rerender(<CountUp value={250} format={fmt} testId="cu" />)
    })
    await waitFor(() => expect(screen.getByTestId('cu')).toHaveTextContent('250.00'))
  })
})
