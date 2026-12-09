import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'

const mocks = vi.hoisted(() => ({
  react: vi.fn(() => Promise.resolve()),
  relayout: vi.fn(() => Promise.resolve()),
  purge: vi.fn(),
  downloadImage: vi.fn(() => Promise.resolve('')),
  resize: vi.fn(),
}))
vi.mock('plotly.js-dist-min', () => {
  const api = { relayout: mocks.relayout, react: mocks.react, purge: mocks.purge, downloadImage: mocks.downloadImage, Plots: { resize: mocks.resize } }
  return { default: api, ...api }
})

import DistributionView from '../../src/views/distribution'
import { useResultStore } from '../../src/state/resultStore'
import { histCdf, histQuantile, histTailMean, targetStopProbs, varCvar } from '../../src/charts/distribution/histMath'
import { confidenceFromPrice, distributionCsv, distributionFigure } from '../../src/charts/distribution/DistributionChart'
import { makeSim } from '../compare/fixtures'

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockClear())
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => null) as unknown as HTMLCanvasElement['getContext'])
  useResultStore.setState({ lastSim: null })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const H = { bin_edges: [0, 10, 20], counts: [50, 50] }

describe('histogram maths (hand-computed)', () => {
  it('cdf and quantile', () => {
    expect(histCdf(H, 5)).toBeCloseTo(0.25)
    expect(histCdf(H, 10)).toBeCloseTo(0.5)
    expect(histCdf(H, -1)).toBe(0)
    expect(histCdf(H, 99)).toBe(1)
    expect(histQuantile(H, 0.1)).toBeCloseTo(2)
    expect(histQuantile(H, 0.75)).toBeCloseTo(15)
  })
  it('VaR90 / CVaR90 with S0=10', () => {
    // p=0.1 -> quantile 2 (10 of 100 mass in [0,2], mean 1)
    expect(histTailMean(H, 0.1)).toBeCloseTo(1)
    const v = varCvar(H, 0.9, 10)
    expect(v.varPrice).toBeCloseTo(2)
    expect(v.cvarPrice).toBeCloseTo(1)
    expect(v.varLoss).toBeCloseTo(0.8)
    expect(v.cvarLoss).toBeCloseTo(0.9)
  })
  it('CVaR spanning bins: p=0.75 -> mean of [0,15] mass', () => {
    // 50 mass mean 5 + 25 mass (10..15) mean 12.5 => (250 + 312.5)/75 = 7.5
    expect(histTailMean(H, 0.75)).toBeCloseTo(7.5)
  })
  it('target / stop probabilities', () => {
    const p = targetStopProbs(H, 15, 5)
    expect(p.pAbove).toBeCloseTo(0.25)
    expect(p.pBelow).toBeCloseTo(0.25)
    expect(targetStopProbs(H, null, null)).toEqual({ pAbove: null, pBelow: null })
  })
  it('dragged price maps back to a clamped confidence', () => {
    expect(confidenceFromPrice(H, 2)).toBeCloseTo(0.9)
    expect(confidenceFromPrice(H, 15)).toBe(0.8)
    expect(confidenceFromPrice(H, 0.01)).toBeLessThanOrEqual(0.999)
  })
})

describe('figure + csv', () => {
  it('has bars, KDE, S0/VaR/CVaR shapes, VaR editable', () => {
    const f = distributionFigure({ hist: H, kde: { x: [0, 20], y: [0.01, 0.01] }, S0: 10, varPrice: 2, cvarPrice: 1, confidence: 0.9 })!
    expect(f.data.map((d) => d.type)).toEqual(['bar', 'scatter'])
    expect(f.layout.shapes).toHaveLength(3)
    expect(f.layout.shapes[1].editable).toBe(true)
    expect(f.layout.shapes[1].x0).toBe(2)
  })
  it('csv', () => {
    const lines = distributionCsv(H).trim().split('\n')
    expect(lines[0]).toBe('bin_lo,bin_hi,count,density')
    expect(lines[1]).toBe('0,10,50,0.05')
  })
})

