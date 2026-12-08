import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { useLastResult } from '../../src/views/simulate/useAutoUpdate'
import { initialSimState, useSimStore } from '../../src/state/simStore'
import type { SimResult } from '../../src/api/client'
import { fixture } from './helpers'

beforeEach(() => useSimStore.setState({ ...initialSimState, symbol: 'SPY', engine: 'gbm' }))
afterEach(cleanup)

test('typing a new ticker keeps the last chart (the symbol in the store changes on every keystroke)', () => {
  const res = fixture()
  const { result, rerender } = renderHook(({ d }: { d: SimResult | undefined }) => useLastResult(d), { initialProps: { d: res } })
  rerender({ d: undefined })
  useSimStore.setState({ symbol: 'Q' })
  rerender({ d: undefined })
  expect(result.current).toBe(res)
})

test('changing the engine drops the kept result', () => {
  const res = fixture()
  const { result, rerender } = renderHook(({ d }: { d: SimResult | undefined }) => useLastResult(d), { initialProps: { d: res } })
  rerender({ d: undefined })
  useSimStore.setState({ engine: 'merton' })
  rerender({ d: undefined })
  expect(result.current).toBeUndefined()
})
