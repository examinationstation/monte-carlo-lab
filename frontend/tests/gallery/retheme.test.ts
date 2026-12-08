import { expect, test } from 'vitest'
import { plotBaseLayout, readThemeTokens, withAlpha } from '../../src/charts/plotTheme'
import { rethemeFigure } from '../../src/gallery/internal/retheme'

type Obj = Record<string, unknown>

test('a stored figure takes the current token text, grid and background colours; its data is untouched', () => {
  const t = readThemeTokens()
  const base = plotBaseLayout(t) as unknown as { paper_bgcolor: string; xaxis: Obj; scene: { xaxis: Obj } }
  const stored = {
    colorFrom: 'stored',
    data: [{ type: 'scatter', x: [1, 2], y: [3, 4], line: { color: t.bg }, marker: { colorbar: { tickfont: { color: 'stored' } } } }],
  }
  const layout = {
    paper_bgcolor: 'stored',
    xaxis: { title: { text: 'Days' }, tickfont: { color: 'stored' }, gridcolor: 'stored' },
    scene: { xaxis: { tickfont: { color: 'stored' } } },
    title: { text: 'Path fan', font: { color: 'stored' } },
    legend: {},
  }
  const out = rethemeFigure(stored.data, layout)
  const ax = out.layout.xaxis as { tickfont: { color: string }; title: { text: string }; gridcolor: string }
  expect(out.layout.paper_bgcolor).toBe(base.paper_bgcolor)
  expect(ax.title.text).toBe('Days')
  expect(ax.tickfont.color).toBe((base.xaxis.tickfont as Obj).color)
  expect(ax.gridcolor).toBe(base.xaxis.gridcolor)
  const sx = (out.layout.scene as { xaxis: { tickfont: { color: string }; gridcolor: string } }).xaxis
  expect(sx.tickfont.color).toBe(base.scene.xaxis.color)
  expect(sx.gridcolor).toBe(base.scene.xaxis.gridcolor)
  expect((out.layout.scene as { bgcolor: string }).bgcolor).toBe(withAlpha(t.bg, 0))
  expect((out.layout.legend as { bgcolor: string }).bgcolor).toBe(withAlpha(t.bg, 0))
  const tr = out.data[0] as { x: number[]; y: number[]; line: { color: string }; marker: { colorbar: { tickfont: { color: string } } } }
  expect(tr.x).toEqual([1, 2])
  expect(tr.y).toEqual([3, 4])
  expect(tr.line.color).toBe(t.text) // a series colour that would vanish on the background takes the text colour
  expect(tr.marker.colorbar.tickfont.color).toBe((base.xaxis.tickfont as Obj).color)
  expect(layout.paper_bgcolor).toBe('stored') // the stored figure itself is not mutated
})
