import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { StatCard, EmptyState, ErrorState, NumberField, ProgressBar, Segmented, Skeleton, WarningList } from '../../src/components'

afterEach(cleanup)

test('Skeleton, EmptyState, ErrorState', () => {
  const retry = vi.fn()
  render(
    <>
      <Skeleton lines={3} />
      <EmptyState title="No runs yet" hint="Press Run." />
      <ErrorState title="Backtest failed" detail="symbol not found: ZZZ" onRetry={retry} />
    </>,
  )
  expect(screen.getByTestId('skeleton').children.length).toBe(3)
  expect(screen.getByTestId('skeleton')).toHaveAttribute('aria-busy', 'true')
  expect(screen.getByText('Press Run.')).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('symbol not found: ZZZ')
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(retry).toHaveBeenCalled()
})

test('ProgressBar shows pct and Cancel', () => {
  const cancel = vi.fn()
  render(<ProgressBar pct={42.4} stage="fitting" onCancel={cancel} />)
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '42')
  expect(screen.getByText('fitting')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(cancel).toHaveBeenCalled()
})

test('ProgressBar while cancelling shows Cancelling and disables the button', () => {
  const cancel = vi.fn()
  render(<ProgressBar pct={10} stage="fitting" onCancel={cancel} cancelling />)
  const b = screen.getByRole('button', { name: /Cancelling/ })
  expect(b).toBeDisabled()
  fireEvent.click(b)
  expect(cancel).not.toHaveBeenCalled()
})

test('StatCard: null reads n/a titled undefined (never an em dash); 0 stays 0', () => {
  render(
    <>
      <StatCard testId="metric-card" label="Sharpe" value={null} help="annualised" />
      <StatCard testId="metric-card" label="Trades" value={0} />
      <StatCard testId="metric-card" label="NaN" value={Number.NaN} />
    </>,
  )
  const cards = screen.getAllByTestId('metric-card')
  expect(cards[0]).toHaveTextContent('Not available')
  expect(cards[0].textContent).not.toMatch(/[\u2013\u2014]/)
  expect(cards[0].querySelector('[title="undefined"]')).not.toBeNull()
  expect(cards[1]).toHaveTextContent('0')
  expect(cards[1]).not.toHaveTextContent('Not available')
  expect(cards[2]).toHaveTextContent('Not available')
})

test('WarningList is collapsible and hidden when empty', () => {
  const { container, rerender } = render(<WarningList warnings={[]} />)
  expect(container).toBeEmptyDOMElement()
  rerender(<></>)
  render(<WarningList warnings={['a', 'b', 'c', 'd']} />)
  expect(screen.getByText('4 warnings')).toBeInTheDocument()
  expect(screen.queryByText('a')).toBeNull() // >3 starts collapsed
  fireEvent.click(screen.getByRole('button', { expanded: false }))
  expect(screen.getByText('a')).toBeInTheDocument()
})

test('Segmented is a radio group with arrow-key selection', () => {
  function T() {
    const [v, setV] = useState<'a' | 'b' | 'c'>('a')
    return <Segmented label="Mode" value={v} onChange={(x) => setV(x as 'a' | 'b' | 'c')} options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }, { value: 'c', label: 'C', disabled: true }]} />
  }
  render(<T />)
  expect(screen.getByRole('radiogroup', { name: 'Mode' })).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: 'A' })).toBeChecked()
  fireEvent.keyDown(screen.getByRole('radio', { name: 'A' }), { key: 'ArrowRight' })
  expect(screen.getByRole('radio', { name: 'B' })).toBeChecked()
  fireEvent.keyDown(screen.getByRole('radio', { name: 'B' }), { key: 'ArrowRight' })
  expect(screen.getByRole('radio', { name: 'A' })).toBeChecked() // skips disabled C, wraps
})

test('NumberField validates range and reports null for empty', () => {
  const onChange = vi.fn()
  const { rerender } = render(<NumberField label="Paths" value={5} min={10} max={100} onChange={onChange} />)
  expect(screen.getByLabelText('Paths')).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByRole('alert')).toHaveTextContent('Must be at least 10.')
  rerender(<NumberField label="Paths" value={50} min={10} max={100} onChange={onChange} />)
  expect(screen.queryByRole('alert')).toBeNull()
  fireEvent.change(screen.getByLabelText('Paths'), { target: { value: '' } })
  expect(onChange).toHaveBeenLastCalledWith(null)
  fireEvent.change(screen.getByLabelText('Paths'), { target: { value: '70' } })
  expect(onChange).toHaveBeenLastCalledWith(70)
})
