import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'

const mocks = vi.hoisted(() => ({
  react: vi.fn(() => Promise.resolve()),
  restyle: vi.fn(() => Promise.resolve()),
  purge: vi.fn(),
  downloadImage: vi.fn(() => Promise.resolve('')),
  resize: vi.fn(),
}))

vi.mock('plotly.js-dist-min', () => {
  const api = { react: mocks.react, restyle: mocks.restyle, purge: mocks.purge, downloadImage: mocks.downloadImage, Plots: { resize: mocks.resize } }
  return { default: api, ...api }
})

import {
  VolFan, volFanCsv, RegimeChart, regimeCsv, regimeColor, readThemeTokens, stateSegment,
  AssetFans, assetFansCsv, CorrelationHeatmap, correlationCsv,
  DiagnosticsTable, annualise, diagnosticRows, PathFan, makeSampleFan, fanXRange,
  contrastRatio, readableOn, lerpColor,
} from '../src/charts'

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockClear())
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => null) as unknown as HTMLCanvasElement['getContext'])
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const calls = (): any[][] => mocks.react.mock.calls as any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const figData = (i = -1): any[] => (calls().at(i) as any)[1]

const dates = ['2024-01-02', '2024-01-03', '2024-01-04']
const vq = { p05: [0.1, 0.11, 0.12], p25: [0.15, 0.16, 0.17], p50: [0.2, 0.21, 0.22], p75: [0.25, 0.26, 0.27], p95: [0.3, 0.31, 0.32] }

describe('VolFan', () => {
  it('renders 5 scatter traces in percent with fills', () => {
    render(<VolFan futureDates={dates} varianceQuantiles={vq} />)
    const d = figData()
    expect(d).toHaveLength(5)
    expect(d.every((t) => t.type === 'scatter')).toBe(true)
    expect(d.find((t) => t.name === 'p50').y[0]).toBeCloseTo(20)
    expect(d.filter((t) => t.fill === 'tonexty')).toHaveLength(2)
    expect(screen.getByLabelText('Export PNG')).toBeInTheDocument()
  })
  it('empty state', () => {
    render(<VolFan futureDates={dates} varianceQuantiles={null} />)
    expect(screen.getByText(/No volatility paths/)).toBeInTheDocument()
    expect(mocks.react).not.toHaveBeenCalled()
  })
  it('csv', () => {
    const lines = volFanCsv(dates, vq).trim().split('\n')
    expect(lines[0]).toBe('date,p05_vol,p25_vol,p50_vol,p75_vol,p95_vol')
    expect(lines[1]).toBe('2024-01-02,0.1,0.15,0.2,0.25,0.3')
  })
})

const labels = ['bear', 'bull', 'crisis']
const regimeProps = {
  historyDates: ['d1', 'd2', 'd3', 'd4', 'd5'],
  historyClose: [10, 11, 12, 11, 9],
  historyStates: [1, 1, 0, 0, 2],
  labels,
  futureDates: dates,
  regimeShare: [[0.2, 0.3, 0.3], [0.7, 0.6, 0.6], [0.1, 0.1, 0.1]],
  transitionMatrix: [[0.9, 0.05, 0.05], [0.1, 0.8, 0.1], [0.3, 0.2, 0.5]],
}

describe('RegimeChart', () => {
  it('builds one price trace per state, one area per state and one heatmap', () => {
    render(<RegimeChart {...regimeProps} />)
    const d = figData()
    expect(d).toHaveLength(labels.length * 2 + 1)
    const price = d.filter((t) => t.type === 'scatter' && !t.stackgroup)
    expect(price.map((t) => t.name)).toEqual(labels)
    expect(d.filter((t) => t.stackgroup === 'regime')).toHaveLength(3)
    expect(d.filter((t) => t.type === 'heatmap')).toHaveLength(1)
    // price traces use nulls, not one trace per point
    expect(price[1].y.some((v: unknown) => v === null)).toBe(true)
  })
  it('segments join: run plus the first point after it', () => {
    expect(stateSegment([1, 2, 3, 4], [0, 0, 1, 1], 0)).toEqual([1, 2, 3, null])
  })
  it('colour mapping is stable by label', () => {
    const t = readThemeTokens()
    expect(regimeColor('crisis', 0, t)).toBe(t.c[5])
    expect(regimeColor('Bear', 5, t)).toBe(t.c[0])
    expect(regimeColor('bull', 2, t)).toBe(t.c[2])
  })
  it('empty state and csv', () => {
    render(<RegimeChart {...regimeProps} labels={[]} regimeShare={[]} historyDates={[]} />)
    expect(screen.getByText(/No regime model/)).toBeInTheDocument()
    expect(mocks.react).not.toHaveBeenCalled()
    const lines = regimeCsv(regimeProps).trim().split('\n')
    expect(lines[0]).toBe('date,bear,bull,crisis')
    expect(lines[1]).toBe('2024-01-02,0.2,0.7,0.1')
  })
})