describe('DistributionView', () => {
  it('empty state links to simulate', () => {
    render(<DistributionView />)
    expect(screen.getByTestId('empty-state')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Go to Simulate'))
    expect(location.hash).toBe('#/simulate')
  })

  it('renders chart, VaR cards and API reference agreement at 95%', () => {
    // S0=100, hist 4 bins width 10, counts 100/400/400/100: p=0.05 -> 80 + 10*(50/100)=85 => loss 0.15
    useResultStore.setState({ lastSim: makeSim({ stats: { ...makeSim().stats, var95: 0.15, cvar95: 0.1999 } }) })
    render(<DistributionView />)
    expect(mocks.react).toHaveBeenCalled()
    expect(screen.getAllByLabelText('Export PNG').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByLabelText('Export CSV').length).toBeGreaterThanOrEqual(1)
    const cards = screen.getAllByTestId('metric-card').map((c) => c.textContent)
    expect(cards).toHaveLength(2)
    expect(cards[0]).toContain('Value at risk (95%)')
    expect(cards[0]).toContain('15.0%')
    expect(screen.getByTestId('hist-note').textContent).toContain('$85.00')
    expect(screen.getByTestId('api-reference').textContent).toContain('API exact')
    expect(screen.getByTestId('agree').textContent).toContain('agrees within half a bin')
    expect(screen.getByTestId('agree')).toHaveAttribute('title', expect.stringContaining('half a bin width'))
    expect(screen.getByTestId('hist-note').textContent).toContain('Histogram estimate')
  })

  it('flags a disagreement beyond bin width and a non-API confidence', () => {
    useResultStore.setState({ lastSim: makeSim({ stats: { ...makeSim().stats, var95: 0.5 } }) })
    render(<DistributionView />)
    expect(screen.getByTestId('agree').textContent).toContain('differs')
    fireEvent.change(screen.getByRole('slider', { name: 'Confidence level' }), { target: { value: '97.5' } })
    expect(screen.getByTestId('conf-readout').textContent).toBe('97.5%')
    expect(screen.getByTestId('api-reference').textContent).toContain('only at 95% and 99%')
  })

  it('probability calculator and API touch probabilities', () => {
    useResultStore.setState({
      lastSim: makeSim({
        request: { data: { symbol: 'SPY' }, target: 110, stop: 90 },
        stats: { ...makeSim().stats, p_touch_target: 0.31, p_touch_stop: 0.27 },
      }),
    })
    render(<DistributionView />)
    fireEvent.change(screen.getByLabelText('Target price'), { target: { value: '110' } })
    fireEvent.change(screen.getByLabelText('Stop price'), { target: { value: '90' } })
    // hist: P(S>=110)=200/1000=20%, P(S<=90)=100/1000=10%... counts 100,400,400,100 -> 10%
    expect(screen.getByTestId('p-target').textContent).toContain('10.0%')
    expect(screen.getByTestId('p-stop').textContent).toContain('10.0%')
    expect(screen.getByTestId('p-target')).toHaveAttribute('title', expect.stringContaining('estimated from the histogram'))
    expect(screen.getByTestId('p-stop')).toHaveAttribute('title', expect.stringContaining('estimated from the histogram'))
    expect(screen.getByTestId('api-touch').textContent).toContain('31.0%')
    expect(screen.getByTestId('api-touch').textContent).toContain('27.0%')
  })

  it('shows API warnings', () => {
    useResultStore.setState({ lastSim: makeSim({ warnings: ['thin tails'] }) })
    render(<DistributionView />)
    expect(screen.getByText('thin tails')).toBeInTheDocument()
  })
})

describe('slider performance path', () => {
  it('slider moves relayout the shapes only, not a full react()', async () => {
    useResultStore.setState({ lastSim: makeSim() })
    render(<DistributionView />)
    const reactCalls = mocks.react.mock.calls.length
    fireEvent.change(screen.getByRole('slider', { name: 'Confidence level' }), { target: { value: '92' } })
    await new Promise((r) => setTimeout(r, 50))
    expect(mocks.react.mock.calls.length).toBe(reactCalls)
    expect(mocks.relayout).toHaveBeenCalled()
    const arg = (mocks.relayout.mock.calls.at(-1) as unknown as [unknown, { shapes: unknown[] }])[1]
    expect(arg.shapes).toHaveLength(3)
  })
})

describe('density heatmap in the view', () => {
  it('renders a 2D heatmap card computed from the display paths, with tooltips on every metric tile', () => {
    window.location.hash = '#/distribution'
    useResultStore.setState({ lastSim: makeSim() })
    render(<DistributionView />)
    expect(screen.getByRole('region', { name: 'Density across horizons' })).toBeInTheDocument()
    expect(screen.getByTestId('panel-density-heatmap')).toBeInTheDocument()
    expect(screen.getByTestId('density-heatmap')).toBeInTheDocument()
    expect(screen.queryByTestId('panel-density-surface')).toBeNull()
    expect(screen.queryByRole('radio', { name: /3D/ })).toBeNull()
    expect(screen.getByRole('img', { name: /Return density by horizon: 2 simulated paths/ })).toBeInTheDocument()
    for (const tile of screen.getAllByTestId('metric-card')) {
      expect(tile.querySelector('button[aria-label^="About "]')).not.toBeNull()
    }
  })

  it('draws the heatmap, never a 3D trace', async () => {
    useResultStore.setState({ lastSim: makeSim() })
    render(<DistributionView />)
    await screen.findByTestId('density-heatmap')
    const types = mocks.react.mock.calls.flatMap((c) => ((c as unknown as [unknown, { type: string }[]])[1] ?? []).map((d) => d.type))
    expect(types).toContain('heatmap')
    expect(types.some((t) => /3d|surface/.test(t))).toBe(false)
  })
})
