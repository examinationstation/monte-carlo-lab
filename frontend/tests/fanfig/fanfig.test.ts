import { afterEach, describe, expect, test } from 'vitest'
import { buildFanFigure, fanGeometry, datesToMs, FAN_MARGIN, PATHS_BAND_SCALE } from '../../src/charts/sim'
import { dateTicks, MIN_TICK_PX } from '../../src/charts/sim/axis'
import { bandLabelAnnotations, spreadLabels, MIN_LABEL_GAP } from '../../src/charts/sim/bandLabels'
import { defaultHistoryBars, fanMargin } from '../../src/charts/sim/fanFigure'
import { bandFill, categorical, fanColors, readThemeTokens, setFillGradientSupport, withAlpha } from '../../src/charts/plotTheme'
import { makeEmptyPathsFan, makeFlatFan, makeHistoryBars, makeSampleFan, makeSinglePathFan } from '../../src/charts/fixtures'
import type { CompareOverlay } from '../../src/state/scenarios'

const tokens = readThemeTokens()
afterEach(() => setFillGradientSupport(null))
const sample = (paths = 60, horizon = 120) => makeSampleFan(paths, horizon, 5)
const nums = (v: unknown) => Array.from(v as ArrayLike<number>)
const noNaN = (xs: number[]) => xs.every((x) => Number.isFinite(x))
const DAY = 86_400_000

describe('trace index geometry', () => {
  test('fan: bands, median and no path trace; indices point at the traces they name', () => {
    const f = sample()
    const fig = buildFanFigure(f, { webgl: true, tokens, mode: 'fan' })
    const g = fig.geometry
    expect(g.bandTraces.map((b) => b.key)).toEqual(['p99', 'p01', 'p95', 'p05', 'p75', 'p25', 'p50'])
    for (const b of g.bandTraces) expect(fig.data[b.trace].name).toBe(b.key)
    expect(fig.data[g.medianTrace].name).toBe('p50')
    expect(g.pathTrace).toBe(-1)
    expect(g.selectedTrace).toBe(-1)
    expect(g.compareTraces).toEqual([])
  })

  test('paths with a selection: path trace, then selected, then the median', () => {
    const f = sample()
    const fig = buildFanFigure({ ...f, selected: [2, 5, 9] }, { webgl: true, tokens, mode: 'paths' })
    const g = fig.geometry
    expect(fig.data[g.pathTrace].name).toBe('paths')
    expect(g.selectedTrace).toBe(g.pathTrace + 1)
    expect(fig.data[g.selectedTrace].name).toBe('selected')
    expect(g.medianTrace).toBe(g.selectedTrace + 1)
    expect(fig.data[g.medianTrace].name).toBe('p50')
    // fanGeometry alone gives the same indices as the built figure
    const alone = fanGeometry({ ...f, selected: [2, 5, 9] }, { mode: 'paths' })
    expect([alone.pathTrace, alone.selectedTrace, alone.medianTrace]).toEqual([g.pathTrace, g.selectedTrace, g.medianTrace])
  })

  test('selected path: one scattergl trace, accent 1.5 px, NaN separated; other paths dim to 35 percent', () => {
    const f = sample()
    const plain = buildFanFigure(f, { webgl: true, tokens, mode: 'paths' })
    const fig = buildFanFigure({ ...f, selected: [1, 4] }, { webgl: true, tokens, mode: 'paths' })
    const sel = fig.data[fig.geometry.selectedTrace]
    expect(sel.type).toBe('scattergl')
    expect(sel.line.width).toBe(1.5)
    expect(sel.line.color).toBe(fanColors(tokens).pathHover)
    expect(sel.x).toHaveLength(2 * 121 + 1)
    expect(nums(sel.y).filter(Number.isNaN)).toHaveLength(1)
    expect(nums(sel.y).slice(0, 121)).toEqual(f.paths[1]) // values are the response values, unchanged
    expect(fig.data[fig.geometry.pathTrace].line.color).toBe(withAlpha(tokens.textDim, tokens.pathAlpha * 0.35))
    // Paths are drawn in the accent family at low ink (at most 0.14 alpha) so the median stays on top.
    expect(plain.data[plain.geometry.pathTrace].line.color).toBe(withAlpha(tokens.accent, Math.min(tokens.pathAlpha, 0.14)))
  })

  test('selected also shows in Fan mode; out of range indices are ignored', () => {
    const f = sample()
    expect(buildFanFigure({ ...f, selected: [3] }, { webgl: true, tokens, mode: 'fan' }).geometry.selectedTrace).toBeGreaterThanOrEqual(0)
    expect(buildFanFigure({ ...f, selected: [9999] }, { webgl: true, tokens, mode: 'fan' }).geometry.selectedTrace).toBe(-1)
    expect(buildFanFigure({ ...f, selected: [] }, { webgl: true, tokens, mode: 'fan' }).geometry.selectedTrace).toBe(-1)
  })

  test('compare: dashed median and p05/p95 outline in categorical(1), one legend entry, scaled note', () => {
    const f = sample()
    const cmp: CompareOverlay = { label: 'Saved run', futureDates: f.futureDates, p05: f.quantiles.p05, p50: f.quantiles.p50, p95: f.quantiles.p95, scaled: true }
    const fig = buildFanFigure({ ...f, compare: cmp }, { webgl: true, tokens, mode: 'fan' })
    const g = fig.geometry
    expect(g.compareTraces).toHaveLength(3)
    const [med, lo, hi] = g.compareTraces.map((i) => fig.data[i])
    expect(med.line.dash).toBe('dash')
    expect([med, lo, hi].every((t) => t.line.color === categorical(tokens, 1))).toBe(true)
    expect(med.name).toContain('Saved run')
    expect(med.name).toContain("scaled to today's start price")
    expect([med.showlegend, lo.showlegend, hi.showlegend]).toEqual([true, false, false])
    expect(fig.layout.showlegend).toBe(true)
    expect(fig.layout.margin.t).toBeGreaterThan(FAN_MARGIN.t)
    expect(nums(med.y)).toEqual(cmp.p50)
    expect(buildFanFigure(f, { webgl: true, tokens, mode: 'fan' }).layout.showlegend).toBe(false)
  })
})

