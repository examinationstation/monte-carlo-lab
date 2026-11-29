import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const recover = () => 'orig'
  const armedAtPurge: boolean[] = []
  type El = { _fullLayout?: { scene?: { _scene?: { recoverContext?: () => unknown } } } }
  return {
    recover,
    armedAtPurge,
    newPlot: vi.fn(async (el: HTMLElement) => {
      ;(el as unknown as El)._fullLayout = { scene: { _scene: { recoverContext: recover } } }
      return el
    }),
    purge: vi.fn((el: HTMLElement) => {
      armedAtPurge.push((el as unknown as El)._fullLayout?.scene?._scene?.recoverContext === recover)
    }),
  }
})
vi.mock('plotly.js-dist-min', () => {
  const api = { newPlot: mocks.newPlot, purge: mocks.purge, react: vi.fn(async (el: HTMLElement) => el), relayout: vi.fn(), restyle: vi.fn(), downloadImage: vi.fn(), toImage: vi.fn(async () => 'data:image/png;base64,AAAA'), Plots: { resize: vi.fn() } }
  return { default: api, ...api }
})

import { resetGalleryState, state } from '../../src/gallery/internal/state'
import { addToGallery, galleryContentKey, isKeptForVisitOnly, type GalleryCapture } from '../../src/gallery/store'
import GalleryView from '../../src/views/gallery'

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
  mocks.armedAtPurge.length = 0
  mocks.purge.mockClear()
  mocks.newPlot.mockClear()
})
afterEach(() => cleanup())

test('A4-1: a theme toggle (colours, fonts, backgrounds, gridlines) does not change the content key', () => {
  const themed = (c: string, bg: string, grid: string, cam: number) =>
    chart('Path fan', {
      font: { color: c, family: 'Inter' }, paper_bgcolor: bg, plot_bgcolor: bg,
      xaxis: { gridcolor: grid, linecolor: grid, zerolinecolor: grid, tickfont: { color: c }, title: { text: 'Day', font: { color: c } } },
      scene: { xaxis: { gridcolor: grid }, camera: { eye: { x: cam } } },
      legend: { font: { color: c } }, hoverlabel: { bgcolor: bg },
    })
  expect(galleryContentKey(themed('#eee', '#111', '#333', 1))).toBe(galleryContentKey(themed('#111', '#fff', '#ddd', 9)))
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

test('A4-8: the lightbox purges through the GL disarm (recovery switched off before purge)', async () => {
  await act(async () => void (await addToGallery(chart('Alpha fan'))))
  await act(async () => void (await addToGallery(chart('Beta fan'))))
  render(<GalleryView />)
  await screen.findByTestId('gallery-view')
  fireEvent.click(await screen.findByRole('button', { name: 'Open Beta fan' }))
  await screen.findByRole('dialog', { name: 'Beta fan' })
  await waitFor(() => expect(mocks.newPlot).toHaveBeenCalledTimes(1))
  fireEvent.click(screen.getByRole('button', { name: 'Next item' }))
  await waitFor(() => expect(mocks.purge).toHaveBeenCalled())
  expect(mocks.armedAtPurge.length).toBeGreaterThan(0)
  expect(mocks.armedAtPurge.every((armed) => armed === false)).toBe(true)
})
