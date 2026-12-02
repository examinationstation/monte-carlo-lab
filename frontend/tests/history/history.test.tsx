import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { api, ApiError } from '../../src/api/client'
import HistoryView, { MAX_DIFF, PAGE_SIZE, POLL_MS } from '../../src/views/history/index'
import { BACKTEST_RESULT, CANCELLED_BODY, DIFF, EMPTY_DIFF, FORECAST_RESULT, RUNNING_BODY, RUNS, SIM_RESULT, SIM_RESULT_SAMPLE } from './fixtures'

let runsSpy: ReturnType<typeof vi.spyOn>
let runSpy: ReturnType<typeof vi.spyOn>
let diffSpy: ReturnType<typeof vi.spyOn>
let cancelSpy: ReturnType<typeof vi.spyOn>
let clicked: HTMLAnchorElement[]

beforeEach(() => {
  runsSpy = vi.spyOn(api, 'runs').mockResolvedValue(RUNS)
  runSpy = vi.spyOn(api, 'run').mockResolvedValue(SIM_RESULT)
  diffSpy = vi.spyOn(api, 'runDiff').mockResolvedValue(DIFF)
  cancelSpy = vi.spyOn(api, 'cancelRun').mockResolvedValue({ run_id: 'r-fc', status: 'running', cancelled: true })
  clicked = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push(this)
  })
  URL.createObjectURL = vi.fn(() => 'blob:fixture')
  URL.revokeObjectURL = vi.fn()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const rowFor = (text: string) => {
  const row = screen.getAllByTestId('run-row').find((r) => r.textContent?.includes(text))
  if (!row) throw new Error(`no row containing ${text}`)
  return row
}

