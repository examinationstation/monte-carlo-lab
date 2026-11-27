import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, test } from 'vitest'
import { resetGalleryState, simulateReload, subscribe } from '../../src/gallery/internal/state'
import { MAX_FIGURE_CHARS, toJsonSafe } from '../../src/gallery/internal/normalise'
import {
  addToGallery, clearUnpinned, galleryContentKey, isInGallery, removeFromGallery, setPinned, useGalleryCount, useGalleryItems,
  type GalleryCapture,
} from '../../src/gallery/store'
import { GALLERY_UNPINNED_LIMIT } from '../../src/gallery/types'

beforeEach(() => resetGalleryState())

const chart = (title: string, extra: Record<string, unknown> = {}, layout: Record<string, unknown> = {}): GalleryCapture => ({
  kind: 'chart',
  title,
  origin: { view: 'simulate', symbol: 'SPY' },
  figure: { data: [{ type: 'scatter', x: [1, 2, 3], y: [3, 1, 2], ...extra }], layout },
  is3d: false,
})

const table = (title: string, n = 1): GalleryCapture => ({
  kind: 'table',
  title,
  origin: { view: 'forecast', symbol: 'SPY' },
  columns: [{ key: 'a', label: 'Model' }, { key: 'b', label: 'Score', align: 'right' }],
  rows: [{ a: `row ${n}`, b: n }],
})

describe('addToGallery', () => {
  test('inserts and returns an item with an id, a key and the newest first order', async () => {
    const a = await addToGallery(chart('First'))
    const b = await addToGallery(chart('Second'))
    expect(a?.id).toBeTruthy()
    expect(a?.pinned).toBe(false)
    expect(a?.contentKey).toBe(galleryContentKey(chart('First')))
    const { result } = renderHook(() => useGalleryItems())
    await act(async () => undefined)
    expect(result.current.ready).toBe(true)
    expect(result.current.items.map((i) => i.title)).toEqual(['Second', 'First'])
    expect(b?.createdAt).toBeGreaterThan(a!.createdAt)
  })

  test('dedupes by content: the existing item comes back, and pin pins it', async () => {
    const a = await addToGallery(chart('Same'))
    const again = await addToGallery(chart('Same'))
    expect(again?.id).toBe(a?.id)
    const pinned = await addToGallery(chart('Same'), { pin: true })
    expect(pinned?.id).toBe(a?.id)
    expect(pinned?.pinned).toBe(true)
    const { result } = renderHook(() => useGalleryItems())
    await act(async () => undefined)
    expect(result.current.items).toHaveLength(1)
  })

  test('different data under the same title is a different item', async () => {
    const a = await addToGallery(chart('Same', { y: [1, 2, 3] }))
    const b = await addToGallery(chart('Same', { y: [9, 9, 9] }))
    expect(a?.id).not.toBe(b?.id)
  })

  test('normalises: typed arrays, NaN and Infinity, functions, underscore keys', async () => {
    const dom = document.createElement('div')
    const item = await addToGallery(
      chart('Clean', {
        x: new Float32Array([1, 2, 3]),
        y: [1, Number.NaN, Number.POSITIVE_INFINITY],
        _private: { big: 1 },
        marker: { color: 'red', _fullInput: 1, fn: () => 1 },
        node: dom,
      }),
    )
    const t = (item as { figure: { data: Record<string, unknown>[] } }).figure.data[0]
    expect(t.x).toEqual([1, 2, 3])
    expect(Array.isArray(t.x)).toBe(true)
    expect(t.y).toEqual([1, null, null])
    expect('_private' in t).toBe(false)
    expect(t.marker).toEqual({ color: 'red' })
    expect('node' in t).toBe(false)
    expect(() => JSON.stringify(item)).not.toThrow()
  })

  test('the content key ignores the 3D camera and the uirevision', () => {
    const a = chart('Surface', {}, { scene: { camera: { eye: { x: 1, y: 1, z: 1 } }, aspectmode: 'cube' }, uirevision: 'a' })
    const b = chart('Surface', {}, { scene: { camera: { eye: { x: 3, y: 0, z: 2 } }, aspectmode: 'cube' }, uirevision: 'b' })
    const c = chart('Surface', {}, { scene: { camera: { eye: { x: 1, y: 1, z: 1 } }, aspectmode: 'data' } })
    expect(galleryContentKey(a)).toBe(galleryContentKey(b))
    expect(galleryContentKey(a)).not.toBe(galleryContentKey(c))
  })

  test('a typed array and the same numbers as a plain array share a key', () => {
    expect(galleryContentKey(chart('Same', { y: new Float64Array([3, 1, 2]) }))).toBe(galleryContentKey(chart('Same')))
  })

  test('a figure over the cap is thinned evenly and the subtitle says so', async () => {
    const n = 700_000
    const x = Array.from({ length: n }, (_, i) => i)
    const y = Array.from({ length: n }, (_, i) => (i * 7) % 1000)
    const item = await addToGallery({ ...chart('Huge', { x, y }), subtitle: 'A long run' })
    const fig = (item as { figure: { data: { x: number[]; y: number[] }[] } }).figure
    expect(JSON.stringify(fig).length).toBeLessThanOrEqual(MAX_FIGURE_CHARS)
    expect(fig.data[0].x.length).toBeLessThan(n)
    expect(fig.data[0].x.length).toBe(fig.data[0].y.length)
    expect(fig.data[0].x[0]).toBe(0)
    expect(fig.data[0].x.at(-1)).toBe(n - 1)
    expect(item?.subtitle).toMatch(/^A long run\. Long lines were thinned/)
  })

  test('tables are stored as given', async () => {
    const item = await addToGallery(table('Forecast leaderboard'))
    expect(item?.kind).toBe('table')
    expect((item as { rows: unknown[] }).rows).toEqual([{ a: 'row 1', b: 1 }])
  })
})

