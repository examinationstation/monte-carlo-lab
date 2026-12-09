import { useCallback, useEffect, useRef, useState } from 'react'
import type { SimResult } from '../../api/client'
import { SNAPSHOT } from '../../snapshot/replay'
import { MAX_CELLS, MULTI_ASSET_ENGINE, useSimStore } from '../../state/simStore'
import { BIG_CELLS, type SimRun } from '../useSimulate'

/** Quiet time after the last committed change before a re run starts. */
export const AUTO_UPDATE_MS = 400

/** Spacing of live runs during a slider drag. Each result redraws the chart (a 150 to 330 ms main thread task at 10,000 x 252), so runs are kept at least 700 ms apart to hold the frame rate. */
export const LIVE_UPDATE_MS = 700

/** Live updates only run for requests up to this many cells (10,000 paths by 252 days). Larger runs stay commit only. */
export const LIVE_CELLS = 2_520_000

/** True when the form's request is small enough to run right away and valid (never a background sized run). */
export function mayAutoRun(): boolean {
  const s = useSimStore.getState()
  const multi = s.engine === MULTI_ASSET_ENGINE
  if (multi && s.copulaSymbols.length < 1) return false
  const assets = multi ? 1 + s.copulaSymbols.length : 1
  const cells = s.n_paths * s.horizon
  return cells <= BIG_CELLS && cells * assets <= MAX_CELLS
}

/** True when a live (during drag) update may run for the current inputs. */
export function mayLiveRun(): boolean {
  const s = useSimStore.getState()
  return mayAutoRun() && s.n_paths * s.horizon <= LIVE_CELLS
}

/**
 * Keeps the previous result while a new run is in flight, so the inputs and the chart never go blank. The kept result is
 * dropped when the engine in the form no longer matches it (an old chart from another model would sit next to other inputs).
 */
export function useLastResult(data: SimResult | undefined): SimResult | undefined {
  // Only the engine is compared: the symbol in the store changes on every keystroke, and the view already marks a kept
  // result stale while inputs differ, so typing a ticker must not blank the chart.
  const engine = useSimStore((s) => s.engine)
  const [kept, setKept] = useState<SimResult | undefined>(data)
  if (data && data !== kept) setKept(data)
  const same = !!kept && kept.engine === engine
  return data ?? (same ? kept : undefined)
}

const requestKey = () => JSON.stringify(useSimStore.getState().toRequest())

/**
 * Auto update: `onCommit` (called after a committed input change, never while typing) re runs the simulation
 * 400 ms after the last commit: a background run in flight is cancelled first, then `sim.run()` is called, the same path as the Run
 * button. `onLive` (called on every change of a slider drag) does the same at most every LIVE_UPDATE_MS, but only when
 * the request is at most LIVE_CELLS; it returns whether the live path is active so the caller can write the live value to
 * the store. It never runs before the first result, never when automatic updates are off or the replay is a snapshot, and
 * never for a run that would go to the background; then `stale` is true and the form shows "Inputs changed, run to update".
 * A run is skipped when the request equals the one already sent (a drag that ends where it began sends nothing new).
 */
export function useAutoUpdate(sim: SimRun, hasResult: boolean): { onCommit: () => void; onLive: () => boolean; stale: boolean } {
  const autoUpdate = useSimStore((s) => s.autoUpdate)
  const [stale, setStale] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The request of the run in flight, and of the last run that finished well (an error or a cancel leaves it alone).
  const inFlight = useRef<string | null>(null)
  const lastDone = useRef<string | null>(null)
  const liveTimer = useRef(false)
  const latest = useRef({ sim, hasResult, auto: autoUpdate && !SNAPSHOT })
  // The scheduler itself, so a waiting live run can re-arm without the callback reading its own declaration.
  const again = useRef<(ms: number) => void>(() => undefined)
  useEffect(() => {
    latest.current = { sim, hasResult, auto: autoUpdate && !SNAPSHOT }
  })

  const clear = () => {
    if (timer.current != null) clearTimeout(timer.current)
    timer.current = null
    liveTimer.current = false
  }
  const schedule = useCallback((ms: number, live = false) => {
    clear()
    liveTimer.current = live
    timer.current = setTimeout(() => {
      timer.current = null
      liveTimer.current = false
      // A live run never aborts the live run before it: while one is in flight the next waits its turn, so a long drag
      // shows a result about as often as the server answers (and not only when the pointer pauses).
      if (live && latest.current.sim.status === 'pending') {
        again.current(ms)
        return
      }
      if (!mayAutoRun()) {
        setStale(true)
        return
      }
      const cur = latest.current.sim
      // The inputs equal the request already sent and answered (a drag that ended where it began): nothing to send.
      if (cur.status !== 'pending' && lastDone.current !== null && lastDone.current === requestKey()) {
        setStale(false)
        return
      }
      // A synchronous run is replaced by run() itself; only a background job needs a cancel request to free the server.
      if (cur.status === 'pending' && cur.background) cur.cancel()
      cur.run()
    }, ms)
  }, [])
  useEffect(() => {
    again.current = (ms) => schedule(ms, true)
  }, [schedule])
  const onCommit = useCallback(() => {
    if (!latest.current.hasResult) return
    clear()
    if (!latest.current.auto) {
      setStale(true)
      return
    }
    schedule(AUTO_UPDATE_MS)
  }, [schedule])
  const onLive = useCallback((): boolean => {
    const l = latest.current
    if (!l.hasResult || !l.auto) return false
    if (!mayLiveRun()) {
      // The drag went past the live limit: a pending live run must not fire for a request that is now too large.
      if (liveTimer.current) clear()
      return false
    }
    // Throttle, not debounce: a timer already waiting keeps its turn, so a drag that never pauses still sends runs.
    if (!liveTimer.current) schedule(LIVE_UPDATE_MS, true)
    return true
  }, [schedule])

  // A run that starts (by hand or automatic) makes the inputs current again.
  const [seenStatus, setSeenStatus] = useState(sim.status)
  if (seenStatus !== sim.status) {
    setSeenStatus(sim.status)
    if (sim.status === 'pending') setStale(false)
  }
  useEffect(() => {
    if (sim.status === 'pending') {
      clear()
      inFlight.current = requestKey()
    } else if (sim.status === 'success') {
      lastDone.current = inFlight.current
    }
  }, [sim.status])
  useEffect(() => clear, [])
  return { onCommit, onLive, stale }
}
