import { describe, expect, it, vi, beforeEach } from 'vitest'
import { checkSpace, parseStrategies, rowsFromStrategy } from '../../src/views/optimiser/space'
import { fetchTrialMatrixCsv, normaliseTrials } from '../../src/views/optimiser/trials'
import { ApiError, api } from '../../src/api/client'
import { bestCell, logitHistogramFigure, scaleColor, surface3dFigure, surfaceHeatmapFigure } from '../../src/charts/optimiser'
import { makeResult, makeSpikeResult } from './fixtures'
import { surfaceLighting } from '../../src/charts/plotTheme'

const smaRows = () => rowsFromStrategy({ fast: 50, slow: 200 }, { fast: [10, 20, 50], slow: [100, 150, 200] })

describe('space editor logic', () => {
  it('prefills from the strategy space and counts grid cells', () => {
    const rows = smaRows()
    expect(rows.map((r) => [r.name, r.search, r.list])).toEqual([
      ['fast', true, '10, 20, 50'],
      ['slow', true, '100, 150, 200'],
    ])
    const c = checkSpace(rows, 'grid')
    expect(c.cells).toBe(9)
    expect(c.ok).toBe(true)
    expect(c.space).toEqual({ fast: [10, 20, 50], slow: [100, 150, 200] })
  })
  it('rejects a grid over 5000 cells', () => {
    const list = Array.from({ length: 80 }, (_, i) => i + 1).join(',')
    const rows = smaRows().map((r) => ({ ...r, list }))
    const c = checkSpace(rows, 'grid')
    expect(c.cells).toBe(6400)
    expect(c.ok).toBe(false)
    expect(c.errors['']).toMatch(/6400 cells/)
  })
  it('requires lo < hi for random/optuna', () => {
    const rows = smaRows().map((r) => ({ ...r, lo: '5', hi: '5' }))
    const c = checkSpace(rows, 'random')
    expect(c.ok).toBe(false)
    expect(c.errors.fast).toMatch(/low value must be less than the high value/)
    const good = checkSpace(rows.map((r) => ({ ...r, hi: '9' })), 'optuna')
    expect(good.ok).toBe(true)
    expect(good.space.fast).toEqual([5, 9])
    expect(good.cells).toBe(0)
  })
  it('unsearched params become strategy_params; empty selection is an error', () => {
    const rows = smaRows().map((r) => (r.name === 'slow' ? { ...r, search: false, base: '200' } : r))
    const c = checkSpace(rows, 'grid')
    expect(c.strategy_params).toEqual({ slow: 200 })
    expect(Object.keys(c.space)).toEqual(['fast'])
    expect(checkSpace(rows.map((r) => ({ ...r, search: false })), 'grid').errors['']).toMatch(/at least one/i)
  })
  it('flags empty and bad lists', () => {
    const rows = smaRows().map((r) => (r.name === 'fast' ? { ...r, list: ' , ' } : r))
    expect(checkSpace(rows, 'grid').errors.fast).toMatch(/at least one value/)
    expect(parseStrategies('nope')).toEqual([])
  })
})

describe('trials normalisation', () => {
  it('handles the result form and the compact columnar form', () => {
    expect(normaliseTrials([{ params: { a: 1 }, value: 0.5 }, { params: { a: 2 }, value: null }])).toEqual([
      { params: { a: 1 }, value: 0.5 },
      { params: { a: 2 }, value: null },
    ])
    expect(normaliseTrials({ params: [{ a: 1 }, { a: 2 }], sharpe_bar: [0.1, null] })).toEqual([
      { params: { a: 1 }, value: 0.1 },
      { params: { a: 2 }, value: null },
    ])
    expect(normaliseTrials(undefined)).toEqual([])
  })
})

