import { afterEach, expect, test, vi } from 'vitest'
import { ApiError, api, isRunStatusBody, parseDetail } from '../../src/api/client'

afterEach(() => vi.unstubAllGlobals())

const jsonResp = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))

test('parseDetail: string, pydantic list, fallback', () => {
  expect(parseDetail('bad symbol', 'x')).toBe('bad symbol')
  expect(parseDetail([{ loc: ['body', 'data', 'symbol'], msg: 'too short' }], 'x')).toBe('data.symbol: too short')
  expect(parseDetail(undefined, 'fallback')).toBe('fallback')
})

test('non-2xx throws ApiError carrying the API detail', async () => {
  vi.stubGlobal('fetch', vi.fn(() => jsonResp(422, { detail: 'estimated 99 s - use background=true' })))
  const e = await api.backtest({} as never).catch((x) => x)
  expect(e).toBeInstanceOf(ApiError)
  expect(e.status).toBe(422)
  expect(e.message).toContain('background=true')
})

test('unreachable backend gives a readable error', async () => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('failed'))))
  await expect(api.health()).rejects.toMatchObject({ status: 0, message: expect.stringContaining('port 8000') })
})

test('endpoint wrappers hit the right URL and method', async () => {
  const f = vi.fn(() => jsonResp(200, {}))
  vi.stubGlobal('fetch', f)
  await api.forecastBackground({} as never)
  await api.backtestEstimate({} as never)
  await api.optimiseBackground({} as never)
  await api.simulateBackground({} as never)
  await api.runs({ kind: 'backtest', limit: 5 })
  await api.runDiff('a', 'b')
  await api.cancelRun('r1')
  await api.trials('r1', { offset: 10, full: true })
  await api.origins('r1', { model: 'garch' })
  await api.data({ symbol: 'BTC/USD', source: 'sample' })
  await api.backtestModes()
  await api.models()
  const calls = (f.mock.calls as unknown as [string, RequestInit | undefined][]).map(([u, i]) => `${i?.method ?? 'GET'} ${u}`)
  expect(calls).toEqual([
    'POST /api/forecast?background=true',
    'POST /api/backtest/estimate',
    'POST /api/optimise?background=true',
    'POST /api/simulate?background=true',
    'GET /api/runs?kind=backtest&limit=5',
    'GET /api/runs/a/diff/b',
    'POST /api/runs/r1/cancel',
    'GET /api/runs/r1/trials?offset=10&full=true',
    'GET /api/runs/r1/origins?model=garch',
    'GET /api/data?symbol=BTC%2FUSD&source=sample',
    'GET /api/backtest/modes',
    'GET /api/models',
  ])
})

test('simulate rejects a JobAccepted body', async () => {
  vi.stubGlobal('fetch', vi.fn(() => jsonResp(200, { run_id: 'x', status: 'queued' })))
  await expect(api.simulate({} as never)).rejects.toMatchObject({ status: 502 })
})

test('isRunStatusBody tells a status body from a result', () => {
  expect(isRunStatusBody({ run_id: 'a', status: 'running', kind: 'backtest' })).toBe(true)
  expect(isRunStatusBody({ run_id: 'a', status: 'done', metrics: {} })).toBe(false)
  expect(isRunStatusBody(null)).toBe(false)
})