const fan = (name: string) => ({
  name, S0: 100,
  quantiles: { p05: [90, 91, 92], p25: [95, 96, 97], p50: [100, 101, 102], p75: [105, 106, 107], p95: [110, 111, 112] },
  stats: {} as never,
})

describe('AssetFans', () => {
  it('renders one 5-trace mini fan per asset plus portfolio, no path cloud', () => {
    render(<AssetFans assets={[fan('A'), fan('B'), fan('C')]} portfolio={fan('Portfolio')} futureDates={dates} />)
    expect(calls()).toHaveLength(4)
    for (let i = 0; i < 4; i++) {
      expect(figData(i)).toHaveLength(5)
      expect(figData(i).some((t) => t.type === 'scattergl')).toBe(false)
    }
    expect(screen.getAllByTestId('asset-mini')).toHaveLength(4)
  })
  it('empty state', () => {
    render(<AssetFans assets={[]} futureDates={dates} />)
    expect(screen.getByText(/No multi-asset simulation/)).toBeInTheDocument()
    expect(mocks.react).not.toHaveBeenCalled()
  })
  it('csv is long format', () => {
    const lines = assetFansCsv([fan('A'), fan('B')], dates).trim().split('\n')
    expect(lines[0]).toBe('asset,date,p05,p25,p50,p75,p95')
    expect(lines[1]).toBe('A,2024-01-02,90,95,100,105,110')
    expect(lines).toHaveLength(7)
  })
})

describe('CorrelationHeatmap', () => {
  const m = [[1, 0.5], [0.5, 1]]
  it('renders two heatmaps with -1..1 range and values', () => {
    render(<CorrelationHeatmap names={['A', 'B']} input={m} simulated={[[1, 0.48], [0.48, 1]]} />)
    const d = figData()
    expect(d).toHaveLength(2)
    // 2x2 cells x 2 matrices + 2 titles, each with an explicit readable text colour
    const ann = (calls().at(-1) as any)[2].annotations
    expect(ann.filter((a: any) => a.text.match(/^-?\d\.\d\d$/))).toHaveLength(8)
    expect(d.every((t) => t.type === 'heatmap' && t.zmin === -1 && t.zmax === 1)).toBe(true)
  })
  it('empty state and csv', () => {
    render(<CorrelationHeatmap names={[]} input={[]} simulated={[]} />)
    expect(screen.getByText(/No correlation data/)).toBeInTheDocument()
    expect(mocks.react).not.toHaveBeenCalled()
    const lines = correlationCsv({ names: ['A', 'B'], input: m, simulated: m }).trim().split('\n')
    expect(lines[0]).toBe('matrix,asset,A,B')
    expect(lines[1]).toBe('input,A,1,0.5')
    expect(lines).toHaveLength(5)
  })
})

describe('DiagnosticsTable', () => {
  it('annualises sigma and mu by periods per year', () => {
    const s252 = annualise('sigma', 0.012, 252)!
    const s365 = annualise('sigma', 0.012, 365)!
    expect(s252.value as number).toBeCloseTo(0.012 * Math.sqrt(252), 10)
    expect(s365.value as number).toBeCloseTo(0.012 * Math.sqrt(365), 10)
    expect((annualise('mu', 0.0004, 365)!.value as number)).toBeCloseTo(0.146, 6)
    expect(annualise('v0', 1.44e-4, 252)!.value as number).toBeCloseTo(0.012 * Math.sqrt(252), 10)
    expect(annualise('kappa', 0.1, 252)).toBeNull()
    expect(annualise('sigma', 'x', 252)).toBeNull()
  })
  it('renders rows with annualised column and never annualises diagnostics', () => {
    const { rerender } = render(<DiagnosticsTable params={{ sigma: 0.012, kappa: 2, names: ['a'] }} diagnostics={{ feller_ok: true, sigma: 5 }} periodsPerYear={252} />)
    expect(screen.getByText('19.05% volatility')).toBeInTheDocument()
    expect(screen.getByText('true')).toBeInTheDocument()
    expect(screen.queryByText(/500\.00%/)).toBeNull()
    rerender(<DiagnosticsTable params={{ sigma: 0.012 }} periodsPerYear={365} />)
    expect(screen.getByText('22.93% volatility')).toBeInTheDocument()
  })
  it('nested objects compact, empty state', () => {
    const rows = diagnosticRows({}, { jumps: { lambda: 0.1, sizes: [1, 2] } }, 252)
    expect(rows[0].value).toBe('{lambda: 0.1, sizes: [1, 2]}')
    expect(rows[0].annualised).toBeNull()
    render(<DiagnosticsTable params={null} diagnostics={{}} periodsPerYear={252} />)
    expect(screen.getByText('No parameters yet')).toBeInTheDocument()
  })
})

