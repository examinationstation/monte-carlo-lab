import { act, cleanup, render, screen } from '@testing-library/react'
import { Gauge } from 'lucide-react'
import { afterEach, expect, test, vi } from 'vitest'
import { StatCard, StatGrid, setCountUpInTest, setMotionInTest } from '../../src/components'

afterEach(() => {
  cleanup()
  setCountUpInTest(false)
  setMotionInTest(false)
  vi.useRealTimers()
})

const tile = () => screen.getByTestId('stat-tile')

test('null, undefined and NaN read "Not available" with the title undefined; 0 stays 0', () => {
  render(
    <StatGrid>
      <StatCard label="A" value={null} testId="a" />
      <StatCard label="B" value={undefined} testId="b" />
      <StatCard label="C" value={Number.NaN} testId="c" />
      <StatCard label="D" value={0} testId="d" />
    </StatGrid>,
  )
  for (const id of ['a', 'b', 'c']) {
    expect(screen.getByTestId(id)).toHaveTextContent('Not available')
    expect(screen.getByTestId(id).querySelector('[title="undefined"]')).not.toBeNull()
  }
  expect(screen.getByTestId('d')).toHaveTextContent('0')
  expect(screen.getByTestId('d')).not.toHaveTextContent('Not available')
})

test('tone colours the value: each tone maps to its text class', () => {
  const cases: [Parameters<typeof StatCard>[0]['tone'], string][] = [
    ['gain', 'text-gain'], ['loss', 'text-loss'], ['warning', 'text-warning'], ['accent', 'text-accent'], ['neutral', 'text-ink'],
  ]
  for (const [tone, cls] of cases) {
    const { unmount } = render(<StatCard label="L" value={5} tone={tone} />)
    expect(screen.getByText('5').className, String(tone)).toContain(cls)
    unmount()
  }
})

test('the value is large tabular text on the card surface; size lg is bigger', () => {
  const { rerender } = render(<StatCard label="Median" value={12} />)
  expect(tile()).toHaveClass('card')
  expect(screen.getByText('12').className).toMatch(/\bnum\b/)
  expect(screen.getByText('12')).toHaveClass('text-lg')
  rerender(<StatCard label="Median" value={12} size="lg" />)
  expect(screen.getByText('12')).toHaveClass('type-kpi')
})

test('format, unit, hint, help and icon are shown', () => {
  render(<StatCard label="Chance of gain" value={0.512} format={(n) => `${(n * 100).toFixed(1)}%`} unit="of paths" hint="95% confidence" help="How often it ends higher." icon={Gauge} />)
  expect(tile()).toHaveTextContent('51.2%')
  expect(tile()).toHaveTextContent('of paths')
  expect(tile()).toHaveTextContent('95% confidence')
  expect(screen.getByRole('button', { name: 'About Chance of gain' })).toBeInTheDocument()
})

test('delta: a plus for gains, the true minus for losses, an arrow icon, colour by sign, never a hyphen', () => {
  const fmt = (n: number) => `${n < 0 ? '-' : ''}${(Math.abs(n) * 100).toFixed(1)}%`
  const { rerender } = render(<StatCard label="Median" value={5} delta={0.082} deltaFormat={fmt} />)
  let d = screen.getByText('+8.2%')
  expect(d).toHaveClass('text-gain')
  expect(d.querySelector('svg')).not.toBeNull()
  rerender(<StatCard label="Median" value={5} delta={-0.031} deltaFormat={fmt} />)
  d = screen.getByText('−3.1%')
  expect(d).toHaveClass('text-loss')
  expect(tile().textContent).not.toMatch(/[-–—]/)
  rerender(<StatCard label="Median" value={5} delta={-2} />)
  expect(screen.getByText('−2')).toBeInTheDocument()
  rerender(<StatCard label="Median" value={5} delta={null} />)
  expect(tile().querySelector('svg')).toBeNull()
})

