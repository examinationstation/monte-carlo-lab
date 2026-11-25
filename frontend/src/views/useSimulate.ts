import { useCallback, useRef } from 'react'
import { api, ApiError, type Estimate, type SimRequest, type SimResult } from '../api/client'
import { useJob, type JobProgress } from '../api/useJob'
import { useSimStore } from '../state/simStore'

/** Client heuristic used when POST /simulate/estimate is missing (404) or fails: above this many cells, go background. */
export const BIG_CELLS = 5e6

/** Estimates above this many seconds run in the background (estimates can be optimistic, so lower than the default 20). */
export const SYNC_MAX_SECONDS = 10

export interface SimRun {
  status: 'idle' | 'pending' | 'error' | 'success'
  data: SimResult | undefined
  error: ApiError | null
  /** Run with the current form state. */
  run: () => void
  /** Re-send the last request (used by the error panel's Retry). */
  retry: () => void
  /** Cancel the run in flight (aborts a sync request or cancels the background job). */
  cancel: () => void
  /** True for a run that went to the background (progress and Cancel are meaningful). */
  background: boolean
  /** True while a cancel request has been sent but the run has not ended yet. */
  cancelling: boolean
  /** True when the last run ended by cancel (not an error). */
  cancelled: boolean
  progress: JobProgress
}

/** Runs above BIG_CELLS ask POST /simulate/estimate; on 404 (older backend) or any failure they go to the background. */
export async function estimateSimulate(req: SimRequest, signal?: AbortSignal): Promise<Estimate> {
  const cells = (req.n_paths ?? 0) * (req.horizon_days ?? 0)
  // Small runs go straight to the sync endpoint (no extra round trip); if the server still judges one
  // too slow it answers 422 'use background=true' and useJob switches over.
  if (cells <= BIG_CELLS) return { est_seconds: 0, cells }
  try {
    const e = await api.simulateEstimate(req, signal)
    if (e && Number.isFinite(e.est_seconds)) return e
  } catch (err) {
    if (signal?.aborted) throw err
    // 404 or anything else: the sync run reports the real error itself.
  }
  return { est_seconds: 60, cells }
}

/** One job shared by the command bar (run) and the view (render). Lives in App. */
export function useSimulate(): SimRun {
  const last = useRef<SimRequest | null>(null)
  const job = useJob<SimRequest, SimResult>({
    estimate: estimateSimulate,
    run: api.simulate,
    runBackground: api.simulateBackground,
    fetchResult: (id) => api.run<SimResult>(id) as Promise<SimResult>,
    label: 'Simulating',
    syncMaxSeconds: SYNC_MAX_SECONDS,
  })
  const { start } = job
  const go = useCallback(
    (req: SimRequest) => {
      last.current = req
      void start(req)
    },
    [start],
  )
  const status: SimRun['status'] =
    job.status === 'estimating' || job.status === 'running' || job.status === 'cancelling'
      ? 'pending'
      : job.status === 'done'
        ? 'success'
        : job.status === 'error'
          ? 'error'
          : 'idle'
  return {
    status,
    data: job.result,
    error: job.error,
    run: () => go(useSimStore.getState().toRequest()),
    retry: () => go(last.current ?? useSimStore.getState().toRequest()),
    cancel: job.cancel,
    background: job.runId != null,
    cancelling: job.status === 'cancelling',
    cancelled: job.status === 'cancelled',
    progress: job.progress,
  }
}
