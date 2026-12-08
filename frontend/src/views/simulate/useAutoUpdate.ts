import { useCallback, useEffect, useRef, useState } from 'react'
import type { SimResult } from '../../api/client'
import { SNAPSHOT } from '../../snapshot/replay'
import { MAX_CELLS, MULTI_ASSET_ENGINE, useSimStore } from '../../state/simStore'
import { BIG_CELLS, type SimRun } from '../useSimulate'

/** Quiet time after the last committed change before a re run starts. */
export const AUTO_UPDATE_MS = 400

/** True when the form's request is small enough to run right away and valid (never a background sized run). */
export function mayAutoRun(): boolean {
  const s = useSimStore.getState()
  const multi = s.engine === MULTI_ASSET_ENGINE
  if (multi && s.copulaSymbols.length < 1) return false
  const assets = multi ? 1 + s.copulaSymbols.length : 1
  const cells = s.n_paths * s.horizon
  return cells <= BIG_CELLS && cells * assets <= MAX_CELLS
}

/** Keeps the previous result while a new run is in flight, so the inputs and the chart never go blank. */
export function useLastResult(data: SimResult | undefined): SimResult | undefined {
  const ref = useRef<SimResult | undefined>(undefined)
  if (data) ref.current = data
  return data ?? ref.current
}

/**
 * Auto update: `onCommit` (called after a committed input change, never while dragging or typing) re runs the simulation
 * 400 ms after the last commit: the run in flight is cancelled first, then `sim.run()` is called, the same path as the Run
 * button. It never runs before the first result, never when automatic updates are off or the replay is a snapshot, and
 * never for a run that would go to the background; then `stale` is true and the form shows "Inputs changed, run to update".
 */
export function useAutoUpdate(sim: SimRun, hasResult: boolean): { onCommit: () => void; stale: boolean } {
  const autoUpdate = useSimStore((s) => s.autoUpdate)
  const [stale, setStale] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latest = useRef({ sim, hasResult, auto: autoUpdate && !SNAPSHOT })
  latest.current = { sim, hasResult, auto: autoUpdate && !SNAPSHOT }

  const clear = () => {
    if (timer.current != null) clearTimeout(timer.current)
    timer.current = null
  }
  const onCommit = useCallback(() => {
    if (!latest.current.hasResult) return
    clear()
    if (!latest.current.auto) {
      setStale(true)
      return
    }
    timer.current = setTimeout(() => {
      timer.current = null
      if (!mayAutoRun()) {
        setStale(true)
        return
      }
      const cur = latest.current.sim
      if (cur.status === 'pending') cur.cancel()
      cur.run()
    }, AUTO_UPDATE_MS)
  }, [])

  // A run that starts (by hand or automatic) makes the inputs current again.
  useEffect(() => {
    if (sim.status === 'pending') {
      clear()
      setStale(false)
    }
  }, [sim.status])
  useEffect(() => clear, [])
  return { onCommit, stale }
}