test('count up is off in tests: a new value shows at once', () => {
  const { rerender } = render(<StatCard label="N" value={10} />)
  expect(screen.getByText('10')).toBeInTheDocument()
  rerender(<StatCard label="N" value={20} />)
  expect(screen.getByText('20')).toBeInTheDocument()
})

test('count up with the motion override: first value at once, then a tween from the previous value that reaches the target', async () => {
  vi.useFakeTimers()
  setMotionInTest(true)
  const fmt = (n: number) => String(Math.round(n))
  const { rerender } = render(<StatCard label="N" value={100} format={fmt} />)
  expect(screen.getByText('100')).toBeInTheDocument() // first value: no count from 0
  rerender(<StatCard label="N" value={200} format={fmt} />)
  await act(async () => {
    vi.advanceTimersByTime(150)
  })
  const mid = Number(screen.getByText(/^\d+$/).textContent)
  expect(mid).toBeGreaterThan(100)
  expect(mid).toBeLessThan(200)
  await act(async () => {
    vi.advanceTimersByTime(400)
  })
  expect(screen.getByText('200')).toBeInTheDocument()
})

test('countUp={false} never tweens, even with the override', async () => {
  vi.useFakeTimers()
  setMotionInTest(true)
  const { rerender } = render(<StatCard label="N" value={1} countUp={false} />)
  rerender(<StatCard label="N" value={9} countUp={false} />)
  expect(screen.getByText('9')).toBeInTheDocument()
})

test('StatGrid is 2 columns below lg and `cols` from lg (never 3 plus 1)', () => {
  const { container, rerender } = render(
    <StatGrid>
      <StatCard label="A" value={1} />
    </StatGrid>,
  )
  const cls = () => (container.firstElementChild as HTMLElement).className
  expect(cls()).toContain('grid-cols-2')
  expect(cls()).toContain('lg:grid-cols-4')
  rerender(
    <StatGrid cols={6}>
      <StatCard label="A" value={1} />
    </StatGrid>,
  )
  expect(cls()).toContain('lg:grid-cols-6')
})

test('the info button is named About and the label', () => {
  render(<StatCard label="Sharpe" value={1} help="Return per unit of risk" />)
  expect(screen.getByRole('button', { name: 'About Sharpe' })).toBeInTheDocument()
})

test('meaning and context lines render; context sits after a divider', () => {
  render(<StatCard label="VaR" value={-0.12} format={(n) => String(n)} meaning="The loss in a bad year" context="In 5 of 100 paths the loss is worse than this" />)
  expect(tile()).toHaveTextContent('The loss in a bad year')
  const ctx = screen.getByText('In 5 of 100 paths the loss is worse than this')
  expect(ctx).toHaveClass('text-muted')
  expect(ctx.className).toContain('border-t')
})

test('deltaChip renders the delta on a muted chip and keeps the sign colour', () => {
  render(<StatCard label="Median" value={5} delta={0.082} deltaFormat={(n) => `${(n * 100).toFixed(1)}%`} deltaChip />)
  const d = screen.getByText('+8.2%')
  expect(d).toHaveClass('bg-surface-2')
  expect(d).toHaveClass('text-gain')
})

test('the count up ends on the exact formatted value (motion override on, fake timers)', async () => {
  vi.useFakeTimers()
  setMotionInTest(true)
  const fmt = (n: number) => n.toFixed(2)
  const { rerender } = render(<StatCard label="N" value={1.5} format={fmt} />)
  rerender(<StatCard label="N" value={2.5} format={fmt} />)
  await act(async () => {
    vi.advanceTimersByTime(1000)
  })
  expect(screen.getByText('2.50')).toBeInTheDocument()
})

test('lg uses the display size class and no Tailwind size above xl', () => {
  render(<StatCard label="Median" value={824.99} size="lg" />)
  const v = screen.getByText('824.99')
  expect(v).toHaveClass('type-kpi')
  expect(v.className).not.toMatch(/text-(2xl|3xl|xl)/)
})
