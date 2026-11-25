import { useEffect } from 'react'
import { api, type Forecast, type ForecastRequest } from '../../api/client'
import { useJob } from '../../api/useJob'
import { useResultStore } from '../../state/resultStore'
import { EmptyState, ErrorState, ProgressBar, Skeleton } from '../../components'
import { ForecastForm } from './ForecastForm'
import { Results } from './Results'

/** Forecast Lab (#/forecast): rolling-origin model comparison with honest significance wording. */
export default function ForecastView() {
  const job = useJob<ForecastRequest, Forecast>({
    estimate: api.forecastEstimate,
    run: api.forecast,
    runBackground: api.forecastBackground,
    fetchResult: (id) => api.run<Forecast>(id) as Promise<Forecast>,
    label: 'Forecast',
  })
  const setLastRunId = useResultStore((s) => s.setLastRunId)
  useEffect(() => {
    if (job.result?.run_id) setLastRunId('forecast', job.result.run_id)
  }, [job.result, setLastRunId])

  const busy = job.status === 'estimating' || job.status === 'running' || job.status === 'cancelling'
  return (
    <div className="grid gap-4" data-testid="forecast-root" style={{ gridTemplateColumns: "minmax(0, 1fr)", minWidth: 0 }}>
      <header>
        <h1 className="text-xl font-semibold">Forecast Lab</h1>
        <p className="text-sm" style={{ color: 'var(--text-dim)' }}>
          Rolling-origin forecasts scored against what actually happened. Research and education only, not investment advice.
          Keyboard: Tab moves between fields; Enter in a field runs the forecast.
        </p>
      </header>
      <ForecastForm busy={busy} onRun={(r) => void job.start(r)} />
      {busy && (
        <>
          <ProgressBar
            pct={job.runId ? job.progress.pct : null}
            stage={job.progress.stage || (job.status === 'estimating' ? 'Estimating' : 'Running forecast')}
            cancelling={job.status === 'cancelling'}
            onCancel={job.cancel}
          />
          <Skeleton lines={5} height={28} label="Running forecast" />
        </>
      )}
      {job.status === 'cancelled' && (
        <div role="status" className="glass p-4 text-sm" data-testid="cancelled">
          Cancelled. Nothing was kept from this run; adjust the settings and run again.
        </div>
      )}
      {job.status === 'error' && job.error && <ErrorState title="Forecast failed" detail={job.error.message} />}
      {job.status === 'idle' && (
        <EmptyState title="No forecast yet" hint="Choose a symbol and models, check the cost estimate, then press Run forecast." />
      )}
      {job.status === 'done' && job.result && <Results f={job.result} />}
    </div>
  )
}
