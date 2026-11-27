import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'

const mocks = vi.hoisted(() => ({
  react: vi.fn((..._a: unknown[]) => Promise.resolve()),
  purge: vi.fn(),
}))
vi.mock('plotly.js-dist-min', () => {
  const a = { react: mocks.react, purge: mocks.purge, restyle: vi.fn(), downloadImage: vi.fn(), Plots: { resize: vi.fn() } }
  return { default: a, ...a }
})

import { api } from '../../src/api/client'
import BacktestView from '../../src/views/backtest'
import Results from '../../src/views/backtest/Results'
import { hasForbiddenDash } from '../../src/lib/words'
import { MODES, SCENARIOS, STRATEGIES, cpcvResult, mcResult, permutationResult, stressResult } from './fixtures'

/** Everything a person can read or hear on the page: text, attributes, and the Plotly text handed to Plotly. */
function visibleStrings(): string[] {
  const out: string[] = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push((n.textContent ?? '').trim())
  document.querySelectorAll('option').forEach((o) => out.push(o.textContent ?? ''))
  document.querySelectorAll('[placeholder],[aria-label],[title],[alt]').forEach((el) => {
    for (const a of ['placeholder', 'aria-label', 'title', 'alt']) {
      const v = el.getAttribute(a)
      if (v) out.push(v)
    }
  })
  for (const call of mocks.react.mock.calls) {
    const [, data, layout] = call as [unknown, Record<string, unknown>[], Record<string, unknown>]
    const title = (x: unknown) => (typeof x === 'string' ? x : (x as { text?: string } | undefined)?.text ?? '')
    out.push(title(layout?.title))
    for (const k of Object.keys(layout ?? {})) {
      if (/^[xyz]?axis\d*$/.test(k)) out.push(title((layout[k] as { title?: unknown })?.title))
    }
    for (const a of (layout?.annotations as { text?: string }[] | undefined) ?? []) out.push(String(a?.text ?? ''))
    for (const tr of data ?? []) {
      out.push(String(tr?.name ?? ''))
      out.push(String(tr?.hovertemplate ?? ''))
    }
  }
  return out.filter(Boolean)
}
const offenders = () => [...new Set(visibleStrings().filter((t) => hasForbiddenDash(t)))]

beforeEach(() => {
  sessionStorage.clear()
  mocks.react.mockClear()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => null) as unknown as HTMLCanvasElement['getContext'])
  vi.spyOn(api, 'backtestStrategies').mockResolvedValue(STRATEGIES)
  vi.spyOn(api, 'backtestModes').mockResolvedValue(MODES)
  vi.spyOn(api, 'backtestScenarios').mockResolvedValue(SCENARIOS)
  vi.spyOn(api, 'backtestEstimate').mockResolvedValue({ est_seconds: 1 })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Backtest Studio words: no underscores, dashes or raw ids', () => {
  it('the form reads in full words, with Advanced open, for every mode and strategy', async () => {
    render(<BacktestView />)
    await screen.findByRole('form', { name: 'Backtest settings' })
    fireEvent.click(screen.getByRole('button', { name: /Advanced/ }))
    expect(offenders()).toEqual([])
    for (const mode of ['split', 'cpcv', 'mc_paths', 'permutation', 'stress']) {
      fireEvent.change(screen.getByLabelText('Mode'), { target: { value: mode } })
      expect(offenders(), mode).toEqual([])
    }
    for (const strategy of ['buy_hold', 'rsi_mr', 'bollinger']) {
      fireEvent.change(screen.getByLabelText('Strategy'), { target: { value: strategy } })
      expect(offenders(), strategy).toEqual([])
    }
  })

  it('every kind of result reads in full words', () => {
    for (const make of [cpcvResult, mcResult, permutationResult, stressResult]) {
      mocks.react.mockClear()
      render(<Results r={make()} />)
      expect(offenders(), make.name).toEqual([])
      cleanup()
    }
  })

  it('shows long dates, never ISO dates, and strategy names instead of ids', () => {
    render(<Results r={cpcvResult()} />)
    const head = screen.getByTestId('headline-period')
    expect(head).toHaveTextContent('2 January 2024 to 13 January 2024')
    expect(head).toHaveTextContent('Moving Average Crossover')
    expect(head).toHaveTextContent('Combinatorial Purged Cross Validation')
    expect(within(screen.getByTestId('sec-folds')).getAllByText(/January 2023|Jan 2023|Mar 2023/).length).toBeGreaterThan(0)
  })
})
