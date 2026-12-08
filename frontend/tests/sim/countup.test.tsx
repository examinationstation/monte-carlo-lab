import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { setCountUpInTest, useCountUp } from '../../src/components'

afterEach(() => {
  cleanup()
  setCountUpInTest(false)
  vi.restoreAllMocks()
})

describe('count up', () => {
  test('the tween runs to exactly the target, then stops', async () => {
    setCountUpInTest(true)
    let t = 0
    vi.spyOn(performance, 'now').mockImplementation(() => t)
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => setTimeout(() => { t += 100; cb(t) }, 0) as unknown as number)
    const { result } = renderHook(() => useCountUp(102, true))
    await act(async () => { await new Promise((r) => setTimeout(r, 300)) })
    expect(result.current).toBe(102)
  })

  test('in tests it is off by default: the value is the target at once', () => {
    const { result } = renderHook(() => useCountUp(55, true))
    expect(result.current).toBe(55)
  })
})
