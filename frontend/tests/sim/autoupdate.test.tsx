import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { AUTO_UPDATE_MS, mayAutoRun, useAutoUpdate } from '../../src/views/simulate/useAutoUpdate'
import { initialSimState, useSimStore } from '../../src/state/simStore'
import type { SimRun } from '../../src/views/useSimulate'

function fakeSim(status: 'idle' | 'pending' = 'idle', background = false) {
  const run = vi.fn()
  const cancel = vi.fn()
  return { sim: { status, run, cancel, background } as unknown as SimRun, run, cancel }
}

beforeEach(() => {
  vi.useFakeTimers()
  useSimStore.setState({ ...initialSimState })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.resetModules()
  vi.doUnmock('../../src/snapshot/replay')
})

describe('mayAutoRun', () => {
  const set = (p: Partial<typeof initialSimState>) => useSimStore.setState({ ...initialSimState, ...p })
  test('small runs go', () => {
    set({ n_paths: 5000, horizon: 504 })
    expect(mayAutoRun()).toBe(true)
  })
  test('100000 paths at 2520 steps is over the limit: no auto run', () => {
    set({ n_paths: 100000, horizon: 2520 })
    expect(mayAutoRun()).toBe(false)
  })
  test('100000 paths at 500 steps is within the limit but a background run: no auto run', () => {
    set({ n_paths: 100000, horizon: 500 })
    expect(mayAutoRun()).toBe(false)
  })
  test('copula without symbols is invalid: no auto run', () => {
    set({ engine: 'copula', copulaSymbols: [], n_paths: 1000, horizon: 21 })
    expect(mayAutoRun()).toBe(false)
  })
})

describe('useAutoUpdate', () => {
  test('rapid commits run once, 400 ms after the last one', () => {
    const { sim, run } = fakeSim()
    const { result } = renderHook(() => useAutoUpdate(sim, true))
    act(() => result.current.onCommit())
    act(() => { vi.advanceTimersByTime(300) })
    act(() => result.current.onCommit())
    act(() => { vi.advanceTimersByTime(AUTO_UPDATE_MS - 1) })
    expect(run).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(1) })
    expect(run).toHaveBeenCalledTimes(1)
    expect(result.current.stale).toBe(false)
  })

  test('a synchronous run in flight is not cancelled first: run replaces it', () => {
    const { sim, run, cancel } = fakeSim('pending', false)
    const { result } = renderHook(() => useAutoUpdate(sim, true))
    act(() => result.current.onCommit())
    act(() => { vi.advanceTimersByTime(AUTO_UPDATE_MS) })
    expect(cancel).not.toHaveBeenCalled()
    expect(run).toHaveBeenCalledTimes(1)
  })

  test('a background run in flight is cancelled first, then run is called', () => {
    const { sim, run, cancel } = fakeSim('pending', true)
    const order: string[] = []
    cancel.mockImplementation(() => order.push('cancel'))
    run.mockImplementation(() => order.push('run'))
    const { result } = renderHook(() => useAutoUpdate(sim, true))
    act(() => result.current.onCommit())
    act(() => { vi.advanceTimersByTime(AUTO_UPDATE_MS) })
    expect(order).toEqual(['cancel', 'run'])
  })

  test('never before the first result', () => {
    const { sim, run } = fakeSim()
    const { result } = renderHook(() => useAutoUpdate(sim, false))
    act(() => result.current.onCommit())
    act(() => { vi.advanceTimersByTime(2000) })
    expect(run).not.toHaveBeenCalled()
    expect(result.current.stale).toBe(false)
  })

  test('auto update off: no run, the inputs are marked stale', () => {
    useSimStore.getState().setAutoUpdate(false)
    const { sim, run } = fakeSim()
    const { result } = renderHook(() => useAutoUpdate(sim, true))
    act(() => result.current.onCommit())
    act(() => { vi.advanceTimersByTime(2000) })
    expect(run).not.toHaveBeenCalled()
    expect(result.current.stale).toBe(true)
  })

  test('a run too big to auto run marks the inputs stale instead', () => {
    useSimStore.setState({ ...initialSimState, n_paths: 100000, horizon: 500 })
    const { sim, run } = fakeSim()
    const { result } = renderHook(() => useAutoUpdate(sim, true))
    act(() => result.current.onCommit())
    act(() => { vi.advanceTimersByTime(AUTO_UPDATE_MS) })
    expect(run).not.toHaveBeenCalled()
    expect(result.current.stale).toBe(true)
  })

  test('unmounting drops a pending run', () => {
    const { sim, run } = fakeSim()
    const { result, unmount } = renderHook(() => useAutoUpdate(sim, true))
    act(() => result.current.onCommit())
    unmount()
    act(() => { vi.advanceTimersByTime(2000) })
    expect(run).not.toHaveBeenCalled()
  })

  test('a snapshot replay never auto runs', async () => {
    vi.resetModules()
    vi.doMock('../../src/snapshot/replay', async (orig) => ({ ...(await orig<object>()), SNAPSHOT: true }))
    const mod = await import('../../src/views/simulate/useAutoUpdate')
    const { sim, run } = fakeSim()
    const { result } = renderHook(() => mod.useAutoUpdate(sim, true))
    act(() => result.current.onCommit())
    act(() => { vi.advanceTimersByTime(2000) })
    expect(run).not.toHaveBeenCalled()
  })
})