describe('band fills: gradient where supported, flat otherwise', () => {
  const outer = (fig: ReturnType<typeof buildFanFigure>) => fig.data.find((t) => t.name === 'p05')

  test('supported: fillgradient plus the flat fillcolor; the gradient never exceeds the flat alpha', () => {
    setFillGradientSupport(true)
    const fig = buildFanFigure(sample(), { webgl: true, tokens, mode: 'fan' })
    const t = outer(fig)
    expect(t.fillcolor).toBe(withAlpha(tokens.accent, tokens.bandAlpha.outer))
    expect(t.fillgradient.type).toBe('vertical')
    expect(t.fillgradient.colorscale).toHaveLength(2)
    expect(t.fillgradient.colorscale[1][1]).toBe(t.fillcolor)
  })

  test('unsupported: flat fill only', () => {
    setFillGradientSupport(false)
    const fig = buildFanFigure(sample(), { webgl: true, tokens, mode: 'fan' })
    for (const n of ['p01', 'p05', 'p25']) expect(fig.data.find((t) => t.name === n).fillgradient).toBeUndefined()
    expect(outer(fig).fillcolor).toBe(withAlpha(tokens.accent, tokens.bandAlpha.outer))
    expect(bandFill(tokens, 'inner').fillgradient).toBeUndefined()
  })

  test('paths mode scales both the flat fill and the gradient by the band scale', () => {
    setFillGradientSupport(true)
    const t = outer(buildFanFigure(sample(), { webgl: true, tokens, mode: 'paths' }))
    expect(t.fillcolor).toBe(withAlpha(tokens.accent, tokens.bandAlpha.outer * PATHS_BAND_SCALE))
    expect(t.fillgradient.colorscale[1][1]).toBe(t.fillcolor)
  })
})

