import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ApiError,
  api,
  isRunStatusBody,
  type Estimate,
  type JobAccepted,
  type ProgressMsg,
  type RunStatus,
} from './client'
import { SNAPSHOT } from '../snapshot/replay'
import { useResultStore } from '../state/resultStore'

export type JobStatus = 'idle' | 'estimating' | 'running' | 'cancelling' | 'done' | 'error' | 'cancelled'

export interface JobProgress {
  pct: number
  stage: string
}

export interface JobConfig<TReq, TRes> {
  /** POST .../estimate. Optional: without it the sync endpoint is tried and a 422 'background' switches over. */
  estimate?: (req: TReq, signal?: AbortSignal) => Promise<Estimate>
  /** Synchronous run: resolves with the result. */
  run: (req: TReq, signal?: AbortSignal) => Promise<TRes>
  /** Same endpoint with ?background=true. */
  runBackground: (req: TReq, signal?: AbortSignal) => Promise<JobAccepted>
  /** GET /runs/{id} once the job is done. Defaults to api.run. */
  fetchResult?: (runId: string) => Promise<TRes>
  /** Estimated seconds above which the job goes to the background. Default 20. */
  syncMaxSeconds?: number
  /** Polling period when the WebSocket is unavailable. Default 1000 ms. */
  pollMs?: number
  /** Shown in the header job indicator. */
  label?: string
}

export interface JobHandle<TReq, TRes> {
  start: (req: TReq) => Promise<void>
  cancel: () => void
  reset: () => void
  status: JobStatus
  progress: JobProgress
  result: TRes | undefined
  error: ApiError | null
  runId: string | null
}

const TERMINAL: RunStatus[] = ['done', 'error', 'cancelled']
const isCancelMsg = (m?: string | null) => !!m && /cancel/i.test(m)
/** After a cancel request, how long we wait for the run to end before reporting a stuck cancel. */
export const CANCEL_GRACE_MS = 30_000
/** Consecutive failed polls (network or 5xx) tolerated before the job is reported as failed. */
export const POLL_MAX_FAILURES = 3
const wantsBackground = (e: unknown) => e instanceof ApiError && e.status === 422 && /background/i.test(e.message)

function wsUrl(runId: string): string {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws'
  return `${proto}://${location.host}/api/progress/${encodeURIComponent(runId)}`
}

/**
 * Estimate, then run synchronously or in the background (WS /progress with a 1 s polling fallback).
 * Cancel aborts a sync request or POSTs /runs/{id}/cancel for a background one.
 */
