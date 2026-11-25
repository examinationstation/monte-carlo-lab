import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ApiError, api } from '../../src/api/client'
import { useJob, type JobConfig } from '../../src/api/useJob'
import { useResultStore } from '../../src/state/resultStore'

class FakeWS {
  static last: FakeWS | null = null
  onmessage: ((e: { data: string }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  closed = false
  url: string
  constructor(url: string) {
    this.url = url
    FakeWS.last = this
  }
  close() {
    this.closed = true
  }
  emit(m: object) {
    this.onmessage?.({ data: JSON.stringify(m) })
  }
}

type Req = { n: number }
type Res = { value: number }

function makeCfg(over: Partial<JobConfig<Req, Res>> = {}): JobConfig<Req, Res> {
  return {
    estimate: vi.fn(async () => ({ est_seconds: 1 })),
    run: vi.fn(async () => ({ value: 7 })),
    runBackground: vi.fn(async () => ({ run_id: 'run1', status: 'queued' as const })),
    fetchResult: vi.fn(async () => ({ value: 99 })),
    ...over,
  }
}

beforeEach(() => {
  FakeWS.last = null
  vi.stubGlobal('WebSocket', FakeWS)
  useResultStore.setState({ activeJob: null })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

test('short estimate runs synchronously', async () => {
  const cfg = makeCfg()
  const { result } = renderHook(() => useJob(cfg))
  expect(result.current.status).toBe('idle')
  await act(async () => {
    await result.current.start({ n: 1 })
  })
  expect(result.current.status).toBe('done')
  expect(result.current.result).toEqual({ value: 7 })
  expect(cfg.runBackground).not.toHaveBeenCalled()
  expect(useResultStore.getState().activeJob).toBeNull()
})

test('sync error exposes the API detail', async () => {
  const cfg = makeCfg({ run: vi.fn(async () => { throw new ApiError(422, 'symbol not found') }) })
  const { result } = renderHook(() => useJob(cfg))
  await act(async () => {
    await result.current.start({ n: 1 })
  })
  expect(result.current.status).toBe('error')
  expect(result.current.error?.message).toBe('symbol not found')
})

test('estimate > 20 s goes background; WS progress then done fetches the result', async () => {
  const cfg = makeCfg({ estimate: vi.fn(async () => ({ est_seconds: 45 })) })
  const { result } = renderHook(() => useJob(cfg))
  await act(async () => {
    await result.current.start({ n: 1 })
  })
  expect(cfg.run).not.toHaveBeenCalled()
  expect(result.current.status).toBe('running')
  expect(result.current.runId).toBe('run1')
  expect(FakeWS.last?.url).toMatch(/^ws:\/\/.+\/api\/progress\/run1$/)

  act(() => FakeWS.last!.emit({ run_id: 'run1', seq: 1, status: 'running', pct: 40, stage: 'folds' }))
  expect(result.current.progress).toEqual({ pct: 40, stage: 'folds' })
  expect(useResultStore.getState().activeJob).toEqual({ label: 'Job', pct: 40 })

  await act(async () => {
    FakeWS.last!.emit({ run_id: 'run1', seq: 2, status: 'done', pct: 100, stage: 'done' })
  })
  await waitFor(() => expect(result.current.status).toBe('done'))
  expect(cfg.fetchResult).toHaveBeenCalledWith('run1')
  expect(result.current.result).toEqual({ value: 99 })
  expect(FakeWS.last!.closed).toBe(true)
})

test('a sync 422 asking for background switches over', async () => {
  const cfg = makeCfg({
    estimate: undefined,
    run: vi.fn(async () => { throw new ApiError(422, 'estimated 60 s - use background=true') }),
  })
  const { result } = renderHook(() => useJob(cfg))
  await act(async () => {
    await result.current.start({ n: 1 })
  })
  expect(cfg.runBackground).toHaveBeenCalled()
  expect(result.current.status).toBe('running')
})

test('cancel on a background run POSTs /cancel and the WS cancelled message ends as cancelled (not error)', async () => {
  const cancelSpy = vi.spyOn(api, 'cancelRun').mockResolvedValue({ run_id: 'run1', status: 'running', cancelled: true })
  const cfg = makeCfg({ estimate: vi.fn(async () => ({ est_seconds: 45 })) })
  const { result } = renderHook(() => useJob(cfg))
  await act(async () => {
    await result.current.start({ n: 1 })
  })
  act(() => result.current.cancel())
  expect(cancelSpy).toHaveBeenCalledWith('run1')
  expect(result.current.status).toBe('cancelling')
  act(() => FakeWS.last!.emit({ run_id: 'run1', seq: 3, status: 'cancelled', pct: 0, stage: 'cancelled', message: 'cancelled' }))
  expect(result.current.status).toBe('cancelled')
  expect(result.current.error).toBeNull()
})

test("status 'error' with message 'cancelled' also counts as cancelled", async () => {
  const cfg = makeCfg({ estimate: vi.fn(async () => ({ est_seconds: 45 })) })
  const { result } = renderHook(() => useJob(cfg))
  await act(async () => {
    await result.current.start({ n: 1 })
  })
  act(() => FakeWS.last!.emit({ run_id: 'run1', seq: 3, status: 'error', pct: 0, stage: 'error', message: 'cancelled' }))
  expect(result.current.status).toBe('cancelled')
})

test('a background error shows the message as an error', async () => {
  const cfg = makeCfg({ estimate: vi.fn(async () => ({ est_seconds: 45 })) })
  const { result } = renderHook(() => useJob(cfg))
  await act(async () => {
    await result.current.start({ n: 1 })
  })
  act(() => FakeWS.last!.emit({ run_id: 'run1', seq: 3, status: 'error', pct: 0, stage: 'error', message: 'ValueError: boom' }))
  expect(result.current.status).toBe('error')
  expect(result.current.error?.message).toBe('ValueError: boom')
})

test('cancel during a sync run aborts the request and reports cancelled', async () => {
  let signal: AbortSignal | undefined
  const cfg = makeCfg({
    run: vi.fn((_r: Req, s?: AbortSignal) => {
      signal = s
      return new Promise<Res>((_ok, bad) => s?.addEventListener('abort', () => bad(new ApiError(0, 'Request cancelled.'))))
    }),
  })
  const { result } = renderHook(() => useJob(cfg))
  let p!: Promise<void>
  await act(async () => {
    p = result.current.start({ n: 1 })
    await new Promise((r) => setTimeout(r, 10))
  })
  expect(result.current.status).toBe('running')
  act(() => result.current.cancel())
  await act(async () => {
    await p
  })
  expect(signal?.aborted).toBe(true)
  expect(result.current.status).toBe('cancelled')
  expect(result.current.error).toBeNull()
})

test('a 409 "cancelled" from a sync run is cancelled', async () => {
  const cfg = makeCfg({ run: vi.fn(async () => { throw new ApiError(409, 'cancelled') }) })
  const { result } = renderHook(() => useJob(cfg))
  await act(async () => {
    await result.current.start({ n: 1 })
  })
  expect(result.current.status).toBe('cancelled')
})

test('without WebSocket it polls GET /runs/{id} every second until done', async () => {
  vi.stubGlobal('WebSocket', undefined)
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const runSpy = vi
    .spyOn(api, 'run')
    .mockResolvedValueOnce({ run_id: 'run1', status: 'running', kind: 'backtest' })
    .mockResolvedValueOnce({ run_id: 'run1', status: 'running', kind: 'backtest' })
    .mockResolvedValue({ value: 5 })
  const cfg = makeCfg({ estimate: vi.fn(async () => ({ est_seconds: 45 })), fetchResult: undefined })
  const { result } = renderHook(() => useJob(cfg))
  await act(async () => {
    await result.current.start({ n: 1 })
  })
  expect(result.current.status).toBe('running')
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3100)
  })
  expect(runSpy.mock.calls.length).toBeGreaterThanOrEqual(3)
  expect(result.current.status).toBe('done')
  expect(result.current.result).toEqual({ value: 5 })
})

test('a dropped WebSocket falls back to polling', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const runSpy = vi.spyOn(api, 'run').mockResolvedValue({ run_id: 'run1', status: 'error', kind: 'backtest', message: 'cancelled' })
  const cfg = makeCfg({ estimate: vi.fn(async () => ({ est_seconds: 45 })) })
  const { result } = renderHook(() => useJob(cfg))
  await act(async () => {
    await result.current.start({ n: 1 })
  })
  act(() => FakeWS.last!.onclose?.())
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1100)
  })
  expect(runSpy).toHaveBeenCalled()
  expect(result.current.status).toBe('cancelled')
})

