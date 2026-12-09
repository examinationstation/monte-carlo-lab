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
  VolFan, AssetFans, CorrelationHeatmap, DiagnosticsTable, RegimeChart,
  volFanFigure, miniFanFigure, correlationFigure, regimeFigure,
  diagnosticRows, diagnosticsCsv, volFanCsv, assetFansCsv, correlationCsv, regimeCsv,
  readThemeTokens, regimeColor, readableOn,
} from '../../src/charts'
import { fanColors, categorical, divergingScale } from '../../src/charts/plotTheme'
import { MINUS } from '../../src/lib/format'

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockClear())
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => null) as unknown as HTMLCanvasElement['getContext'])
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/* eslint-disable @typescript-eslint/no-explicit-any */
const dates = ['2024-01-02', '2024-01-03', '2024-01-04']
const q = { p05: [1, 1, 1], p25: [2, 2, 2], p50: [3, 3, 3], p75: [4, 4, 4], p95: [5, 5, 5] }
const fan = (name: string) => ({ name, S0: 100, quantiles: q, stats: {} as never })

describe('panel colours come from tokens', () => {
  it('VolFan bands and median use fanColors', () => {
    const t = readThemeTokens()
    const fc = fanColors(t)
    const d = volFanFigure({ futureDates: dates, varianceQuantiles: q })!.data as any[]
    expect(d.find((x) => x.name === 'p50').line.color).toBe(fc.median)
    expect(d.filter((x) => x.fill === 'tonexty').map((x) => x.fillcolor)).toEqual([fc.outer, fc.inner])
  })
  it('AssetFans give each asset its own categorical colour and the portfolio the accent', () => {
    const t = readThemeTokens()
    const a1 = miniFanFigure(fan('A'), dates, false, 1)!.data as any[]
    expect(a1.find((x) => x.name === 'p50').line.color).toBe(fanColors({ ...t, accent: categorical(t, 1) }).median)
    const pf = miniFanFigure(fan('P'), dates, true)!.data as any[]
    expect(pf.find((x) => x.name === 'p50').line.color).toBe(fanColors(t).median)
  })
  it('CorrelationHeatmap uses the diverging scale and readable cell text', () => {
    const t = readThemeTokens()
    const m = [[1, -0.5], [-0.5, 1]]
    const fig = correlationFigure({ names: ['A', 'B'], input: m, simulated: m })!
    expect((fig.data as any[])[0].colorscale).toEqual(divergingScale(t))
    const ann = (fig.layout as any).annotations.filter((a: any) => /\d\.\d\d$/.test(a.text))
    expect(ann).toHaveLength(8)
    for (const a of ann) expect([t.text, t.bg]).toContain(a.font.color)
    expect(ann.some((a: any) => a.text === `${MINUS}0.50`)).toBe(true)
    expect(readableOn(t.surface2, t)).toBeTruthy()
  })
  it('RegimeChart state colours are palette tokens', () => {
    const t = readThemeTokens()
    const labels = ['bull', 'bear', 'crisis']
    const fig = regimeFigure({
      historyDates: ['a', 'b'], historyClose: [1, 2], historyStates: [0, 1], labels, futureDates: dates,
      regimeShare: [[1, 1, 1], [0, 0, 0], [0, 0, 0]], transitionMatrix: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    })!
    const lines = (fig.data as any[]).filter((x) => x.type === 'scatter' && !x.stackgroup)
    expect(lines.map((x) => x.line.color)).toEqual(labels.map((l, i) => regimeColor(l, i, t)))
    for (const c of lines.map((x) => x.line.color)) expect(t.c).toContain(c)
  })
})

describe('csv output is unchanged', () => {
  it('numbers keep plain ASCII form', () => {
    expect(volFanCsv(dates, q).split('\n')[1]).toBe('2024-01-02,1,2,3,4,5')
    expect(assetFansCsv([fan('A')], dates).split('\n')[1]).toBe('A,2024-01-02,1,2,3,4,5')
    expect(correlationCsv({ names: ['A', 'B'], input: [[1, -0.5], [-0.5, 1]], simulated: [[1, 0], [0, 1]] }).split('\n')[1]).toBe('input,A,1,-0.5')
    expect(regimeCsv({ labels: ['x', 'y'], futureDates: dates, regimeShare: [[0.1, 0.2, 0.3], [0.9, 0.8, 0.7]] }).split('\n')[1]).toBe('2024-01-02,0.1,0.9')
    const csv = diagnosticsCsv(diagnosticRows({ mu: -0.0004 }, null, 252))
    expect(csv).not.toContain(MINUS)
    expect(csv.split('\n')[1]).toBe('params,mu,-4.000e-4,-10.08% a year')
  })
})

describe('diagnostics rows use the true minus', () => {
  it('shows negatives with U+2212 on screen, including exponents', () => {
    render(<DiagnosticsTable params={{ mu: -0.0004, shift: -0.25 }} periodsPerYear={252} />)
    const table = screen.getByTestId('diagnostics-table')
    expect(table.textContent).toContain(`${MINUS}4.000e${MINUS}4`)
    expect(table.textContent).toContain(`${MINUS}10.08% a year`)
    expect(table.textContent).toContain(`${MINUS}0.25`)
    expect(table.textContent).not.toMatch(/-\d/)
  })
})

describe('panels still mount with their test ids', () => {
  it('renders every panel', () => {
    const m = [[1, 0.5], [0.5, 1]]
    render(<>
      <VolFan futureDates={dates} varianceQuantiles={q} />
      <AssetFans assets={[fan('A'), fan('B')]} futureDates={dates} />
      <CorrelationHeatmap names={['A', 'B']} input={m} simulated={m} />
    </>)
    expect(screen.getByTestId('vol-fan')).toBeInTheDocument()
    expect(screen.getByTestId('asset-fans')).toBeInTheDocument()
    expect(screen.getAllByTestId('asset-mini')).toHaveLength(2)
    expect(screen.getByTestId('correlation-heatmap')).toBeInTheDocument()
    expect(screen.getAllByTestId('asset-mini')[0].className).not.toContain('glass')
  })
  it('RegimeChart mounts', () => {
    render(<RegimeChart historyDates={['a']} historyClose={[1]} historyStates={[0]} labels={['bull']} futureDates={dates} regimeShare={[[1, 1, 1]]} transitionMatrix={[[1]]} />)
    expect(screen.getByTestId('regime-chart')).toBeInTheDocument()
  })
})
