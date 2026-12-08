import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'

const mocks = vi.hoisted(() => ({
  react: vi.fn(() => Promise.resolve()),
  purge: vi.fn(),
}))
vi.mock('plotly.js-dist-min', () => {
  const a = { react: mocks.react, purge: mocks.purge, restyle: vi.fn(), downloadImage: vi.fn(), Plots: { resize: vi.fn() } }
  return { default: a, ...a }
})

import { ApiError, api } from '../../src/api/client'
import BacktestView from '../../src/views/backtest'
import Results, { FoldsTable, MetricGrid, StressTable } from '../../src/views/backtest/Results'
import { PboGauge } from '../../src/charts/backtest/BacktestCharts'
import { buildRequest, initialForm, parseModes, parseStrategies } from '../../src/views/backtest/formModel'
import { MODES, SCENARIOS, STRATEGIES, cpcvResult, makeFolds, makeResult, mcResult, permutationResult, stressResult } from './fixtures'
import type { BacktestResult } from '../../src/api/client'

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

async function ready() {
  render(<BacktestView />)
  await screen.findByRole('form', { name: 'Backtest settings' })
}
const run = () => fireEvent.click(screen.getByRole('button', { name: 'Run backtest' }))

describe('form generation', () => {
  it('generates strategy params, mode params and costs from the catalogue', async () => {
    await ready()
    expect(screen.getByLabelText('Fast Window')).toHaveValue(50)
    expect(screen.getByLabelText('Slow Window')).toHaveValue(200)
    expect(screen.getByLabelText('Training Bars')).toHaveValue(504)
    expect(screen.getByLabelText('Window Scheme')).toHaveValue('rolling')
    expect(screen.getByTestId('grid-editor')).toBeInTheDocument() // the parameter grid is a structured editor, not a JSON box
    expect(within(screen.getByTestId('grid-row-fast')).getByText('Uses default')).toBeInTheDocument()
    expect(screen.getByLabelText('Notional (account size)')).toHaveValue(100000)
    expect(screen.getByText(/depends on notional versus the asset/)).toBeInTheDocument()
    expect(screen.getByText(/Window sizes are in rows/)).toBeInTheDocument()
  })
  it('switching strategy regenerates params; string params are selects', async () => {
    await ready()
    fireEvent.change(screen.getByLabelText('Strategy'), { target: { value: 'bollinger' } })
    expect(screen.queryByLabelText('Fast Window')).toBeNull()
    expect(screen.getByLabelText('Period')).toHaveValue(20)
    const sel = screen.getByLabelText('Band Mode', { selector: 'select' })
    expect(within(sel).getAllByRole('option').map((o) => o.textContent)).toEqual(['Breakout', 'Reversion'])
  })
  it('allow short is disabled with a tooltip unless uses_short', async () => {
    await ready()
    const box = screen.getByLabelText('Allow short')
    expect(box).toBeDisabled()
    expect(box.closest('[title]')).toHaveAttribute('title', expect.stringMatching(/never goes short/))
    fireEvent.change(screen.getByLabelText('Strategy'), { target: { value: 'rsi_mr' } })
    expect(screen.getByLabelText('Allow short')).toBeEnabled()
  })
  it('mode change regenerates mode params; stress lists scenarios; split shows the warning', async () => {
    await ready()
    fireEvent.change(screen.getByLabelText('Mode'), { target: { value: 'stress' } })
    expect(screen.getByLabelText(/COVID 19 crash/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Mode'), { target: { value: 'split' } })
    expect(screen.getByTestId('split-warning')).toHaveTextContent(/Least trustworthy/)
    expect(screen.getByLabelText('Training Fraction')).toHaveValue(0.7)
  })
})

describe('pickers and help', () => {
  it('strategy cards select the strategy, with a short line on the card and the full explanation in an info tip', async () => {
    await ready()
    const cards = screen.getByRole('radiogroup', { name: 'Strategy cards' })
    expect(within(cards).getAllByRole('radio')).toHaveLength(4)
    expect(within(cards).getByRole('radio', { name: /Moving Average Crossover/ })).toHaveAttribute('aria-checked', 'true')
    expect(cards).toHaveTextContent('Fast above slow')
    expect(within(cards).getByRole('button', { name: 'About Moving Average Crossover' })).toBeInTheDocument()
    expect(screen.getByText(/Long when the fast moving average is above the slow one/)).toBeInTheDocument() // the info tip text
    fireEvent.click(within(cards).getByRole('radio', { name: /Bollinger Bands/ }))
    expect(screen.getByLabelText('Strategy')).toHaveValue('bollinger')
    expect(screen.getByLabelText('Period')).toHaveValue(20)
  })
  it('mode cards are grouped, explained and drive the Mode select', async () => {
    await ready()
    const cards = screen.getByRole('radiogroup', { name: 'Validation mode cards' })
    expect(within(cards).getByText('Out of sample')).toBeInTheDocument()
    expect(within(cards).getByText('Simulated paths')).toBeInTheDocument()
    expect(within(cards).getByText('Significance')).toBeInTheDocument()
    expect(screen.getByText('Judge the strategy only on data it was never tuned on.')).toBeInTheDocument() // the group info tip
    fireEvent.click(within(cards).getByRole('radio', { name: /Monte Carlo Paths/ }))
    expect(screen.getByLabelText('Mode')).toHaveValue('mc_paths')
    expect(screen.getByLabelText('Number of Paths')).toHaveValue(200)
  })
  it('costs and sizing are collapsible and closed by default', async () => {
    await ready()
    expect(screen.getByTestId('costs-section')).not.toHaveAttribute('open')
    expect(screen.getByTestId('sizing-section')).not.toHaveAttribute('open')
    expect(screen.getByTestId('costs-section')).toHaveTextContent('1 basis points commission')
  })
  it('shows 4 headline cards with tooltips, and every metric in the table with its meaning', () => {
    render(<Results r={makeResult()} />)
    const tiles = within(screen.getByTestId('metric-grid')).getAllByTestId('metric-card')
    expect(tiles).toHaveLength(4)
    for (const [t, label] of tiles.map((t, i) => [t, ['Compound Annual Growth Rate', 'Maximum Drawdown', 'Sharpe', 'Probability of Backtest Overfitting'][i]] as const)) expect(t.textContent).toContain(label)
    for (const t of tiles) expect(within(t).getByRole('button', { name: /About|More information/ })).toBeInTheDocument()
    const table = screen.getByTestId('metrics-table')
    for (const [label, text] of [
      ['Sharpe', /per unit of risk/], ['PSR', /chance that the true Sharpe/], ['DSR', /how many variations were tried/],
      ['MinTRL (bars)', /how many bars of history/], ['PBO', /bottom half out of sample/], ['Max drawdown', /deepest fall from a peak to a trough/], ['Turnover', /traded per year/],
    ] as const) {
      expect(within(table).getAllByText(text).length, label).toBeGreaterThanOrEqual(1)
    }
    expect(within(table).getAllByRole('row').length).toBeGreaterThanOrEqual(29)
  })
})

describe('equity fan', () => {
  it('mc_paths shows the 2D equity fan card with no 3D toggle or WebGL note', () => {
    render(<Results r={mcResult()} />)
    const card = screen.getByTestId('sec-bands')
    expect(within(card).queryByRole('radio', { name: /3D/ })).toBeNull()
    expect(card).not.toHaveTextContent('Needs WebGL')
    expect(within(card).getByRole('img', { name: /Equity fan over 3 bars/ })).toBeInTheDocument()
  })
  it('runs without bands show no equity fan card at all', () => {
    render(<Results r={makeResult()} />)
    expect(screen.queryByTestId('sec-bands')).toBeNull()
  })
})

describe('states', () => {
  it('shows a skeleton then the empty state', async () => {
    render(<BacktestView />)
    expect(screen.getByTestId('skeleton')).toBeInTheDocument()
    await screen.findByTestId('empty-state')
    expect(screen.getByText(/No backtest yet/)).toBeInTheDocument()
  })
  it('catalogue error shows the API detail', async () => {
    vi.spyOn(api, 'backtestStrategies').mockRejectedValue(new ApiError(500, 'boom detail'))
    render(<BacktestView />)
    expect(await screen.findByText('boom detail')).toBeInTheDocument()
  })
  it('422 detail is displayed verbatim', async () => {
    vi.spyOn(api, 'backtest').mockRejectedValue(new ApiError(422, "mode_params for 'cpcv': C(n_groups, n_test_groups) > 500 splits"))
    await ready()
    run()
    expect(await screen.findByText(/C\(n_groups, n_test_groups\) > 500 splits/)).toBeInTheDocument()
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })
  it('a catalogue failure is one friendly message with Retry, not a red page', async () => {
    vi.spyOn(api, 'backtestStrategies').mockRejectedValue(new ApiError(404, 'Request failed (404)'))
    render(<BacktestView />)
    const note = await screen.findByTestId('catalogue-error')
    expect(note).toHaveTextContent('Check that the backend is running')
    expect(screen.queryByTestId('error-state')).toBeNull()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })
  it('a cancelled run shows Cancelled, not an error', async () => {
    vi.spyOn(api, 'backtest').mockRejectedValue(new ApiError(409, 'cancelled'))
    await ready()
    run()
    expect(await screen.findByTestId('cancelled')).toHaveTextContent('Cancelled')
    expect(screen.queryByTestId('error-state')).toBeNull()
  })
  it('form validation blocks the request', async () => {
    const spy = vi.spyOn(api, 'backtest')
    await ready()
    fireEvent.change(screen.getByLabelText('Symbol'), { target: { value: '' } })
    run()
    expect(await screen.findByText(/Symbol is required/)).toBeInTheDocument()
    expect(spy).not.toHaveBeenCalled()
  })
  it('runs and renders results', async () => {
    const spy = vi.spyOn(api, 'backtest').mockResolvedValue(makeResult())
    await ready()
    run()
    await screen.findByTestId('bt-results')
    expect(spy).toHaveBeenCalledOnce()
    const sent = spy.mock.calls[0][0] as unknown as Record<string, unknown>
    expect(sent.strategy).toBe('sma_cross')
    expect(screen.getByTestId('headline-period')).toHaveTextContent(/Out of sample folds joined end to end/)
  })
})

describe('Wave 9 form', () => {
  it('submits the default request unchanged with Advanced closed', async () => {
    const spy = vi.spyOn(api, 'backtest').mockResolvedValue(makeResult())
    await ready()
    expect(screen.getByRole('button', { name: /Advanced/ })).toHaveAttribute('aria-expanded', 'false')
    run()
    await screen.findByTestId('bt-results')
    const strategies = parseStrategies(STRATEGIES)
    const modes = parseModes(MODES)
    const expected = buildRequest(initialForm(strategies, modes), strategies, modes).req
    expect(expected).not.toBeNull()
    expect(spy.mock.calls[0][0]).toEqual(expected)
  })
  it('keeps dates, sizing, costs and seed in the DOM while Advanced is closed', async () => {
    await ready()
    for (const l of ['Start', 'End', 'Seed', 'Benchmark']) expect(screen.getByLabelText(l)).toBeInTheDocument()
    expect(screen.getByTestId('sizing-section')).toBeInTheDocument()
  })
  it('strategy cards stay keyboard-accessible radios', async () => {
    await ready()
    const card = screen.getByTestId('strategy-card-sma_cross')
    expect(card).toHaveAttribute('role', 'radio')
    fireEvent.keyDown(card, { key: 'ArrowRight' })
    expect(screen.getByLabelText('Strategy')).not.toHaveValue('sma_cross')
  })
  it('results expose named sections for the page rail', () => {
    render(<Results r={makeResult()} />)
    for (const id of ['warnings', 'metrics', 'performance']) expect(document.getElementById(id), id).not.toBeNull()
  })
})

describe('results', () => {
  it('walk-forward: all metric groups, benchmark toggle, charts drawn', () => {
    render(<Results r={makeResult()} />)
    expect(within(screen.getByTestId('metric-grid')).getAllByTestId('metric-card')).toHaveLength(4)
    expect(screen.getByText('Show benchmark equity')).toBeInTheDocument()
    expect(mocks.react).toHaveBeenCalled()
    // no CV or MC panels for a plain run
    expect(screen.queryByTestId('sec-pbo')).toBeNull()
    expect(screen.queryByTestId('sec-dist')).toBeNull()
  })
  it('cpcv: label, PBO gauge zone, logit histogram, DSR dash with the warning, null net returns', () => {
    render(<Results r={cpcvResult()} />)
    expect(screen.getByTestId('headline-period')).toHaveTextContent('Path 0 of Combinatorial Purged Cross Validation (one of 5 paths)')
    expect(screen.getByTestId('pbo-zone')).toHaveTextContent('Probability of Backtest Overfitting 0.62: Likely overfit')
    expect(screen.getByTestId('bt-pbo-hist')).toBeInTheDocument()
    expect(screen.getByTestId('sharpe-dist-title')).toHaveTextContent('Cross validation path Sharpes')
    expect(screen.getByTestId('dsr-note')).toHaveTextContent('Deflated Sharpe unavailable: only 1 trial logged.')
    const dsr = within(screen.getByTestId('metrics-table')).getByText('Deflated Sharpe Ratio').closest('tr')!
    expect(dsr).toHaveTextContent('Not available')
    // folds: net_return null reads Not available
    const rows = within(screen.getByRole('table', { name: 'Folds' })).getAllByRole('row')
    expect(rows[1]).toHaveTextContent('Not available')
    // warnings are listed
    expect(screen.getByText(/only 1 trial logged/, { selector: 'li' })).toBeInTheDocument()
  })
  it('permutation: title, observed Sharpe and p-value', () => {
    render(<Results r={permutationResult()} />)
    expect(screen.getByTestId('sharpe-dist-title')).toHaveTextContent('Null distribution (shuffled)')
    expect(screen.getByTestId('perm-summary')).toHaveTextContent('Observed Sharpe 0.80; p value 0.034')
  })
  it('mc_paths: bands, ruin probability and drawdown quantiles', () => {
    render(<Results r={mcResult()} />)
    expect(screen.getByTestId('sharpe-dist-title')).toHaveTextContent('Synthetic path Sharpes')
    expect(screen.getByTestId('bt-bands')).toBeInTheDocument()
    const risk = screen.getByTestId('mc-risk')
    expect(risk).toHaveTextContent('7.0%')
    expect(risk).toHaveTextContent('−45.0%')
  })
  it('stress: table with missing values read Not available', () => {
    render(<Results r={stressResult()} />)
    const t = screen.getByRole('table', { name: 'Stress windows' })
    expect(t).toHaveTextContent('Covid 2020')
    expect(t).toHaveTextContent('−12.0%')
    expect(within(t).getAllByText('Not available').length).toBeGreaterThanOrEqual(3)
  })
  it('split result shows the least-trustworthy warning', () => {
    render(<Results r={makeResult({ mode: 'split' })} />)
    expect(screen.getByTestId('split-result-warning')).toHaveTextContent(/Least trustworthy/)
    expect(screen.getByTestId('headline-period')).toHaveTextContent(/Test segment/)
  })
  it('sample data is labelled', () => {
    const r = makeResult()
    render(<Results r={{ ...r, data: { ...r.data, is_sample: true } } as BacktestResult} />)
    expect(screen.getByTestId('sample-banner')).toHaveTextContent('SAMPLE')
  })
})

describe('metrics with nulls', () => {
  it('reads Not available for every undefined metric', () => {
    const base = makeResult()
    const nulls = Object.fromEntries(Object.entries(base.metrics).map(([k, v]) => [k, typeof v === 'number' && ['n_trades', 'n_obs', 'n_trials'].includes(k) ? v : null]))
    render(<Results r={makeResult({ metrics: nulls as BacktestResult['metrics'] })} />)
    const dashes = within(screen.getByTestId('metrics-table')).getAllByRole('row').filter((c) => c.textContent?.includes('Not available'))
    expect(dashes.length).toBeGreaterThanOrEqual(20)
    expect(screen.getByTestId('dsr-note')).toHaveTextContent(/undefined/)
  })
  it('MinTRL compares to n_obs', () => {
    render(<MetricGrid r={makeResult()} />)
    expect(screen.getByTestId('mintrl-note')).toBeInTheDocument()
    expect(screen.getByTestId('mintrl-note')).toHaveTextContent('long enough')
    cleanup()
    const r = makeResult()
    render(<MetricGrid r={{ ...r, metrics: { ...r.metrics, min_track_record_length: 5000 } }} />)
    expect(screen.getByTestId('mintrl-note')).toHaveTextContent('too short')
  })
  it('explains the three n_trials', () => {
    render(<MetricGrid r={makeResult()} />)
    expect(screen.getByTestId('ntrials-explain').querySelectorAll('li')).toHaveLength(3)
    render(<Results r={makeResult()} />)
    expect(within(screen.getByTestId('metrics-table')).getByText('Number of Trials Logged').closest('tr')).toHaveTextContent(/three meanings/)
  })
})

describe('PBO gauge and tables', () => {
  it.each([[0.1, 'Low'], [0.35, 'Moderate'], [0.8, 'Likely overfit']])('zone for %s', (v, label) => {
    render(<PboGauge pbo={v} />)
    expect(screen.getByTestId('pbo-zone')).toHaveTextContent(label)
    expect(screen.getByLabelText('Overfitting zones')).toHaveTextContent('Moderate (0.2 to 0.5)')
  })
  it('null Probability of Backtest Overfitting reads Not available', () => {
    render(<PboGauge pbo={null} />)
    expect(screen.getByTestId('pbo-zone')).toHaveTextContent('Probability of Backtest Overfitting: Not available')
  })
  it('virtualises 500 CPCV folds', () => {
    render(<FoldsTable folds={makeFolds(500)} />)
    const table = screen.getByRole('table', { name: 'Folds' })
    expect(table).toHaveAttribute('aria-rowcount', '501')
    const rows = within(table).getAllByRole('row')
    expect(rows.length).toBeLessThan(40)
    const scroller = screen.getByTestId('folds-scroll')
    scroller.scrollTop = 40 * 300
    fireEvent.scroll(scroller)
    expect(within(table).getAllByRole('row').some((r) => r.getAttribute('aria-rowindex') === '302')).toBe(true)
  })
  it('draws train segments and the test range on the mini timeline', () => {
    render(<FoldsTable folds={makeFolds(2)} />)
    const svg = screen.getAllByTestId('mini-timeline')[0]
    expect(svg.querySelectorAll('rect[data-kind="train"]')).toHaveLength(2)
    expect(svg.querySelectorAll('rect[data-kind="test"]')).toHaveLength(1)
  })
  it('empty folds and stress', () => {
    render(<><FoldsTable folds={[]} /><StressTable rows={[]} /></>)
    expect(screen.getByText('No folds for this mode.')).toBeInTheDocument()
    expect(screen.getByText(/No stress windows/)).toBeInTheDocument()
  })
})