describe('eviction and pins', () => {
  test('the oldest unpinned are evicted past the limit and saved items are never evicted', async () => {
    const saved = await addToGallery(table('Saved one', 0), { pin: true })
    const first = await addToGallery(table('Plain first', 1))
    for (let i = 2; i <= GALLERY_UNPINNED_LIMIT + 2; i++) await addToGallery(table(`Plain ${i}`, i))
    const { result } = renderHook(() => useGalleryItems())
    await act(async () => undefined)
    const ids = result.current.items.map((i) => i.id)
    expect(result.current.items.filter((i) => !i.pinned)).toHaveLength(GALLERY_UNPINNED_LIMIT)
    expect(ids).toContain(saved!.id)
    expect(ids).not.toContain(first!.id)
    expect(result.current.items.some((i) => i.title === 'Plain 2')).toBe(false)
    expect(result.current.items.some((i) => i.title === 'Plain 3')).toBe(true)
    expect(isInGallery(galleryContentKey(table('Plain first', 1)))).toBe(false)
  })

  test('setPinned and removeFromGallery', async () => {
    const a = await addToGallery(table('A'))
    await setPinned(a!.id, true)
    const { result } = renderHook(() => useGalleryItems())
    await act(async () => undefined)
    expect(result.current.items[0].pinned).toBe(true)
    await act(async () => removeFromGallery(a!.id))
    expect(result.current.items).toHaveLength(0)
  })

  test('clearUnpinned removes only unsaved items and returns how many', async () => {
    await addToGallery(table('One', 1))
    await addToGallery(table('Two', 2))
    await addToGallery(table('Keep', 3), { pin: true })
    expect(await clearUnpinned()).toBe(2)
    expect(await clearUnpinned()).toBe(0)
    const { result } = renderHook(() => useGalleryItems())
    await act(async () => undefined)
    expect(result.current.items.map((i) => i.title)).toEqual(['Keep'])
  })

  test('items survive a reload through the fallback store', async () => {
    await addToGallery(table('Stays'))
    simulateReload()
    const { result } = renderHook(() => useGalleryItems())
    await act(async () => undefined)
    expect(result.current.items.map((i) => i.title)).toEqual(['Stays'])
  })
})

describe('live updates', () => {
  test('subscribers are notified on add, pin, remove and clear', async () => {
    let calls = 0
    const off = subscribe(() => calls++)
    const a = await addToGallery(table('A'))
    const afterAdd = calls
    expect(afterAdd).toBeGreaterThan(0)
    await setPinned(a!.id, true)
    expect(calls).toBeGreaterThan(afterAdd)
    const n = calls
    await removeFromGallery(a!.id)
    expect(calls).toBeGreaterThan(n)
    off()
    const m = calls
    await addToGallery(table('B'))
    expect(calls).toBe(m)
  })

  test('useGalleryCount follows the store and isInGallery reads the cache', async () => {
    const { result } = renderHook(() => useGalleryCount())
    await act(async () => undefined)
    expect(result.current).toBe(0)
    await act(async () => void (await addToGallery(table('Counted'))))
    expect(result.current).toBe(1)
    expect(isInGallery(galleryContentKey(table('Counted')))).toBe(true)
    expect(isInGallery('nothing')).toBe(false)
  })
})

describe('toJsonSafe', () => {
  test('drops cycles instead of throwing', () => {
    const a: Record<string, unknown> = { v: 1 }
    a.self = a
    expect(toJsonSafe(a)).toEqual({ v: 1 })
  })
})