describe('PathFan toolbar layout (wave 1 backlog)', () => {
  it('chips live in a wrapping flex row, not absolutely positioned under the export buttons', () => {
    render(<PathFan {...makeSampleFan(5, 5)} />)
    const chips = screen.getByRole('group', { name: 'Fan layers' })
    const row = chips.parentElement!
    expect(row.style.flexWrap).toBe('wrap')
    expect(row.style.position).not.toBe('absolute')
    expect(screen.getByLabelText('Export PNG').parentElement!.style.position).not.toBe('absolute')
  })
  it('plots when data arrives after an empty first render', () => {
    const fan2 = makeSampleFan(5, 5)
    const { rerender } = render(<PathFan futureDates={[]} quantiles={{}} paths={[]} />)
    expect(mocks.react).not.toHaveBeenCalled()
    rerender(<PathFan {...fan2} />)
    expect(mocks.react).toHaveBeenCalled()
  })
})

describe('privacy: Plotly config for every chart', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cfgs = () => calls().map((c) => c[3] as any)
  it('never offers cloud upload or the logo link', () => {
    const m = [[1, 0.5], [0.5, 1]]
    render(<><PathFan {...makeSampleFan(5, 5)} />
      <VolFan futureDates={dates} varianceQuantiles={vq} />
      <RegimeChart {...regimeProps} />
      <AssetFans assets={[fan('A')]} futureDates={dates} />
      <CorrelationHeatmap names={['A', 'B']} input={m} simulated={m} /></>)
    const all = cfgs()
    expect(all.length).toBe(5)
    for (const c of all) {
      expect(c.displaylogo).toBe(false)
      expect(c.showSendToCloud).toBe(false)
      expect(c.showEditInChartStudio).toBe(false)
      expect(c.modeBarButtonsToRemove).toEqual(expect.arrayContaining(['sendDataToCloud', 'editInChartStudio', 'toImage']))
    }
  })
  it('animation final react keeps the privacy config', async () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => setTimeout(() => cb(performance.now() + 5000), 0) as unknown as number)
    render(<PathFan {...makeSampleFan(5, 10)} animate />)
    await new Promise((r) => setTimeout(r, 30))
    expect(calls().length).toBeGreaterThanOrEqual(2)
    for (const c of cfgs()) expect(c.showSendToCloud).toBe(false)
  })
})

describe('x alignment', () => {
  it('fanXRange spans history start to forecast end', () => {
    expect(fanXRange(['2024-01-01', '2024-01-02'], dates)).toEqual(['2024-01-01', '2024-01-04'])
    expect(fanXRange(undefined, dates)).toEqual(['2024-01-02', '2024-01-04'])
    expect(fanXRange([], [])).toBeUndefined()
  })
  it('PathFan and VolFan use the same explicit range', () => {
    const fanP = makeSampleFan(5, 5)
    render(<PathFan {...fanP} />)
    const pathRange = (calls().at(-1) as any)[2].xaxis.range
    const xr = fanXRange(fanP.historyDates, fanP.futureDates)
    expect(pathRange).toEqual(xr)
    cleanup(); mocks.react.mockClear()
    render(<VolFan futureDates={dates} varianceQuantiles={vq} xRange={xr} />)
    expect((calls().at(-1) as any)[2].xaxis.range).toEqual(xr)
  })
})

describe('heatmap text contrast', () => {
  const tok = { bg: '#0b1220', text: '#e8eef8' } as never
  it('picks the token with enough contrast on bright and dark fills', () => {
    const bright = lerpColor('#0b1220', '#22d3ee', 1)
    expect(readableOn(bright, tok)).toBe('#0b1220')
    expect(contrastRatio(bright, '#0b1220')).toBeGreaterThan(4.5)
    const dark = lerpColor('#0b1220', '#22d3ee', 0.05)
    expect(readableOn(dark, tok)).toBe('#e8eef8')
    // light theme tokens
    const lt = { bg: '#f3f6fb', text: '#0f172a' } as never
    const accent = '#0e7490'
    expect(contrastRatio(lerpColor('#f3f6fb', accent, 1), '#f3f6fb')).toBeGreaterThan(4.5)
    expect(readableOn(lerpColor('#f3f6fb', accent, 1), lt)).toBe('#f3f6fb')
    expect(readableOn(lerpColor('#f3f6fb', accent, 0), lt)).toBe('#0f172a')
  })
  it('RegimeChart annotates every transition cell with a colour', () => {
    render(<RegimeChart {...regimeProps} />)
    const ann = (calls().at(-1) as any)[2].annotations
    expect(ann).toHaveLength(9)
    expect(ann.every((a: any) => typeof a.font.color === 'string')).toBe(true)
  })
})