describe('run table', () => {
  test('renders one row per run, with status text and a separate Cancelled badge', async () => {
    render(<HistoryView />)
    expect(await screen.findByRole('table', { name: 'Saved runs' })).toBeInTheDocument()
    expect(screen.getAllByTestId('run-row')).toHaveLength(RUNS.length)

    const badges = screen.getAllByTestId('status-badge').map((b) => [b.textContent, b.getAttribute('data-status')])
    expect(badges).toContainEqual(['Done', 'done'])
    expect(badges).toContainEqual(['Running', 'running'])
    expect(badges).toContainEqual(['Cancelled', 'cancelled'])
    expect(badges).toContainEqual(['Error', 'error'])
    expect(badges).toContainEqual(['Queued', 'queued'])
  })

  test('shows kind, symbol, method, runtime and label', async () => {
    render(<HistoryView />)
    await screen.findByRole('table')
    const row = rowFor('baseline')
    expect(within(row).getByText('Simulation')).toBeInTheDocument()
    expect(within(row).getByText('SPY')).toBeInTheDocument()
    expect(within(row).getByText('Geometric Brownian Motion')).toBeInTheDocument()
    expect(within(row).getByText('1.2 seconds')).toBeInTheDocument()
  })

  test('empty state when there are no saved runs', async () => {
    runsSpy.mockResolvedValue([])
    render(<HistoryView />)
    expect(await screen.findByText('No saved runs yet')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  test('error state shows the API detail verbatim', async () => {
    runsSpy.mockRejectedValue(new ApiError(500, 'database is locked'))
    render(<HistoryView />)
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('database is locked')).toBeInTheDocument()
  })

  test('loading skeleton shows before the list arrives', () => {
    runsSpy.mockReturnValue(new Promise(() => {}))
    render(<HistoryView />)
    expect(screen.getByRole('status', { name: 'Loading runs' })).toBeInTheDocument()
  })
})

describe('filters', () => {
  test('kind filter reloads with that kind', async () => {
    render(<HistoryView />)
    await screen.findByRole('table')
    fireEvent.change(screen.getByLabelText('Kind'), { target: { value: 'backtest' } })
    expect(runsSpy).toHaveBeenLastCalledWith({ kind: 'backtest', limit: 100 })
  })

  test('symbol search filters the rows', async () => {
    render(<HistoryView />)
    await screen.findByRole('table')
    fireEvent.change(screen.getByLabelText('Search symbol'), { target: { value: 'spy' } })
    expect(screen.getAllByTestId('run-row')).toHaveLength(2)
  })

  test('a filter with no matches shows its own empty state', async () => {
    render(<HistoryView />)
    await screen.findByRole('table')
    fireEvent.change(screen.getByLabelText('Search symbol'), { target: { value: 'zzz' } })
    expect(screen.getByText('No runs match this filter')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getAllByTestId('run-row')).toHaveLength(RUNS.length)
  })
})

describe('run detail', () => {
  test('a finished simulate run shows the key fields and the raw JSON', async () => {
    render(<HistoryView />)
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('button', { name: 'Open baseline' }))

    const summary = await screen.findByTestId('run-summary')
    expect(within(summary).getByText('Engine')).toBeInTheDocument()
    expect(within(summary).getByText('Geometric Brownian Motion')).toBeInTheDocument()
    expect(within(summary).getByText('10000')).toBeInTheDocument()
    expect(within(summary).getByText('30')).toBeInTheDocument()
    expect(within(summary).getByText('0.1200')).toBeInTheDocument()
    expect(runSpy).toHaveBeenCalledWith('r-sim')
    expect(screen.getByTestId('raw-json').textContent).toContain('"engine": "gbm"')
  })

  test('a SAMPLE result shows a text SAMPLE badge in the detail panel', async () => {
    runSpy.mockResolvedValue(SIM_RESULT_SAMPLE)
    render(<HistoryView />)
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('button', { name: 'Open baseline' }))
    const badge = await screen.findByTestId('sample-badge')
    expect(badge).toHaveTextContent('SAMPLE')
  })

  test('a real-data result shows no SAMPLE badge', async () => {
    render(<HistoryView />)
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('button', { name: 'Open baseline' }))
    await screen.findByTestId('run-summary')
    expect(screen.queryByTestId('sample-badge')).not.toBeInTheDocument()
  })

  test('forecast summary lists the top 3 models by CRPS, skipping nulls', async () => {
    runSpy.mockResolvedValue(FORECAST_RESULT)
    render(<HistoryView />)
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('button', { name: 'Open r-fc' }))
    const summary = await screen.findByTestId('run-summary')
    const labels = within(summary).getAllByText(/^\d\. /).map((el) => el.textContent)
    expect(labels).toEqual(['1. Ensemble', '2. Random Walk', '3. GARCH Volatility'])
    expect(within(summary).queryByText(/lstm/i)).not.toBeInTheDocument()
    expect(within(summary).queryByText(/drift/i)).not.toBeInTheDocument()
  })

  test('backtest summary shows mode, strategy, sharpe, DSR and PBO', async () => {
    runSpy.mockResolvedValue(BACKTEST_RESULT)
    render(<HistoryView />)
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('button', { name: 'Open cancelled one' }))
    const summary = await screen.findByTestId('run-summary')
    expect(within(summary).getByText('Walk Forward')).toBeInTheDocument()
    expect(within(summary).getByText('Moving Average Crossover')).toBeInTheDocument()
    expect(within(summary).getByText('1.2345')).toBeInTheDocument()
    expect(within(summary).getByText('0.4000')).toBeInTheDocument()
    expect(within(summary).getByText('0.2500')).toBeInTheDocument()
  })

  test('a running run shows its status and message instead of a result', async () => {
    runSpy.mockResolvedValue({ ...RUNNING_BODY, message: 'fitting 3 of 10' })
    render(<HistoryView />)
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('button', { name: 'Open r-fc' }))
    const body = await screen.findByTestId('run-status-body')
    expect(within(body).getByText('Running')).toBeInTheDocument()
    expect(within(body).getByText('fitting 3 of 10')).toBeInTheDocument()
    expect(screen.queryByTestId('raw-json')).not.toBeInTheDocument()
  })

  test('a cancelled run shows "Cancelled", not an error', async () => {
    runSpy.mockResolvedValue(CANCELLED_BODY)
    render(<HistoryView />)
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('button', { name: 'Open cancelled one' }))
    const body = await screen.findByTestId('run-status-body')
    expect(within(body).getAllByText(/Cancelled/).length).toBeGreaterThan(0)
    expect(within(body).queryByText(/error/i)).not.toBeInTheDocument()
  })

  test('a failed detail request shows the error text', async () => {
    runSpy.mockRejectedValue(new ApiError(404, 'run missing not found'))
    render(<HistoryView />)
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('button', { name: 'Open baseline' }))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('run missing not found')).toBeInTheDocument()
  })

  test('Download JSON saves the stored result as a file', async () => {
    render(<HistoryView />)
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('button', { name: 'Open baseline' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Download JSON' }))
    expect(clicked).toHaveLength(1)
    expect(clicked[0].download).toBe('simulate-r-sim.json')
    expect(URL.createObjectURL).toHaveBeenCalled()
  })

  test('the raw JSON is capped for very large results', async () => {
    runSpy.mockResolvedValue({ ...SIM_RESULT, blob: 'x'.repeat(60_000) })
    render(<HistoryView />)
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('button', { name: 'Open baseline' }))
    const pre = await screen.findByTestId('raw-json')
    expect(pre.textContent!.length).toBe(50_000)
    expect(screen.getByText(/Showing the first/)).toBeInTheDocument()
  })
})

