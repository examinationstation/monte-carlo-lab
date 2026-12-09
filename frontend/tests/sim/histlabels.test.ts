import { describe, expect, test } from 'vitest'
import { buildHistFigure } from '../../src/charts/sim/histFigure'
import { readThemeTokens } from '../../src/charts/plotTheme'

const tokens = readThemeTokens()
const edges = Array.from({ length: 21 }, (_, i) => 600 + i * 20) // 600 to 1000
const hist = { bin_edges: edges, counts: Array.from({ length: 20 }, () => 50) }

interface Ann { x: number; text: string; xanchor: string; xshift: number; yshift: number }

/** Label box in plot pixels, about 7 px per character. */
function box(a: Ann, xMin: number, xMax: number, plotW: number) {
  const px = ((a.x - xMin) / (xMax - xMin)) * plotW + a.xshift
  const w = a.text.length * 7
  return a.xanchor === 'right' ? { l: px - w, r: px, y: a.yshift } : { l: px, r: px + w, y: a.yshift }
}
const overlap = (p: ReturnType<typeof box>, q: ReturnType<typeof box>) => p.l < q.r && q.l < p.r && Math.abs(p.y - q.y) < 14

describe('histogram line labels', () => {
  test('Start sits left of its line, median right of its line', () => {
    const f = buildHistFigure(hist as never, { tokens, S0: 700, target: null, percentile: 50, percentileValue: 900 })
    const [start, med] = f.layout.annotations as Ann[]
    expect(start.xanchor).toBe('right')
    expect(med.xanchor).toBe('left')
  })

  test('close lines: label boxes do not overlap', () => {
    for (const [s0, med] of [[721.14, 824.99], [800, 810], [810, 800], [800, 800]]) {
      const f = buildHistFigure(hist as never, { tokens, S0: s0, target: null, percentile: 50, percentileValue: med })
      const { xMin, xMax } = f.geometry
      const [a, b] = (f.layout.annotations as Ann[]).map((x) => box(x, xMin, xMax, 560 - 56 - 16))
      expect(overlap(a, b)).toBe(false)
    }
  })
})
