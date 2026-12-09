import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createRef, useState } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { ChartTooltip, Segmented, Tabs } from '../../src/components'

afterEach(cleanup)

function Box({ visible = true, x = 40, y = 30 }: { visible?: boolean; x?: number; y?: number }) {
  const ref = createRef<HTMLDivElement>()
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <ChartTooltip
        x={x}
        y={y}
        header="Day 126, 14 June 2027"
        visible={visible}
        containerRef={ref}
        rows={[
          { label: '95th percentile', value: '$640.12' },
          { label: 'Median', value: '$612.40', swatch: 'var(--accent)' },
          { label: '5th percentile', value: '−$12.30', tone: 'loss' },
        ]}
      />
    </div>
  )
}

test('ChartTooltip shows the header and one row per series, flat and token styled', () => {
  render(<Box />)
  const t = screen.getByTestId('chart-tooltip')
  expect(t).toHaveTextContent('Day 126, 14 June 2027')
  expect(t).toHaveTextContent('95th percentile')
  expect(t).toHaveTextContent('$640.12')
  expect(t.className).toContain('shadow-(--shadow-pop)')
  expect(t.className).toContain('bg-surface')
  expect(t).toHaveAttribute('aria-hidden', 'true')
  expect(t.querySelectorAll('span[style]')).toHaveLength(1) // only the median has a swatch
  expect(screen.getByText('−$12.30')).toHaveClass('text-loss')
  // 12 px right of the pointer
  expect(t.style.left).toBe('52px')
})

test('ChartTooltip renders nothing while not visible', () => {
  render(<Box visible={false} />)
  expect(screen.queryByTestId('chart-tooltip')).toBeNull()
})

function SegHarness() {
  const [v, setV] = useState<'fan' | 'paths'>('fan')
  return (
    <Segmented<'fan' | 'paths'> label="Chart view" value={v} onChange={setV} options={[{ value: 'fan', label: 'Fan' }, { value: 'paths', label: 'Paths' }]} />
  )
}

test('Segmented: radiogroup, arrows move and select, the selected option is the tab stop', () => {
  render(<SegHarness />)
  expect(screen.getByRole('radiogroup', { name: 'Chart view' })).toBeInTheDocument()
  const fan = screen.getByRole('radio', { name: 'Fan' })
  const paths = screen.getByRole('radio', { name: 'Paths' })
  expect(fan).toBeChecked()
  expect(fan).toHaveAttribute('tabindex', '0')
  expect(paths).toHaveAttribute('tabindex', '-1')
  fireEvent.keyDown(fan, { key: 'ArrowRight' })
  expect(paths).toBeChecked()
  expect(document.activeElement).toBe(paths)
  fireEvent.keyDown(paths, { key: 'Home' })
  expect(fan).toBeChecked()
})

test('Tabs: tablist, aria-selected, accent underline on the active tab, arrows move', () => {
  const change = vi.fn()
  render(<Tabs label="Sections" value="a" onChange={change} tabs={[{ value: 'a', label: 'One' }, { value: 'b', label: 'Two' }]} />)
  expect(screen.getByRole('tablist', { name: 'Sections' })).toBeInTheDocument()
  const one = screen.getByRole('tab', { name: 'One' })
  expect(one).toHaveAttribute('aria-selected', 'true')
  expect(one.className).toContain('border-accent')
  fireEvent.keyDown(one, { key: 'ArrowRight' })
  expect(change).toHaveBeenCalledWith('b')
})