describe('diff selection', () => {
  test('at most two runs can be selected; the others are disabled', async () => {
    render(<HistoryView />)
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('checkbox', { name: /Select baseline/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Select cancelled one/ }))
    expect(screen.getByTestId('diff-count')).toHaveTextContent(`${MAX_DIFF} of ${MAX_DIFF} selected`)
    const third = screen.getByRole('checkbox', { name: 'Select r-fc for diff' })
    expect(third).toBeDisabled()
    // A selected box stays enabled so it can be unticked.
    expect(screen.getByRole('checkbox', { name: /Select baseline/ })).toBeEnabled()
  })

  test('comparing calls runDiff with the two ids and shows changes with a marker', async () => {
    render(<HistoryView />)
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('checkbox', { name: /Select baseline/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Select cancelled one/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Compare selected' }))

    const diff = await screen.findByTestId('run-diff')
    expect(diffSpy).toHaveBeenCalledWith('r-sim', 'r-bt')
    const table = within(diff).getAllByTestId('diff-table')
    expect(table).toHaveLength(2)
    expect(within(diff).getByText('Number of Paths')).toBeInTheDocument()
    expect(within(diff).getByText('10000')).toBeInTheDocument()
    expect(within(diff).getByText('5000')).toBeInTheDocument()
    expect(within(diff).getAllByText(/≠ differs/).length).toBeGreaterThan(0)
  })

  test('the compare button stays disabled until two runs are selected', async () => {
    render(<HistoryView />)
    await screen.findByRole('table')
    const compare = screen.getByRole('button', { name: 'Compare selected' })
    expect(compare).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox', { name: /Select baseline/ }))
    expect(compare).toBeDisabled()
  })

  test('a diff with no differences says so', async () => {
    diffSpy.mockResolvedValue(EMPTY_DIFF)
    render(<HistoryView />)
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('checkbox', { name: /Select baseline/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Select cancelled one/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Compare selected' }))
    expect(await screen.findByText('No differences in request or metrics.')).toBeInTheDocument()
  })

  test('a failed diff shows its error', async () => {
    diffSpy.mockRejectedValue(new ApiError(404, 'run absent not found'))
    render(<HistoryView />)
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('checkbox', { name: /Select baseline/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Select cancelled one/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Compare selected' }))
    expect(await screen.findByText('run absent not found')).toBeInTheDocument()
  })
})

describe('cancel', () => {
  test('Cancel appears only on running or queued rows and calls the API', async () => {
    render(<HistoryView />)
    await screen.findByRole('table')
    expect(screen.getByRole('button', { name: 'Cancel r-fc' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel r-q' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Cancel baseline/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Cancel cancelled one/ })).not.toBeInTheDocument()

    runsSpy.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel r-fc' }))
    await screen.findByRole('table')
    expect(cancelSpy).toHaveBeenCalledWith('r-fc')
    expect(runsSpy).toHaveBeenCalled()
  })

  test('a failed cancel shows the error', async () => {
    cancelSpy.mockRejectedValue(new ApiError(500, 'worker gone'))
    render(<HistoryView />)
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel r-fc' }))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('worker gone')).toBeInTheDocument()
  })
})

describe('polling', () => {
  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await act(async () => {
        await Promise.resolve()
      })
    }
  }

  test('refreshes every 5 s while a run is running or queued', async () => {
    vi.useFakeTimers()
    render(<HistoryView />)
    await flush()
    expect(runsSpy).toHaveBeenCalledTimes(1)

    await act(async () => {
      vi.advanceTimersByTime(POLL_MS)
    })
    await flush()
    expect(runsSpy).toHaveBeenCalledTimes(2)

    await act(async () => {
      vi.advanceTimersByTime(POLL_MS * 2)
    })
    await flush()
    expect(runsSpy).toHaveBeenCalledTimes(4)
  })

  test('does not poll when no run is active', async () => {
    vi.useFakeTimers()
    runsSpy.mockResolvedValue(RUNS.filter((r) => r.status === 'done' || r.status === 'error'))
    render(<HistoryView />)
    await flush()
    await act(async () => {
      vi.advanceTimersByTime(POLL_MS * 4)
    })
    await flush()
    expect(runsSpy).toHaveBeenCalledTimes(1)
  })
})

describe('paging', () => {
  test('shows one page of runs at a time, Show more reveals the rest, and filters reset the page', async () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ ...RUNS[0], run_id: `p-${i}`, label: `bulk ${i}`, symbol: i < 30 ? 'SPY' : 'QQQ' }))
    runsSpy.mockResolvedValue(many)
    render(<HistoryView />)
    await screen.findByRole('table')
    expect(PAGE_SIZE).toBeLessThanOrEqual(25)
    expect(screen.getAllByTestId('run-row')).toHaveLength(PAGE_SIZE)
    expect(screen.getByTestId('paging-info')).toHaveTextContent(`Showing ${PAGE_SIZE} of 60 runs`)
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    expect(screen.getAllByTestId('run-row')).toHaveLength(PAGE_SIZE * 2)
    for (let i = 0; i < 6 && screen.queryByRole('button', { name: 'Show more' }); i++) fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    expect(screen.getAllByTestId('run-row')).toHaveLength(60)
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Search symbol'), { target: { value: 'qqq' } })
    expect(screen.getAllByTestId('run-row')).toHaveLength(PAGE_SIZE)
    expect(screen.getByTestId('paging-info')).toHaveTextContent(`Showing ${PAGE_SIZE} of 30 runs`)
  })
})

describe('minimal wording', () => {
  test('column headers are one or two words and the filters are icons with accessible names', async () => {
    render(<HistoryView />)
    const table = await screen.findByRole('table', { name: 'Saved runs' })
    const heads = within(table).getAllByRole('columnheader').map((h) => h.textContent ?? '')
    expect(heads).toHaveLength(9)
    for (const h of heads) expect(h.trim().split(/\s+/).length).toBeLessThanOrEqual(2)
    expect(screen.getByLabelText('Kind')).toBeInTheDocument()
    expect(screen.getByLabelText('Search symbol')).toBeInTheDocument()
    expect(screen.queryByText('Narrow the list')).not.toBeInTheDocument()
    expect(screen.queryByText('Look through your saved runs and tick two to compare.')).not.toBeInTheDocument()
  })

  test('long run descriptions are cut in the cell and kept whole in its tooltip', async () => {
    const long = 'a very long description of this run that keeps going well past the cell width'
    runsSpy.mockResolvedValue([{ ...RUNS[0], run_id: 'long-1', label: long }])
    render(<HistoryView />)
    await screen.findByRole('table')
    const row = rowFor('very long')
    expect(within(row).getByTitle(long)).toBeInTheDocument()
    expect(row.textContent).not.toContain('keeps going well past')
  })

  test('relative times stay short: hours, days, months, years', async () => {
    const { fmtRelative } = await import('../../src/views/history/summary')
    const now = Date.parse('2026-12-02T12:00:00Z')
    expect(fmtRelative('2026-12-02T10:00:00Z', now)).toBe('2 hours ago')
    expect(fmtRelative('2026-11-27T12:00:00Z', now)).toBe('5 days ago')
    expect(fmtRelative('2026-08-02T12:00:00Z', now)).toBe('4 months ago')
    expect(fmtRelative('2024-12-02T12:00:00Z', now)).toBe('2 years ago')
  })
})

describe('audit A6-5 and A6-10', () => {
  test('ticked runs that a search hides are dropped from the selection', async () => {
    render(<HistoryView />)
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('checkbox', { name: /Select baseline/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Select cancelled one/ }))
    expect(screen.getByTestId('diff-count')).toHaveTextContent('2 of 2 selected')
    fireEvent.change(screen.getByLabelText('Search symbol'), { target: { value: 'ZZZZ' } })
    fireEvent.change(screen.getByLabelText('Search symbol'), { target: { value: 'SPY' } })
    expect(screen.getByTestId('diff-count')).toHaveTextContent('0 of 2 selected')
    expect(screen.getByRole('button', { name: 'Compare selected' })).toBeDisabled()
  })

  test('the search placeholder only promises what matching does', async () => {
    render(<HistoryView />)
    await screen.findByRole('table')
    expect(screen.getByLabelText('Search symbol')).not.toHaveAttribute('placeholder', expect.stringMatching(/Apple/))
  })
})
