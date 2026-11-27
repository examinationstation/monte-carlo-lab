import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const mocks = vi.hoisted(() => ({
  react: vi.fn((..._a: unknown[]) => Promise.resolve()),
  purge: vi.fn(),
}))
vi.mock('plotly.js-dist-min', () => {
  const a = { react: mocks.react, purge: mocks.purge, restyle: vi.fn(), downloadImage: vi.fn(), Plots: { resize: vi.fn() } }
  return { default: a, ...a }
})

import { api } from '../../src/api/client'
import OptimiserView from '../../src/views/optimiser'
import { hasForbiddenDash } from '../../src/lib/words'
import { makeResult, makeSpikeResult } from './fixtures'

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

const STRATS = [
  { name: 'sma_cross', description: 'SMA crossover', defaults: { fast: 50, slow: 200 }, space: { fast: [10, 20, 50], slow: [100, 150, 200] }, uses_short: false },
  { name: 'bollinger', description: 'Bollinger', defaults: { period: 20, k: 2.0, mode: 'breakout' }, space: { period: [10, 20, 50], k: [1.5, 2.0, 2.5] }, uses_short: false },
]
beforeEach(() => {
  sessionStorage.clear()
  mocks.react.mockClear()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => null) as unknown as HTMLCanvasElement['getContext'])
  vi.spyOn(api, 'backtestStrategies').mockResolvedValue(STRATS)
  vi.spyOn(api, 'optimiseEstimate').mockResolvedValue({ est_seconds: 1 })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Optimiser words: no underscores, dashes or raw ids', () => {
  it('the form reads in full words for every method and strategy, Advanced open', async () => {
    render(<OptimiserView />)
    await waitFor(() => expect(screen.getByTestId('cell-count')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /Advanced/ }))
    expect(offenders()).toEqual([])
    fireEvent.click(screen.getByRole('radio', { name: 'Random Search' }))
    expect(offenders()).toEqual([])
    fireEvent.click(screen.getByRole('radio', { name: 'Adaptive Search' }))
    expect(offenders()).toEqual([])
  })
  it('plateau and spike results read in full words', async () => {
    for (const make of [makeResult, makeSpikeResult]) {
      vi.spyOn(api, 'optimise').mockResolvedValue(make())
      render(<OptimiserView />)
      await waitFor(() => expect(screen.getByTestId('cell-count')).toBeInTheDocument())
      fireEvent.click(screen.getByRole('button', { name: 'Run optimiser' }))
      await screen.findByTestId('optimise-results')
      await waitFor(() => expect(mocks.react).toHaveBeenCalled())
      expect(offenders(), make.name).toEqual([])
      cleanup()
    }
  })
})
