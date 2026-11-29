import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ engines: [] as unknown[] }))
vi.mock('../../src/views/useEngines', async (orig) => {
  const m = await orig<typeof import('../../src/views/useEngines')>()
  return { ...m, useEngines: () => mocks.engines }
})

import type { SimResult } from '../../src/api/client'
import { api } from '../../src/api/client'
import { EngineParams } from '../../src/views/EngineParams'
import { SimForm } from '../../src/views/simulate/SimForm'
import { initialSimState, useSimStore } from '../../src/state/simStore'

const eng = (name: string, multi = false) => ({ name, available: true, param_keys: ['mu', 'sigma'], supports_antithetic: true, supports_qmc: true, multi_asset: multi, description: '' })

function result(params: Record<string, number>, engine_params?: Record<string, number>): SimResult {
  return {
    run_id: `r-${JSON.stringify(engine_params ?? {})}`,
    request: { data: { symbol: 'SPY', source: 'auto' }, engine: 'gbm', ...(engine_params ? { engine_params } : {}) },
    data: { symbol: 'SPY', periods_per_year: 252 },
    engine: 'gbm', params,
  } as unknown as SimResult
}

beforeEach(() => {
  mocks.engines = [eng('gbm'), eng('copula', true)]
  useSimStore.setState({ ...initialSimState })
  vi.spyOn(api, 'symbols').mockResolvedValue([])
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('A5-4 EngineParams keeps the true fit', () => {
  it('after an override run, Reset and the shown value go back to the fit from the run without overrides', async () => {
    const { rerender } = render(<EngineParams result={result({ mu: 0.0006, sigma: 0.01 })} />)
    fireEvent.click(screen.getByRole('button', { name: /Engine parameters/ }))
    // the user overrides mu, then the next run echoes the overridden value in result.params
    act(() => useSimStore.getState().setOverride('mu', 0.01))
    rerender(<EngineParams result={result({ mu: 0.01, sigma: 0.01 }, { mu: 0.01 })} />)
    const input = document.getElementById('param-mu') as HTMLInputElement
    expect(input.value).toBe('0.01')
    fireEvent.click(screen.getByRole('button', { name: /Reset/ }))
    await waitFor(() => expect((document.getElementById('param-mu') as HTMLInputElement).value).toBe('0.0006'))
  })
  it('without any clean fit seen, the row says it is the value used in the last run', () => {
    act(() => useSimStore.getState().setOverride('mu', 0.01))
    render(<EngineParams result={result({ mu: 0.01, sigma: 0.01 }, { mu: 0.01 })} />)
    fireEvent.click(screen.getByRole('button', { name: /Engine parameters/ }))
    expect(screen.getByTestId('param-mu')).toHaveTextContent(/value used in the last run/i)
  })
})

describe('A5-7 horizon box', () => {
  it('can be cleared while typing, and an out of range value shows an inline error instead of clamping', () => {
    render(<SimForm onRun={() => {}} running={false} />)
    const box = screen.getByLabelText('Horizon (days)') as HTMLInputElement
    fireEvent.change(box, { target: { value: '' } })
    expect(box.value).toBe('')
    expect(screen.getByText(/whole number of days from 1 to 2,520/)).toBeInTheDocument()
    fireEvent.change(box, { target: { value: '3000' } })
    expect(box.value).toBe('3000')
    expect(screen.getByText(/whole number of days from 1 to 2,520/)).toBeInTheDocument()
    expect(useSimStore.getState().horizon).toBe(252)
    expect(screen.getByRole('button', { name: 'Run' })).toBeDisabled()
    fireEvent.change(box, { target: { value: '90' } })
    expect(useSimStore.getState().horizon).toBe(90)
    expect(screen.getByRole('button', { name: 'Run' })).toBeEnabled()
  })
})

describe('A5-8 main symbol duplicating a copula symbol', () => {
  it('is caught in the form and blocks Run', () => {
    useSimStore.setState({ engine: 'copula', symbol: 'QQQ', copulaSymbols: ['SPY'] })
    render(<SimForm onRun={() => {}} running={false} />)
    expect(screen.getByRole('button', { name: 'Run' })).toBeEnabled()
    fireEvent.change(screen.getByLabelText('Symbol'), { target: { value: 'spy' } })
    expect(screen.getByText(/also in the extra symbols list/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Run' })).toBeDisabled()
  })
})

describe('A5-12 autocomplete after picking the text already typed', () => {
  it('does not skip the next lookup', async () => {
    const spy = vi.spyOn(api, 'symbols').mockResolvedValue([{ symbol: 'SPY', name: 'S&P', asset_class: 'equity' }] as never)
    render(<SimForm onRun={() => {}} running={false} />)
    const box = screen.getByLabelText('Symbol') as HTMLInputElement
    fireEvent.focus(box)
    await waitFor(() => expect(spy).toHaveBeenCalled(), { timeout: 2000 })
    const option = await screen.findByText('S&P')
    fireEvent.mouseDown(option) // picks SPY, the value already in the box
    spy.mockClear()
    fireEvent.change(box, { target: { value: 'SPYX' } })
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1), { timeout: 2000 })
  })
})