describe('layout: grid, axis text, margins', () => {
  test('y grid only, no rotated ticks, text-3 axis text at 12 px (11 compact), median 2 px', () => {
    const fig = buildFanFigure(sample(), { webgl: true, tokens, mode: 'fan' })
    expect(fig.layout.xaxis.showgrid).toBe(false)
    expect(fig.layout.yaxis.showgrid).toBe(true)
    expect(fig.layout.yaxis.gridcolor).toBe(tokens.grid)
    expect(fig.layout.xaxis.tickangle).toBe(0)
    expect(fig.layout.xaxis.tickfont).toMatchObject({ color: tokens.text3, size: 12 })
    expect(fig.data[fig.geometry.medianTrace].line.width).toBe(2)
    const c = buildFanFigure(sample(), { webgl: true, tokens, mode: 'fan', compact: true })
    expect(c.layout.xaxis.tickfont.size).toBe(11)
    expect(c.layout.yaxis.tickfont.size).toBe(11)
  })

  test('the right margin widens for band labels and shrinks back without them', () => {
    const on = buildFanFigure(sample(), { webgl: true, tokens, mode: 'fan' })
    const off = buildFanFigure(sample(), { webgl: true, tokens, mode: 'fan', bandLabels: false })
    expect(on.geometry.margin.r).toBeGreaterThan(off.geometry.margin.r)
    expect(off.geometry.margin).toEqual({ ...FAN_MARGIN })
    expect(on.layout.margin).toEqual(on.geometry.margin)
    expect(fanMargin({ compact: true }).r).toBeLessThan(fanMargin({}).r)
    expect(off.layout.annotations.some((a: { name?: string }) => a.name?.startsWith('band-label'))).toBe(false)
  })
})

describe('band labels', () => {
  const values = { p95: 1050, p75: 900, p50: 825, p25: 700, p05: 600 }
  const base = { yMin: 500, yMax: 1100, plotHeightPx: 300, tokens }

  test('text: "95th $1,050", "Median $825", "5th $600"; compact keeps only those three', () => {
    const full = bandLabelAnnotations({ ...base, values }).map((a) => a.text)
    expect(full).toEqual(['95th $1,050', '75th $900', 'Median $825', '25th $700', '5th $600'])
    const compact = bandLabelAnnotations({ ...base, values, compact: true })
    expect(compact.map((a) => a.text)).toEqual(['95th $1,050', 'Median $825', '5th $600'])
    expect(compact[0].font.size).toBe(11)
  })

  test('labels sit at their price on the right edge (paper x 1)', () => {
    const a = bandLabelAnnotations({ ...base, values })
    expect(a.every((x) => x.xref === 'paper' && x.x === 1 && x.yref === 'y')).toBe(true)
    expect(a.map((x) => x.y)).toEqual([1050, 900, 825, 700, 600])
  })

  test('collisions: labels end up at least 14 px apart and inside the plot', () => {
    const close = { p95: 1000, p75: 998, p50: 997, p25: 996, p05: 995 }
    const a = bandLabelAnnotations({ ...base, values: close })
    const span = base.yMax - base.yMin
    const px = a.map((x) => ((base.yMax - x.y) / span) * base.plotHeightPx - x.yshift)
    for (let i = 1; i < px.length; i++) expect(px[i] - px[i - 1]).toBeGreaterThanOrEqual(MIN_LABEL_GAP - 1e-9)
    expect(Math.max(...px)).toBeLessThanOrEqual(base.plotHeightPx + 1e-9)
  })

  test('spreadLabels: pushes down, then up from the bottom edge, keeping order', () => {
    expect(spreadLabels([10, 10, 10], 300)).toEqual([10, 24, 38])
    const low = spreadLabels([298, 299, 300], 300)
    expect(low[2]).toBeLessThanOrEqual(300)
    expect(low[1] - low[0]).toBeGreaterThanOrEqual(MIN_LABEL_GAP)
    expect(spreadLabels([], 300)).toEqual([])
  })

  test('missing values and a zero span give no labels and no NaN', () => {
    expect(bandLabelAnnotations({ ...base, values: {} })).toEqual([])
    expect(bandLabelAnnotations({ ...base, yMin: 5, yMax: 5, values })).toEqual([])
    expect(bandLabelAnnotations({ ...base, values: { p50: NaN, p95: 3 } }).map((a) => a.text)).toEqual(['95th $3.00'])
  })
})

