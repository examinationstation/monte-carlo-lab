import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('plotly.js-dist-min', () => {
  const api = { react: vi.fn(() => Promise.resolve()), restyle: vi.fn(() => Promise.resolve()), purge: vi.fn(), downloadImage: vi.fn(), Plots: { resize: vi.fn() } }
  return { default: api, ...api }
})

import { OutcomePanel, PercentileTable } from '../../src/views/simulate/OutcomePanel'
import { initialSimState, useSimStore } from '../../src/state/simStore'
import { fixture } from './helpers'

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({})) as unknown as HTMLCanvasElement['getContext'])
  useSimStore.setState({ ...initialSimState })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('OutcomePanel', () => {
  test('the percentile select lists the choices and writes the store', () => {
    render(<OutcomePanel r={fixture()} height={240} />)
    const sel = screen.getByTestId('percentile-select') as HTMLSelectElement
    expect(Array.from(sel.options).map((o) => o.value)).toEqual(['5', '10', '25', '50', '75', '90', '95'])
    fireEvent.change(sel, { target: { value: '75' } })
    expect(useSimStore.getState().percentile).toBe(75)
    expect(sel.value).toBe('75')
  })

  test('chance to end at or below start is 1 minus p_up, exactly', () => {
    const r = fixture()
    render(<OutcomePanel r={r} height={240} />)
    const up = (r.stats as unknown as { p_up: number }).p_up
    const shown = screen.getByTestId('prob-below-start').textContent ?? ''
    expect(shown).toMatch(/%$/)
    expect(parseFloat(shown)).toBeCloseTo((1 - up) * 100, 1)
  })

  test('chance below a price comes from the histogram and is labelled so', () => {
    render(<OutcomePanel r={fixture()} height={240} />)
    expect(screen.queryByTestId('prob-below-target')).toBeNull() // no target yet
    fireEvent.change(screen.getByTestId('outcome-target'), { target: { value: '100' } })
    // bins 80-100: 300, 100-120: 500, 120-140: 200 of 1000: 30 percent below 100
    expect(screen.getByTestId('prob-below-target')).toHaveTextContent('30')
    expect(screen.getByText('(from the histogram)')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('outcome-target'), { target: { value: '110' } })
    expect(screen.getByTestId('prob-below-target')).toHaveTextContent('55') // 300 + half of 500
    fireEvent.change(screen.getByTestId('outcome-target'), { target: { value: '' } })
    expect(useSimStore.getState().outcomeTarget).toBeNull()
  })

  test('a result without a histogram says so and does not invent numbers', () => {
    const r = fixture()
    ;(r as unknown as { terminal_hist: unknown }).terminal_hist = { bin_edges: [], counts: [] }
    render(<OutcomePanel r={r} height={240} />)
    expect(screen.getByText('No histogram in this result')).toBeInTheDocument()
  })
})

describe('PercentileTable', () => {
  test('lists the end price and change at each percentile', () => {
    render(<PercentileTable r={fixture()} />)
    const table = screen.getByTestId('percentile-table')
    expect(table.querySelectorAll('tbody tr').length).toBeGreaterThanOrEqual(5)
    expect(table).toHaveTextContent('$120.00') // p95 at the last day
    expect(table.querySelector('caption')).toHaveClass('sr-only')
  })
})
