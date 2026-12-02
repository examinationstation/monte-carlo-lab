import { afterEach, expect, test, vi } from 'vitest'
import { SNAPSHOT_MISS, snapshotFetch, snapshotHash, snapshotKey, stableJson } from '../../src/snapshot/replay'

afterEach(() => vi.unstubAllGlobals())

test('the key ignores object key order, so a recorded body always matches its replay', () => {
  const a = snapshotKey('post', '/simulate', JSON.stringify({ seed: 42, data: { symbol: 'SPY', source: 'auto' } }))
  const b = snapshotKey('POST', '/simulate', JSON.stringify({ data: { source: 'auto', symbol: 'SPY' }, seed: 42 }))
  expect(a).toBe(b)
  expect(stableJson({ b: 1, a: [2, { d: 3, c: undefined }] })).toBe('{"a":[2,{"d":3}],"b":1}')
})

test('the hash is pinned (scripts/record-snapshot.mjs carries a copy that must stay identical)', () => {
  expect(snapshotHash('GET /health ')).toMatch(/^[0-9a-f]{16}$/)
  expect(snapshotHash('abc')).toBe('1a47e90b0cdd2c52') // the value the recorder's copy gives
  expect(snapshotHash('abc')).not.toBe(snapshotHash('abd'))
  expect(snapshotHash('')).toBe('811c9dc5' + (0x01000193 ^ 0x5bd1e995).toString(16).padStart(8, '0'))
})

test('a recorded answer is replayed with its status and body', async () => {
  const fetchMock = vi.fn(async (url: string) => {
    expect(url).toBe(`./snapshot/${snapshotHash(snapshotKey('GET', '/health'))}.json`)
    return new Response(JSON.stringify({ status: 200, body: { ok: true } }), { status: 200 })
  })
  vi.stubGlobal('fetch', fetchMock)
  const res = await snapshotFetch('/health')
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ ok: true })
})

test('an unrecorded call gets a plain explanation (503 with a detail), and symbol search gets no matches', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('missing', { status: 404 })))
  const miss = await snapshotFetch('/simulate', { method: 'POST', body: '{"seed":7}' })
  expect(miss.status).toBe(503)
  expect((await miss.json()).detail).toBe(SNAPSHOT_MISS)
  const sym = await snapshotFetch('/symbols?q=ZZZ')
  expect(sym.status).toBe(200)
  expect(await sym.json()).toEqual([])
  expect(SNAPSHOT_MISS).not.toMatch(/[_–—]|[A-Za-z]-[A-Za-z]/)
})
