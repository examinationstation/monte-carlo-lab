import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ApiError, api } from '../../src/api/client'
import { useJob, type JobConfig } from '../../src/api/useJob'
import { useResultStore } from '../../src/state/resultStore'

type Req = { n: number }
type Res = { value: number }
const cfgOf = (over: Partial<JobConfig<Req, Res>> = {}): JobConfig<Req, Res> => ({
  estimate: vi.fn(async () => ({ est_seconds: 45 })),
  run: vi.fn(async () => ({ value: 7 })),
  runBackground: vi.fn(async () => ({ run_id: 'run1', status: 'queued' as const })),
  fetchResult: vi.fn(async () => ({ value: 99 })),
  ...over,
})

beforeEach(() => {
  vi.stubGlobal('WebSocket', undefined) // polling fallback
  vi.useFakeTimers({ shouldAdvanceTime: true })
  useResultStore.setState({ activeJob: null })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

test('A4-2: two failed polls (network, then 503) are tolerated and the job still finishes', async () => {
  const runSpy = vi
    .spyOn(api, 'run')
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockRejectedValueOnce(new ApiError(503, 'restarting'))
    .mockResolvedValue({ run_id: 'run1', status: 'done', kind: 'backtest' })
  const { result } = renderHook(() => useJob(cfgOf()))
  await act(async () => void (await result.current.start({ n: 1 })))
  await act(async () => void (await vi.advanceTimersByTimeAsync(3500)))
  expect(runSpy.mock.calls.length).toBeGreaterThanOrEqual(3)
  expect(result.current.status).toBe('done')
  expect(result.current.result).toEqual({ value: 99 })
})

test('A4-2: three consecutive failures fail the job, and a 404 fails at once', async () => {
  vi.spyOn(api, 'run').mockRejectedValue(new ApiError(502, 'down'))
  const a = renderHook(() => useJob(cfgOf()))
  await act(async () => void (await a.result.current.start({ n: 1 })))
  await act(async () => void (await vi.advanceTimersByTimeAsync(3500)))
  expect(a.result.current.status).toBe('error')
  vi.restoreAllMocks()
  const spy = vi.spyOn(api, 'run').mockRejectedValue(new ApiError(404, 'no such run'))
  const b = renderHook(() => useJob(cfgOf()))
  await act(async () => void (await b.result.current.start({ n: 1 })))
  await act(async () => void (await vi.advanceTimersByTimeAsync(1100)))
  expect(b.result.current.status).toBe('error')
  expect(spy).toHaveBeenCalledTimes(1)
})

test('A4-4: a slow result fetch is not repeated by later poll ticks', async () => {
  const runSpy = vi.spyOn(api, 'run').mockResolvedValue({ run_id: 'run1', status: 'done', kind: 'backtest' })
  let release!: (v: Res) => void
  const fetchResult = vi.fn(() => new Promise<Res>((r) => (release = r)))
  const { result } = renderHook(() => useJob(cfgOf({ fetchResult })))
  await act(async () => void (await result.current.start({ n: 1 })))
  await act(async () => void (await vi.advanceTimersByTimeAsync(5500))) // five ticks while the fetch hangs
  expect(runSpy).toHaveBeenCalledTimes(1)
  expect(fetchResult).toHaveBeenCalledTimes(1)
  await act(async () => release({ value: 1 }))
  expect(result.current.status).toBe('done')
})
