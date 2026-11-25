import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError, type SimRequest, type SimResult } from '../../api/client'

export interface RunSpec {
  key: string
  req: SimRequest
}

export type SeqStatus = 'idle' | 'running' | 'done' | 'error' | 'cancelled'

export interface SequentialRuns {
  status: SeqStatus
  /** Runs finished / runs requested. */
  progress: { done: number; total: number }
  /** Results by spec key, in the order they finished. */
  results: Record<string, SimResult>
  error: ApiError | null
  start: (specs: RunSpec[]) => Promise<void>
  cancel: () => void
  reset: () => void
}

/** Runs /simulate calls one after another with progress and cancel (cancel aborts the in-flight request). */
export function useSequentialRuns(): SequentialRuns {
  const [status, setStatus] = useState<SeqStatus>('idle')
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [results, setResults] = useState<Record<string, SimResult>>({})
  const [error, setError] = useState<ApiError | null>(null)
  const token = useRef(0)
  const ctl = useRef<AbortController | null>(null)

  useEffect(
    () => () => {
      token.current++
      ctl.current?.abort()
    },
    [],
  )

  const start = useCallback(async (specs: RunSpec[]) => {
    ctl.current?.abort()
    const my = ++token.current
    const c = new AbortController()
    ctl.current = c
    setStatus('running')
    setError(null)
    setResults({})
    setProgress({ done: 0, total: specs.length })
    const acc: Record<string, SimResult> = {}
    for (let i = 0; i < specs.length; i++) {
      try {
        acc[specs[i].key] = await api.simulate(specs[i].req, c.signal)
      } catch (e) {
        if (token.current !== my) return // cancelled or superseded: cancel() already set the state
        setError(e instanceof ApiError ? e : new ApiError(0, e instanceof Error ? e.message : String(e)))
        setStatus('error')
        return
      }
      if (token.current !== my) return
      setResults({ ...acc })
      setProgress({ done: i + 1, total: specs.length })
    }
    setStatus('done')
  }, [])

  const cancel = useCallback(() => {
    token.current++
    ctl.current?.abort()
    setStatus('cancelled')
  }, [])

  const reset = useCallback(() => {
    token.current++
    ctl.current?.abort()
    setStatus('idle')
    setResults({})
    setError(null)
    setProgress({ done: 0, total: 0 })
  }, [])

  return { status, progress, results, error, start, cancel, reset }
}
