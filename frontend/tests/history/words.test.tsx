import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { api } from '../../src/api/client'
import HistoryView from '../../src/views/history/index'
import { fmtRuntime, methodLabel } from '../../src/views/history/summary'
import { FORECAST_RESULT, RUNS } from './fixtures'

const FORBIDDEN = /_|[–—]|\s-\s|[A-Za-z0-9]-[A-Za-z0-9]/

beforeEach(() => {
  vi.spyOn(api, 'run').mockResolvedValue(FORECAST_RESULT)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const rowFor = (text: string) => {
  const row = screen.getAllByTestId('run-row').find((r) => r.textContent?.includes(text))
  if (!row) throw new Error(`no row containing ${text}`)
  return row
}

describe('history words', () => {
  test('methods read as full words', () => {
    expect(methodLabel('random_walk,drift')).toBe('Random Walk and Drift')
    expect(methodLabel('sma_cross/grid')).toBe('Moving Average Crossover, grid search')
    expect(methodLabel('gbm')).toBe('Geometric Brownian Motion')
    expect(methodLabel('')).toBe('Not available')
    expect(fmtRuntime(420)).toBe('420 milliseconds')
    expect(fmtRuntime(null)).toBe('Not available')
  })

  test('no visible text, label or option carries an underscore or a dash between letters', async () => {
    const many = [...RUNS.map((r, i) => ({ ...r, run_id: 'a1b2c3d' + i })), { ...RUNS[0], run_id: 'ffee01', kind: 'forecast' as const, method: 'random_walk,drift', label: 'sample run - first_try' }]
    vi.spyOn(api, 'runs').mockResolvedValue(many)
    const { container } = render(<HistoryView />)
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('button', { name: 'Open sample run, first try' }))
    await screen.findByTestId('run-summary')
    const strings: string[] = [container.textContent ?? '']
    container.querySelectorAll('[aria-label],[title],[placeholder],option').forEach((el) => {
      strings.push(el.getAttribute('aria-label') ?? '', el.getAttribute('title') ?? '', el.getAttribute('placeholder') ?? '')
    })
    const raw = container.querySelector('[data-testid="raw-json"]')?.textContent ?? ''
    // The raw JSON download preview is data, not wording; everything else must be clean.
    const text = strings.join('\n').split(raw).join('')
    expect(text).not.toMatch(FORBIDDEN)
    expect(screen.getAllByText('Random Walk and Drift').length).toBeGreaterThan(0)
  })

  test('kinds, dates and relative times read as full words', async () => {
    vi.spyOn(api, 'runs').mockResolvedValue(RUNS)
    render(<HistoryView />)
    await screen.findByRole('table')
    const row = rowFor('baseline')
    expect(within(row).getByText('Simulation')).toBeInTheDocument()
    expect(within(row).getByTitle(/20 November 2026 at/)).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Optimisation' })).toBeInTheDocument()
  })

  test('a missing label reads Not available', async () => {
    vi.spyOn(api, 'runs').mockResolvedValue(RUNS)
    render(<HistoryView />)
    await screen.findByRole('table')
    expect(within(rowFor('Queued')).getAllByText('Not available').length).toBeGreaterThan(0)
  })
})