test('unmount closes the socket and clears the header indicator', async () => {
  const cfg = makeCfg({ estimate: vi.fn(async () => ({ est_seconds: 45 })) })
  const { result, unmount } = renderHook(() => useJob(cfg))
  await act(async () => {
    await result.current.start({ n: 1 })
  })
  const ws = FakeWS.last!
  unmount()
  expect(ws.closed).toBe(true)
  expect(useResultStore.getState().activeJob).toBeNull()
})

test('a cancel the server never honours becomes an error after 30 s', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.spyOn(api, 'cancelRun').mockResolvedValue({ run_id: 'run1', status: 'running', cancelled: true })
  const cfg = makeCfg({ estimate: vi.fn(async () => ({ est_seconds: 45 })) })
  const { result } = renderHook(() => useJob(cfg))
  await act(async () => {
    await result.current.start({ n: 1 })
  })
  act(() => result.current.cancel())
  expect(result.current.status).toBe('cancelling')
  await act(async () => {
    await vi.advanceTimersByTimeAsync(29_000)
  })
  expect(result.current.status).toBe('cancelling')
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2_000)
  })
  expect(result.current.status).toBe('error')
  expect(result.current.error?.message).toBe('Cancel requested, but the server is still running this job.')
})

test('a run that finishes while cancelling ends as done', async () => {
  vi.spyOn(api, 'cancelRun').mockResolvedValue({ run_id: 'run1', status: 'running', cancelled: true })
  const cfg = makeCfg({ estimate: vi.fn(async () => ({ est_seconds: 45 })) })
  const { result } = renderHook(() => useJob(cfg))
  await act(async () => {
    await result.current.start({ n: 1 })
  })
  act(() => result.current.cancel())
  await act(async () => {
    FakeWS.last!.emit({ run_id: 'run1', seq: 9, status: 'done', pct: 100, stage: 'done' })
  })
  await waitFor(() => expect(result.current.status).toBe('done'))
})