describe('trial matrix CSV paging', () => {
  beforeEach(() => vi.restoreAllMocks())
  it('pages through full=true and builds a wide CSV', async () => {
    const calls: number[] = []
    vi.spyOn(api, 'trials').mockImplementation(async (_id, p) => {
      calls.push(p?.offset ?? 0)
      const off = p?.offset ?? 0
      const n = Math.min(2, 5 - off) // server hands out 2 columns per page regardless of limit
      return {
        n_trials: 5, n_bars: 2, index: ['d1', 'd2'], offset: off,
        params: Array.from({ length: n }, (_, j) => ({ a: off + j })),
        sharpe_bar: Array.from({ length: n }, () => 0.1),
        returns: Array.from({ length: n }, (_, j) => [off + j, null]),
      }
    })
    const csv = await fetchTrialMatrixCsv('r1', { limit: 2 })
    expect(calls).toEqual([0, 2, 4])
    const lines = csv.trim().split('\n')
    expect(lines).toHaveLength(3)
    expect(lines[0].split(',')).toHaveLength(6)
    expect(lines[0]).toContain('trial_5 a=4')
    expect(lines[1]).toBe('d1,0,1,2,3,4')
    expect(lines[2]).toBe('d2,,,,,')
  })
  it('shrinks the page when the API refuses it as too large', async () => {
    const limits: number[] = []
    vi.spyOn(api, 'trials').mockImplementation(async (_id, p) => {
      limits.push(p?.limit ?? 0)
      if ((p?.limit ?? 0) > 3) throw new ApiError(422, 'full=true would return 9999 values; lower limit (max 3 columns per page)')
      return { n_trials: 3, n_bars: 1, index: ['d1'], params: [{ a: 1 }, { a: 2 }, { a: 3 }], sharpe_bar: [0, 0, 0], returns: [[1], [2], [3]] }
    })
    const csv = await fetchTrialMatrixCsv('r1', { limit: 100 })
    expect(limits).toEqual([100, 3])
    expect(csv.trim().split('\n')[1]).toBe('d1,1,2,3')
  })
  it('falls back to per-trial rows for the compact form', async () => {
    vi.spyOn(api, 'trials').mockResolvedValue({ n_trials: 2, n_bars: 5, params: [{ a: 1 }, { a: 2 }], sharpe_bar: [0.25, null] })
    const csv = await fetchTrialMatrixCsv('r1')
    expect(csv.trim().split('\n')).toEqual(['trial,a,sharpe_bar', '1,1,0.25', '2,2,'])
  })
  it('propagates non-size errors', async () => {
    vi.spyOn(api, 'trials').mockRejectedValue(new ApiError(404, 'trial matrix not found'))
    await expect(fetchTrialMatrixCsv('r1')).rejects.toThrow(/not found/)
  })
})

describe('figures', () => {
  const theme = { bg: '#000000', panel: '#101010', text: '#ffffff', textDim: '#aaaaaa', accent: '#22d3ee', c: ['#e69f00', '#56b4e9', '#009e73', '#f0e442', '#0072b2', '#d55e00', '#cc79a7', '#a8b3c4'], grid: 'rgba(255,255,255,0.1)' }
  it('2D heatmap of a 4x4 grid: values, best outline and text', () => {
    const f = surfaceHeatmapFigure(makeResult().surface!, theme)!
    expect(f.data[0].type).toBe('heatmap')
    expect(f.data[0].z).toHaveLength(4)
    expect(f.layout.annotations).toHaveLength(16)
    const best = f.layout.annotations.find((a: { text: string }) => a.text.includes('best'))
    expect(best.text).toBe('0.90 (best)')
    // the best annotation is the one at category index (ix, iy) = (2, 2)
    const at = f.layout.annotations.find((a: { x: number; y: number }) => a.x === 2 && a.y === 2)
    expect(at).toBe(best)
    const s = f.layout.shapes[0]
    expect([s.x0, s.x1, s.y0, s.y1]).toEqual([1.5, 2.5, 1.5, 2.5])
  })
  it('null cells stay null (gaps) and carry no text', () => {
    const surf = makeSpikeResult().surface!
    const f = surfaceHeatmapFigure(surf, theme)!
    expect(f.data[0].z[0][1]).toBeNull()
    expect(f.data[0].hoverongaps).toBe(false)
    expect(f.layout.annotations).toHaveLength(6)
    expect(bestCell(surf.z)).toEqual({ iy: 1, ix: 1, value: 1 })
  })
  it('3D surface and logit histogram; empty inputs give null', () => {
    const s3 = surface3dFigure(makeSpikeResult().surface!, theme)!
    expect(s3.data[0].type).toBe('surface')
    expect(s3.data[0].z[1][0]).toBeNull()
    expect(logitHistogramFigure([0.1, -0.2], theme)!.data[0].type).toBe('histogram')
    expect(logitHistogramFigure([], theme)).toBeNull()
    expect(surfaceHeatmapFigure({ x_param: 'a', y_param: 'b', xs: [1], ys: [1], z: [[null]] }, theme)).toBeNull()
    expect(surfaceHeatmapFigure(null, theme)).toBeNull()
  })
})

