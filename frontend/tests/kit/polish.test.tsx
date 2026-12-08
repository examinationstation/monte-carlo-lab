import { cleanup, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { Button, Card, Chip, ChartCard, IconButton, Segmented, Skeleton, Tabs } from '../../src/components'
import { Gauge } from 'lucide-react'

afterEach(cleanup)

const css = readFileSync(resolve(process.cwd(), 'src/theme.css'), 'utf8')

/** The text of the reduced motion block (the single @media (prefers-reduced-motion: reduce) block). */
function reducedBlock(): string {
  const start = css.indexOf('@media (prefers-reduced-motion: reduce)')
  const end = css.indexOf('/* A switch for pages that turn motion off', start)
  return css.slice(start, end)
}

describe('pressable and hover on the shared kit', () => {
  test('Button, ButtonLink-style buttons, IconButton and Chip carry the pressable class', () => {
    render(
      <>
        <Button>Run</Button>
        <IconButton icon={Gauge} label="Gauge button" tooltip={false} />
        <Chip onClick={() => {}}>SPY</Chip>
      </>,
    )
    expect(screen.getByRole('button', { name: 'Run' })).toHaveClass('pressable')
    expect(screen.getByRole('button', { name: 'Gauge button' })).toHaveClass('pressable')
    expect(screen.getByRole('button', { name: 'SPY' })).toHaveClass('pressable')
  })

  test('Segmented options and Tabs carry the pressable class', () => {
    render(
      <>
        <Segmented
          label="Outlook"
          options={[
            { value: 'a', label: 'Alpha' },
            { value: 'b', label: 'Beta' },
          ]}
          value="a"
          onChange={() => {}}
        />
        <Tabs
          label="Sections"
          tabs={[{ value: 'x', label: 'Ex' }]}
          value="x"
          onChange={() => {}}
        />
      </>,
    )
    expect(screen.getByRole('radio', { name: 'Alpha' })).toHaveClass('pressable')
    expect(screen.getByRole('tab', { name: 'Ex' })).toHaveClass('pressable')
  })

  test('buttons carry the 44 px touch class (applied on coarse pointers by theme.css)', () => {
    render(<Button size="sm">Small</Button>)
    expect(screen.getByRole('button', { name: 'Small' })).toHaveClass('touch-hit')
    expect(css).toMatch(/@media \(pointer: coarse\)\s*\{[\s\S]*?\.touch-hit\s*\{\s*min-height:\s*44px/)
  })

  test('an interactive card has the lift class, a resting card the depth class', () => {
    const { rerender } = render(<Card title="Plain">body</Card>)
    expect(screen.getByRole('region', { name: 'Plain' })).toHaveClass('card')
    expect(screen.getByRole('region', { name: 'Plain' })).not.toHaveClass('card-interactive')
    rerender(<Card title="Lift" interactive>body</Card>)
    expect(screen.getByRole('region', { name: 'Lift' })).toHaveClass('card-interactive')
  })

  test('the skeleton renders the shimmer class and keeps its label', () => {
    render(<Skeleton lines={2} label="Loading table" />)
    expect(screen.getByRole('status', { name: 'Loading table' })).toBeInTheDocument()
    expect(screen.getByRole('status').querySelector('.skeleton')).not.toBeNull()
  })
})

describe('reduced motion removes transforms and durations', () => {
  test('the reduced motion block zeroes every duration and disables the hover and press transforms', () => {
    const block = reducedBlock()
    for (const v of ['--dur-fast', '--dur-base', '--dur-slow', '--dur-draw', '--stagger']) {
      expect(block).toContain(`${v}: 0ms`)
    }
    expect(block).toMatch(/\.card-interactive:hover,\s*\.hover-lift:hover,\s*\.pressable:active\s*\{\s*transform:\s*none !important/)
    expect(block).toMatch(/animation:\s*none !important/)
  })

  test('html[data-motion="off"] also removes the transforms', () => {
    const start = css.indexOf('html[data-motion="off"] {')
    const block = css.slice(start, css.indexOf('/* Forced colours', start))
    expect(block).toMatch(/\.pressable:active\s*\{\s*transform:\s*none/)
  })
})

describe('ChartCard hint, bleed and subtitle extra', () => {
  test('hint renders under the chart, subtitleExtra under the subtitle, bleed adds chart-bleed', () => {
    render(
      <ChartCard title="Path fan" subtitle="SPY, 252 days" subtitleExtra="Fitted on 2,512 daily bars" hint="Hover for values, drag to zoom, double click to reset" bleed testId="fan-card">
        <div>plot</div>
      </ChartCard>,
    )
    const card = screen.getByTestId('fan-card')
    expect(card).toHaveClass('chart-bleed')
    expect(screen.getByText('Fitted on 2,512 daily bars')).toBeInTheDocument()
    expect(screen.getByText('Hover for values, drag to zoom, double click to reset')).toBeInTheDocument()
  })

  test('without bleed the card has no chart-bleed class and no hint is drawn', () => {
    render(
      <ChartCard title="Plain chart" testId="plain-card">
        <div>plot</div>
      </ChartCard>,
    )
    expect(screen.getByTestId('plain-card')).not.toHaveClass('chart-bleed')
    expect(screen.queryByText('Hover for values')).toBeNull()
  })

  test('bodyKey wraps the body in a view swap that keeps the children', () => {
    const { container, rerender } = render(
      <ChartCard title="Views" bodyKey="fan">
        <div>fan body</div>
      </ChartCard>,
    )
    expect(container.querySelector('[data-view-key="fan"]')).not.toBeNull()
    rerender(
      <ChartCard title="Views" bodyKey="hist">
        <div>hist body</div>
      </ChartCard>,
    )
    expect(container.querySelector('[data-view-key="hist"]')).not.toBeNull()
    expect(screen.getByText('hist body')).toBeInTheDocument()
  })
})
