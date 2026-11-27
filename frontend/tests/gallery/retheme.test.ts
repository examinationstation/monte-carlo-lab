import { expect, test } from 'vitest'
import { readThemeTokens } from '../../src/charts/plotTheme'
import { rethemeFigure } from '../../src/gallery/internal/retheme'

test('a stored figure takes the current theme text, grid and background colours; its data is untouched', () => {
  const t = readThemeTokens()
  const data = [{ type: 'scatter', x: [1, 2], y: [3, 4], line: { color: t.bg }, marker: { colorbar: { tickfont: { color: '#123456' } } } }]
  const layout = {
    paper_bgcolor: '#ffffff',
    xaxis: { title: { text: 'Days' }, tickfont: { color: '#000000' }, gridcolor: '#eeeeee' },
    scene: { xaxis: { tickfont: { color: '#000000' } } },
    title: { text: 'Path fan', font: { color: '#000000' } },
  }
  const out = rethemeFigure(data, layout)
  const ax = out.layout.xaxis as { tickfont: { color: string }; title: { text: string }; gridcolor: string }
  expect(out.layout.paper_bgcolor).toBe('rgba(0,0,0,0)')
  expect(ax.title.text).toBe('Days')
  expect(ax.tickfont.color).not.toBe('#000000')
  expect(ax.gridcolor).not.toBe('#eeeeee')
  expect(((out.layout.scene as { xaxis: { tickfont: { color: string } } }).xaxis.tickfont.color)).not.toBe('#000000')
  const tr = out.data[0] as { x: number[]; y: number[]; line: { color: string }; marker: { colorbar: { tickfont: { color: string } } } }
  expect(tr.x).toEqual([1, 2])
  expect(tr.y).toEqual([3, 4])
  expect(tr.line.color).toBe(t.text) // a series colour that would vanish on the background takes the text colour
  expect(tr.marker.colorbar.tickfont.color).not.toBe('#123456')
  expect(layout.paper_bgcolor).toBe('#ffffff') // the stored figure itself is not mutated
})