describe('date ticks', () => {
  const span = (years: number, start = Date.UTC(2026, 0, 1)) => [start, start + years * 365.25 * DAY]
  const gapsPx = (tv: number[], ms: number[], w: number) => {
    const pxPerMs = (w - 72) / (ms[1] - ms[0])
    return tv.slice(1).map((v, i) => (v - tv[i]) * pxPerMs)
  }

  test.each([[375, true], [1440, false]])('width %i: tick count within limits and spacing at least 56 px', (w, compact) => {
    for (const years of [0.5, 1, 2, 3, 5, 10]) {
      const ms = span(years)
      const { tickvals, ticktext } = dateTicks(ms, w, compact)
      expect(tickvals.length).toBe(ticktext.length)
      expect(tickvals.length).toBeGreaterThanOrEqual(2)
      expect(tickvals.length).toBeLessThanOrEqual(compact ? 5 : 8)
      for (const g of gapsPx(tickvals, ms, w)) expect(g).toBeGreaterThanOrEqual(MIN_TICK_PX - 1e-6)
      expect(tickvals.every((v) => v >= ms[0] && v <= ms[1])).toBe(true)
    }
  })

  test('desktop shows about 6 to 8 ticks for a two year view', () => {
    const n = dateTicks(span(2), 1440, false).tickvals.length
    expect(n).toBeGreaterThanOrEqual(5)
    expect(n).toBeLessThanOrEqual(8)
  })

  test('labels: month and year for short spans, year only over 3 years, short form when compact', () => {
    expect(dateTicks(span(1), 1440, false).ticktext[0]).toMatch(/^[A-Z][a-z]{2} 20\d\d$/)
    expect(dateTicks(span(6), 1440, false).ticktext.every((t) => /^20\d\d$/.test(t))).toBe(true)
    expect(dateTicks(span(1), 375, true).ticktext[0]).toMatch(/^[A-Z][a-z]{2} '\d\d$/)
  })

  test('ticks fall on month starts', () => {
    for (const v of dateTicks(span(2), 1440, false).tickvals) {
      const d = new Date(v)
      expect([d.getUTCDate(), d.getUTCHours()]).toEqual([1, 0])
    }
  })

  test('very short span uses day ticks; empty or single input is safe', () => {
    const t = dateTicks([Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 20)], 1000, false)
    expect(t.tickvals.length).toBeGreaterThanOrEqual(2)
    expect(t.ticktext[0]).toMatch(/^[A-Z][a-z]{2} \d+$/)
    expect(dateTicks([], 800, false)).toEqual({ tickvals: [], ticktext: [] })
    expect(dateTicks([Date.UTC(2026, 0, 1)], 800, false).tickvals).toHaveLength(1)
  })

  test('the figure uses them: array mode, angle 0', () => {
    const fig = buildFanFigure({ ...sample(), ...makeHistoryBars(300) }, { webgl: true, tokens, mode: 'fan', widthPx: 375, compact: true })
    expect(fig.layout.xaxis.tickmode).toBe('array')
    expect(fig.layout.xaxis.tickvals.length).toBeLessThanOrEqual(5)
    expect(fig.layout.xaxis.tickvals.length).toBe(fig.layout.xaxis.ticktext.length)
  })
})

describe('history window', () => {
  test('default is min(len, max(126, round(0.75 x horizon)))', () => {
    expect(defaultHistoryBars(500, 60)).toBe(126)
    expect(defaultHistoryBars(500, 252)).toBe(189)
    expect(defaultHistoryBars(500, 400)).toBe(300)
    expect(defaultHistoryBars(200, 400)).toBe(200)
    expect(defaultHistoryBars(100, 10)).toBe(100)
  })

  test('the drawn history follows the rule and the explicit historyBars override', () => {
    const f = { ...sample(20, 60), ...makeHistoryBars(500) }
    const hist = (fig: ReturnType<typeof buildFanFigure>) => fig.data.find((t) => t.name === 'history')
    expect(hist(buildFanFigure(f, { webgl: true, tokens, mode: 'fan' })).x).toHaveLength(126)
    expect(hist(buildFanFigure({ ...f, historyBars: 500 }, { webgl: true, tokens, mode: 'fan' })).x).toHaveLength(500)
    expect(hist(buildFanFigure({ ...f, historyBars: 40 }, { webgl: true, tokens, mode: 'fan' })).x).toHaveLength(40)
    const h = hist(buildFanFigure(f, { webgl: true, tokens, mode: 'fan' }))
    expect(nums(h.y)).toEqual(f.historyClose.slice(-126))
  })

  test('x range starts at the first drawn history bar', () => {
    const f = { ...sample(20, 60), ...makeHistoryBars(500) }
    const g = fanGeometry(f, { mode: 'fan' })
    expect(g.xMin).toBe(Date.parse(f.historyDates[500 - 126]))
  })
})