describe('3D surface restyle', () => {
  const theme = { bg: '#000000', panel: '#101010', text: '#ffffff', textDim: '#aaaaaa', accent: '#22d3ee', c: ['#e69f00', '#56b4e9', '#009e73', '#f0e442', '#0072b2', '#d55e00', '#cc79a7', '#a8b3c4'], grid: 'rgba(255,255,255,0.1)' }
  it('marks the best cell with the real coordinates and value, and keeps null holes', () => {
    const surf = makeResult().surface!
    const f = surface3dFigure(surf, theme)!
    expect(f.data[0].z).toBe(surf.z)
    const best = f.data[1]
    expect(best.type).toBe('scatter3d')
    // best (0.9) is at row 2 (slow = 200), column 2 (fast = 30) in the fixture
    expect([best.x[0], best.y[0], best.z[0]]).toEqual([30, 200, 0.9])
  })
  it('scene axes carry the parameter names', () => {
    const f = surface3dFigure(makeResult().surface!, theme)!
    expect(f.layout.scene.xaxis.title.text).toBe('Fast Window')
    expect(f.layout.scene.yaxis.title.text).toBe('Slow Window')
    expect(f.layout.scene.zaxis.title.text).toBe('Objective value')
  })
  it('scaleColor is exact at the stops and halfway between them', () => {
    const scale: [number, string][] = [[0, '#000000'], [1, '#ffffff']]
    expect(scaleColor(scale, 0)).toBe('rgb(0,0,0)')
    expect(scaleColor(scale, 1)).toBe('rgb(255,255,255)')
    expect(scaleColor(scale, 0.5)).toBe('rgb(128,128,128)') // 127.5 rounds half up
    expect(scaleColor(scale, -3)).toBe('rgb(0,0,0)')
    expect(scaleColor(scale, Number.NaN)).toBe('rgb(0,0,0)')
    const three: [number, string][] = [[0, '#000000'], [0.5, '#ff0000'], [1, '#ffffff']]
    expect(scaleColor(three, 0.25)).toBe('rgb(128,0,0)')
  })
})

describe('lit 3D (Wave 9)', () => {
  it('applies surfaceLighting to the parameter surface', () => {
    const fig = surface3dFigure(makeResult().surface)!
    const surf = fig.data[0] as Record<string, unknown>
    expect(surf.type).toBe('surface')
    expect(surf.lighting).toEqual(surfaceLighting().lighting)
    expect(surf.lightposition).toEqual(surfaceLighting().lightposition)
  })
})

describe('audit A6-1 and A6-8', () => {
  it('parseList de-duplicates and the cell count is distinct', async () => {
    const { parseList } = await import('../../src/views/optimiser/space')
    expect(parseList('10, 10, 20, 10')).toEqual([10, 20])
    const rows = smaRows().map((r, i) => ({ ...r, list: i === 0 ? '10, 10, 20' : '100, 150' }))
    expect(checkSpace(rows, 'grid').cells).toBe(4)
  })
  it('rejects a decimal bound on an integer parameter', () => {
    const rows = smaRows().map((r) => ({ ...r, lo: '5.5', hi: '50.5' }))
    const c = checkSpace(rows, 'random')
    expect(c.ok).toBe(false)
    expect(c.errors.fast).toMatch(/whole number/)
    expect(checkSpace(rows.map((r) => ({ ...r, lo: '5', hi: '50' })), 'random').ok).toBe(true)
  })
})