export function useJob<TReq, TRes>(config: JobConfig<TReq, TRes>): JobHandle<TReq, TRes> {
  const cfg = useRef(config)
  cfg.current = config
  const [status, setStatus] = useState<JobStatus>('idle')
  const [progress, setProgress] = useState<JobProgress>({ pct: 0, stage: '' })
  const [result, setResult] = useState<TRes | undefined>()
  const [error, setError] = useState<ApiError | null>(null)
  const [runId, setRunId] = useState<string | null>(null)

  const token = useRef(0) // bumped by start/cancel/reset/unmount: stale callbacks check it
  const abort = useRef<AbortController | null>(null)
  const ws = useRef<WebSocket | null>(null)
  const poll = useRef<ReturnType<typeof setInterval> | null>(null)
  const idRef = useRef<string | null>(null)
  const cancelTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const setActiveJob = useResultStore((s) => s.setActiveJob)

  const teardown = useCallback(() => {
    abort.current?.abort()
    abort.current = null
    if (ws.current) {
      ws.current.onclose = null
      ws.current.onerror = null
      ws.current.onmessage = null
      try {
        ws.current.close()
      } catch {
        /* already closed */
      }
      ws.current = null
    }
    if (poll.current) clearInterval(poll.current)
    poll.current = null
    if (cancelTimer.current) clearTimeout(cancelTimer.current)
    cancelTimer.current = null
  }, [])

  useEffect(
    () => () => {
      token.current++
      teardown()
      setActiveJob(null)
    },
    [teardown, setActiveJob],
  )

  const start = useCallback(
    async (req: TReq) => {
      teardown()
      const my = ++token.current
      const live = () => token.current === my
      const ctl = new AbortController()
      abort.current = ctl
      idRef.current = null
      setRunId(null)
      setResult(undefined)
      setError(null)
      setProgress({ pct: 0, stage: '' })
      setStatus('estimating')
      const label = cfg.current.label ?? 'Job'
      setActiveJob({ label, pct: null })

      const finish = (s: JobStatus, err: ApiError | null = null) => {
        if (!live()) return
        teardown()
        setActiveJob(null)
        setError(err)
        setStatus(s)
      }
      const fail = (e: unknown) => {
        if (!live()) return
        if (e instanceof ApiError && e.status === 409 && isCancelMsg(e.message)) {
          finish('cancelled')
          return
        }
        finish('error', e instanceof ApiError ? e : new ApiError(0, e instanceof Error ? e.message : String(e)))
      }
      const complete = async (id: string) => {
        try {
          const res = cfg.current.fetchResult ? await cfg.current.fetchResult(id) : ((await api.run(id)) as TRes)
          if (!live()) return
          setResult(res)
          finish('done')
        } catch (e) {
          fail(e)
        }
      }
      const onTerminal = (s: RunStatus, message: string | null | undefined, id: string) => {
        if (!live()) return
        if (s === 'done') void complete(id)
        else if (s === 'cancelled' || isCancelMsg(message)) finish('cancelled')
        else finish('error', new ApiError(500, message || 'Run failed.'))
      }

      const goBackground = async () => {
        let acc: JobAccepted
        try {
          acc = await cfg.current.runBackground(req, ctl.signal)
        } catch (e) {
          fail(e)
          return
        }
        if (!live()) return
        idRef.current = acc.run_id
        setRunId(acc.run_id)
        setStatus('running')
        let settled = false // a terminal status was seen (poll or socket): never poll again
        let failures = 0
        let busy = false
        const startPolling = () => {
          if (poll.current || settled || !live()) return
          const stopPolling = () => {
            if (poll.current) clearInterval(poll.current)
            poll.current = null
          }
          const tick = async () => {
            if (busy) return
            busy = true
            try {
              const r = await api.run(acc.run_id)
              if (!live()) return
              failures = 0
              if (isRunStatusBody(r)) {
                if (TERMINAL.includes(r.status)) {
                  settled = true
                  stopPolling() // the result is fetched once, however slow that fetch is
                  onTerminal(r.status, r.message, acc.run_id)
                }
              } else {
                settled = true
                stopPolling()
                setResult(r as TRes)
                finish('done')
              }
            } catch (e) {
              if (!live()) return
              // Network blips and 5xx (a backend restart) are retried; 404 and other 4xx are fatal.
              const retryable = !(e instanceof ApiError) || e.status === 0 || e.status >= 500
              failures++
              if (retryable && failures < POLL_MAX_FAILURES) return
              settled = true
              stopPolling()
              fail(e)
            } finally {
              busy = false
            }
          }
          poll.current = setInterval(() => void tick(), cfg.current.pollMs ?? 1000)
        }
        // A snapshot build has no live server: progress comes from the recorded run status.
        if (typeof WebSocket === 'undefined' || SNAPSHOT) {
          startPolling()
          return
        }
        let socket: WebSocket
        try {
          socket = new WebSocket(wsUrl(acc.run_id))
        } catch {
          startPolling()
          return
        }
        ws.current = socket
        let terminal = false
        socket.onmessage = (ev) => {
          if (!live()) return
          let m: ProgressMsg
          try {
            m = JSON.parse(String(ev.data)) as ProgressMsg
          } catch {
            return
          }
          if (TERMINAL.includes(m.status)) {
            terminal = true
            settled = true
            onTerminal(m.status, m.message, acc.run_id)
          } else {
            setProgress({ pct: m.pct, stage: m.stage })
            setActiveJob({ label, pct: m.pct })
          }
        }
        const lost = () => {
          if (!terminal && live()) startPolling()
        }
        socket.onerror = lost
        socket.onclose = lost
      }

      try {
        let seconds = 0
        if (cfg.current.estimate) seconds = (await cfg.current.estimate(req, ctl.signal)).est_seconds
        if (!live()) return
        if (seconds > (cfg.current.syncMaxSeconds ?? 20)) {
          await goBackground()
          return
        }
        setStatus('running')
        try {
          const res = await cfg.current.run(req, ctl.signal)
          if (!live()) return
          setResult(res)
          finish('done')
        } catch (e) {
          if (!live()) return
          if (wantsBackground(e)) await goBackground()
          else fail(e)
        }
      } catch (e) {
        fail(e)
      }
    },
    [teardown, setActiveJob],
  )

  const cancel = useCallback(() => {
    const id = idRef.current
    if (id) {
      // Background run: ask the server; the terminal WS/poll message flips the status.
      if (cancelTimer.current) return // already cancelling
      setStatus('cancelling')
      const my = token.current
      cancelTimer.current = setTimeout(() => {
        if (token.current !== my) return
        token.current++
        teardown()
        setActiveJob(null)
        setError(new ApiError(0, 'Cancel requested, but the server is still running this job.'))
        setStatus('error')
      }, CANCEL_GRACE_MS)
      api.cancelRun(id).catch(() => {
        /* the stream still reports the real outcome */
      })
      return
    }
    // Sync run (or still estimating): abort the request.
    token.current++
    teardown()
    setActiveJob(null)
    setStatus('cancelled')
  }, [teardown, setActiveJob])

  const reset = useCallback(() => {
    token.current++
    teardown()
    idRef.current = null
    setActiveJob(null)
    setStatus('idle')
    setResult(undefined)
    setError(null)
    setRunId(null)
    setProgress({ pct: 0, stage: '' })
  }, [teardown, setActiveJob])

  return { start, cancel, reset, status, progress, result, error, runId }
}
