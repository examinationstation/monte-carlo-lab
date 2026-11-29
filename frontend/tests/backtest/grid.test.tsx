import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'

vi.mock('plotly.js-dist-min', () => {
  const a = { react: vi.fn(() => Promise.resolve()), purge: vi.fn(), restyle: vi.fn(), downloadImage: vi.fn(), Plots: { resize: vi.fn() } }
  return { default: a, ...a }
})

import { api } from '../../src/api/client'
import BacktestView from '../../src/views/backtest'
import { GridEditor, parseGrid, serialiseGrid } from '../../src/views/backtest/GridEditor'
import { MODES, SCENARIOS, STRATEGIES, makeResult } from './fixtures'

beforeEach(() => {
  sessionStorage.clear()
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

describe('grid editor logic', () => {
  it('reads and writes the same JSON text the old box held', () => {
    expect(parseGrid('{"fast":[10,20],"slow":[100,200]}')).toEqual({ fast: [10, 20], slow: [100, 200] })
    expect(parseGrid('{}')).toEqual({})
    expect(parseGrid('{bad')).toEqual({})
    expect(parseGrid('[1,2]')).toEqual({})
    expect(serialiseGrid({ slow: [100, 200], fast: [10, 20] }, ['fast', 'slow'])).toBe('{"fast":[10,20],"slow":[100,200]}')
    expect(serialiseGrid({ fast: [], slow: [1] }, ['fast', 'slow'])).toBe('{"slow":[1]}')
    expect(serialiseGrid({}, ['fast'])).toBe('{}')
  })
})

describe('grid editor in the Backtest Studio', () => {
  it('builds the identical request JSON that the old text box sent for the same values', async () => {
    const spy = vi.spyOn(api, 'backtest').mockResolvedValue(makeResult())
    render(<BacktestView />)
    await screen.findByRole('form', { name: 'Backtest settings' })
    fireEvent.change(screen.getByLabelText('Mode'), { target: { value: 'cpcv' } })
    const fast = screen.getByTestId('grid-row-fast')
    fireEvent.change(within(fast).getByLabelText('Add a value for Fast Window'), { target: { value: '10, 20' } })
    fireEvent.click(within(fast).getByRole('button', { name: 'Add to Fast Window' }))
    const slow = screen.getByTestId('grid-row-slow')
    const slowBox = within(slow).getByLabelText('Add a value for Slow Window')
    fireEvent.change(slowBox, { target: { value: '100' } })
    fireEvent.keyDown(slowBox, { key: 'Enter' })
    fireEvent.change(slowBox, { target: { value: '200' } })
    fireEvent.keyDown(slowBox, { key: 'Enter' })
    expect(within(fast).getByText('10')).toBeInTheDocument()
    expect(screen.getByTestId('grid-count')).toHaveTextContent('2 parameters tuned, 4 combinations')
    fireEvent.click(screen.getByRole('button', { name: 'Run backtest' }))
    await screen.findByTestId('bt-results')
    const sent = spy.mock.calls[0][0] as unknown as { mode_params: { param_grid: unknown } }
    expect(sent.mode_params.param_grid).toEqual({ fast: [10, 20], slow: [100, 200] })
    expect(JSON.stringify(sent.mode_params.param_grid)).toBe('{"fast":[10,20],"slow":[100,200]}')
  })

  it('removes a value with its chip and falls back to the empty grid', async () => {
    const spy = vi.spyOn(api, 'backtest').mockResolvedValue(makeResult())
    render(<BacktestView />)
    await screen.findByRole('form', { name: 'Backtest settings' })
    const fast = screen.getByTestId('grid-row-fast')
    fireEvent.change(within(fast).getByLabelText('Add a value for Fast Window'), { target: { value: '5' } })
    fireEvent.click(within(fast).getByRole('button', { name: 'Add to Fast Window' }))
    fireEvent.click(within(fast).getByRole('button', { name: 'Remove 5 from Fast Window' }))
    expect(within(fast).getByText('No values: the default is used.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Run backtest' }))
    await screen.findByTestId('bt-results')
    expect((spy.mock.calls[0][0] as unknown as { mode_params: { param_grid: unknown } }).mode_params.param_grid).toEqual({})
  })

  it('renders one row per strategy parameter and shows the default values as a hint', () => {
    render(<GridEditor value="{}" onChange={() => undefined} params={['fast', 'slow']} defaults={{ fast: [10, 20, 50] }} />)
    expect(screen.getByTestId('grid-row-fast')).toHaveTextContent('Default values: 10, 20, 50')
    expect(screen.getByTestId('grid-row-slow')).toBeInTheDocument()
    expect(screen.queryByTestId('grid-count')).toBeNull()
  })
})

describe('audit A6-1, A6-3, A6-7, A6-9', () => {
  it('de-duplicates values and counts distinct combinations', async () => {
    render(<BacktestView />)
    await screen.findByRole('form', { name: 'Backtest settings' })
    fireEvent.change(screen.getByLabelText('Mode'), { target: { value: 'cpcv' } })
    const fast = screen.getByTestId('grid-row-fast')
    fireEvent.change(within(fast).getByLabelText('Add a value for Fast Window'), { target: { value: '10, 10, 20' } })
    fireEvent.click(within(fast).getByRole('button', { name: 'Add to Fast Window' }))
    expect(within(fast).getAllByRole('listitem').filter((li) => li.textContent === '10')).toHaveLength(1)
    expect(screen.getByTestId('grid-count')).toHaveTextContent('1 parameter tuned, 2 combinations')
  })
  it('rejects non numbers, zero, negative windows and decimal commas with a message', () => {
    const onChange = vi.fn()
    render(<GridEditor value="{}" onChange={onChange} params={['fast']} defaults={{ fast: [10] }} />)
    const box = screen.getByLabelText('Add a value for Fast Window')
    for (const bad of ['abc', '0', '-3', '10, 0,5']) {
      fireEvent.change(box, { target: { value: bad } })
      fireEvent.click(screen.getByRole('button', { name: 'Add to Fast Window' }))
      expect(screen.getByTestId('grid-error-fast')).toBeInTheDocument()
    }
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.change(box, { target: { value: '15' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add to Fast Window' }))
    expect(onChange).toHaveBeenCalledWith('{"fast":[15]}')
  })
  it('warns above the backend cap', () => {
    const list = Array.from({ length: 50 }, (_, i) => i + 1)
    render(<GridEditor value={JSON.stringify({ fast: list, slow: list })} onChange={() => undefined} params={['fast', 'slow']} />)
    expect(screen.getByTestId('grid-too-big')).toHaveTextContent('2,500')
  })
  it('resets the grid when the strategy changes', async () => {
    render(<BacktestView />)
    await screen.findByRole('form', { name: 'Backtest settings' })
    fireEvent.change(screen.getByLabelText('Mode'), { target: { value: 'cpcv' } })
    const fast = screen.getByTestId('grid-row-fast')
    fireEvent.change(within(fast).getByLabelText('Add a value for Fast Window'), { target: { value: '10' } })
    fireEvent.click(within(fast).getByRole('button', { name: 'Add to Fast Window' }))
    expect(screen.getByTestId('grid-count')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Strategy'), { target: { value: STRATEGIES[1].name } })
    expect(screen.queryByTestId('grid-count')).toBeNull()
  })
})
