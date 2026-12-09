import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  return {
    newPlot: vi.fn(async (el: HTMLElement) => el),
    purge: vi.fn(),
  }
})
vi.mock('plotly.js-dist-min', () => {
  const api = { newPlot: mocks.newPlot, purge: mocks.purge, react: vi.fn(async (el: HTMLElement) => el), relayout: vi.fn(), restyle: vi.fn(), downloadImage: vi.fn(), toImage: vi.fn(async () => 'data:image/png;base64,AAAA'), Plots: { resize: vi.fn() } }
  return { default: api, ...api }
})

import { resetGalleryState, state } from '../../src/gallery/internal/state'
import { addToGallery, galleryContentKey, isKeptForVisitOnly, type GalleryCapture } from '../../src/gallery/store'

const chart = (title: string, layout: Record<string, unknown> = {}): GalleryCapture => ({
  kind: 'chart',
  title,
  origin: { view: 'simulate', symbol: 'SPY' },
  figure: { data: [{ type: 'scatter', x: [1, 2, 3], y: [3, 1, 2] }], layout },
  is3d: false,
})

beforeEach(() => {
  resetGalleryState()
  window.location.hash = '#/gallery'
  mocks.purge.mockClear()
  mocks.newPlot.mockClear()
})
afterEach(() => cleanup())

test('A4-1: a theme toggle (colours, fonts, backgrounds, gridlines) does not change the content key', () => {
  const themed = (c: string, bg: string, grid: string) =>
    chart('Path fan', {
      font: { color: c, family: 'Inter' }, paper_bgcolor: bg, plot_bgcolor: bg,
      xaxis: { gridcolor: grid, linecolor: grid, zerolinecolor: grid, tickfont: { color: c }, title: { text: 'Day', font: { color: c } } },
      legend: { font: { color: c } }, hoverlabel: { bgcolor: bg },
    })
  expect(galleryContentKey(themed('#eee', '#111', '#333'))).toBe(galleryContentKey(themed('#111', '#fff', '#ddd')))
  expect(galleryContentKey(chart('Path fan'))).not.toBe(galleryContentKey(chart('Other title')))
  const moved = chart('Path fan')
  ;(moved as { figure: { data: { y: number[] }[] } }).figure.data[0].y = [9, 9, 9]
  expect(galleryContentKey(moved)).not.toBe(galleryContentKey(chart('Path fan')))
})

test('A4-5: a failed IndexedDB write marks the item as kept for this visit only', async () => {
  const ok = await addToGallery(chart('Stored'))
  expect(isKeptForVisitOnly(ok!.id)).toBe(false)
  state.backend = { ...state.backend!, put: async () => { throw new Error('quota') } }
  const bad = await addToGallery(chart('Not stored'))
  expect(bad).not.toBeNull()
  expect(isKeptForVisitOnly(bad!.id)).toBe(true)
})
