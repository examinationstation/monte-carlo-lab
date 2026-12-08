import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { applySimQuery, encodeSimQuery, replaceSimQuery, simQueryFromHash } from '../../state/urlState'
import { inputsRunnable } from './useSimShortcuts'
import { useSimStore } from '../../state/simStore'
import type { SimRun } from '../useSimulate'

/** Quiet time after the last change before the address bar is updated. */
export const URL_SYNC_MS = 300

const KEY_WORDS: Record<string, string> = {
  s: 'symbol', e: 'engine', h: 'horizon', n: 'number of paths', seed: 'seed', src: 'source', from: 'start date', to: 'end date',
  tgt: 'target price', stp: 'stop price', anti: 'antithetic draws', qmc: 'quasi Monte Carlo', cs: 'copula symbols', cf: 'copula family',
  v: 'chart view', pct: 'percentile', run: 'run flag',
}

/** A rejected query key in words: `h` becomes "horizon", `p.kappa` becomes "kappa setting". */
export function rejectedWord(key: string): string {
  if (key.startsWith('p.')) return `${key.slice(2).replace(/_/g, ' ')} setting`
  return KEY_WORDS[key] ?? key.replace(/_/g, ' ')
}

/**
 * Keeps the address bar and the inputs in step.
 * - Once on mount, when the hash has a query, it is applied to the store (`applied` then lets the form open its Advanced block).
 * - `run=1` starts one run after that and is removed from the address.
 * - Afterwards every change of the store rewrites the query in place, 300 ms after the last change.
 * Rejected keys are returned so the page can say they were ignored.
 */
export function useUrlSync(sim: SimRun): { rejected: string[]; applied: number; dismiss: () => void } {
  const [state, setState] = useState<{ rejected: string[]; applied: number }>({ rejected: [], applied: 0 })
  const booted = useRef(false)
  const runRef = useRef(sim.run)
  useEffect(() => {
    runRef.current = sim.run
  })
  const wantRun = useRef(false)

  useLayoutEffect(() => {
    if (booted.current) return
    booted.current = true
    const q = simQueryFromHash()
    if (!q) return
    const res = applySimQuery(q)
    wantRun.current = res.run
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState({ rejected: res.rejected, applied: res.applied ? 1 : 0 })
    replaceSimQuery()
  }, [])

  // The run is started from a timer that the cleanup cancels: React StrictMode runs this effect twice in development, and
  // the first pass's run would otherwise be aborted by the view's own cleanup and never restarted.
  useEffect(() => {
    if (!wantRun.current) return
    const id = setTimeout(() => {
      wantRun.current = false
      if (inputsRunnable()) runRef.current()
    }, 0)
    return () => clearTimeout(id)
  }, [])

  // A share link pasted into the address bar while this view is open: apply it (and run it when it says run=1).
  useEffect(() => {
    const onHash = () => {
      const q = simQueryFromHash()
      if (!q || q === encodeSimQuery(useSimStore.getState())) return
      const res = applySimQuery(q)
      setState((st) => ({ rejected: res.rejected, applied: res.applied ? st.applied + 1 : st.applied }))
      replaceSimQuery()
      if (res.run) setTimeout(() => { if (inputsRunnable()) runRef.current() }, 0)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null
    const unsub = useSimStore.subscribe(() => {
      if (t != null) clearTimeout(t)
      t = setTimeout(() => {
        t = null
        replaceSimQuery()
      }, URL_SYNC_MS)
    })
    return () => {
      unsub()
      if (t != null) clearTimeout(t)
    }
  }, [])

  return { rejected: state.rejected, applied: state.applied, dismiss: () => setState((s) => ({ ...s, rejected: [] })) }
}