describe('xRange zoom: y autoscales to what is visible', () => {
  test('zooming into a flat stretch tightens the y span; x range is the zoom range', () => {
    const f = sample(30, 200)
    const ms = datesToMs(f.futureDates)
    const full = fanGeometry(f, { mode: 'fan', ms })
    const zoom: [number, number] = [ms[0], ms[10]]
    const z = fanGeometry(f, { mode: 'fan', ms, xRange: zoom })
    expect([z.xMin, z.xMax]).toEqual(zoom)
    expect(z.yMax - z.yMin).toBeLessThan(full.yMax - full.yMin)
    // it still covers the quantiles inside the range
    for (const k of ['p01', 'p99']) for (let i = 0; i <= 10; i++) {
      expect(f.quantiles[k][i]).toBeGreaterThanOrEqual(z.yMin)
      expect(f.quantiles[k][i]).toBeLessThanOrEqual(z.yMax)
    }
    const fig = buildFanFigure(f, { webgl: true, tokens, mode: 'fan', xRange: zoom })
    expect(fig.layout.xaxis.range).toEqual(zoom)
    expect(fig.layout.yaxis.range).toEqual([z.yMin, z.yMax])
  })

  test('band labels read the values at the right edge of the zoom', () => {
    const f = sample(30, 100)
    const ms = datesToMs(f.futureDates)
    const fig = buildFanFigure(f, { webgl: true, tokens, mode: 'fan', xRange: [ms[0], ms[20]] })
    const med = fig.layout.annotations.find((a: { name?: string }) => a.name === 'band-label-p50')
    expect(med.y).toBe(f.quantiles.p50[20])
  })

  test('an empty, reversed or non finite range is ignored; a range with no data still gives a finite axis', () => {
    const f = sample(10, 30)
    const ms = datesToMs(f.futureDates)
    const full = fanGeometry(f, { mode: 'fan', ms })
    expect(fanGeometry(f, { mode: 'fan', ms, xRange: [5, 1] }).xMin).toBe(full.xMin)
    expect(fanGeometry(f, { mode: 'fan', ms, xRange: [NaN, 1] }).xMax).toBe(full.xMax)
    const far = fanGeometry(f, { mode: 'fan', ms, xRange: [ms[ms.length - 1] + 5 * DAY, ms[ms.length - 1] + 9 * DAY] })
    expect(noNaN([far.yMin, far.yMax, far.xMin, far.xMax])).toBe(true)
  })
})

describe('degenerate inputs give no NaN in the axis ranges', () => {
  const check = (fig: ReturnType<typeof buildFanFigure>) => {
    expect(noNaN([...fig.layout.xaxis.range, ...fig.layout.yaxis.range])).toBe(true)
    expect(fig.layout.yaxis.range[1]).toBeGreaterThan(fig.layout.yaxis.range[0])
    expect(fig.layout.xaxis.range[1]).toBeGreaterThan(fig.layout.xaxis.range[0])
    expect(fig.layout.annotations.every((a: { y?: number }) => a.y === undefined || Number.isFinite(a.y))).toBe(true)
  }
  for (const mode of ['fan', 'paths'] as const) {
    test(`sigma 0 (${mode})`, () => check(buildFanFigure({ ...makeFlatFan(), selected: [0] }, { webgl: true, tokens, mode })))
    test(`1 path (${mode})`, () => check(buildFanFigure(makeSinglePathFan(), { webgl: true, tokens, mode })))
    test(`0 paths (${mode})`, () => check(buildFanFigure(makeEmptyPathsFan(), { webgl: true, tokens, mode })))
  }
  test('no dates at all', () => check(buildFanFigure({ futureDates: [], quantiles: {}, paths: [] }, { webgl: true, tokens, mode: 'fan' })))
  test('one date', () => check(buildFanFigure({ futureDates: ['2025-01-01'], quantiles: { p50: [100] }, paths: [], S0: 100 }, { webgl: true, tokens, mode: 'fan' })))
  test('500 history bars with a long horizon', () => check(buildFanFigure({ ...sample(10, 600), ...makeHistoryBars(500) }, { webgl: true, tokens, mode: 'paths', compact: true })))
})
