import { CircleSlash, Rocket, SlidersHorizontal, TrendingUp } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { api, type Forecast, type ForecastRequest } from '../../api/client'
import { useJob } from '../../api/useJob'
import { useResultStore } from '../../state/resultStore'
import { EmptyState, ErrorState, JobProgress, Notice, PageHeader, Section, Skeleton } from '../../components'
import { plainWords } from '../../lib/words'
import { friendlyError } from '../simulate/friendlyError'
import { ForecastForm } from './ForecastForm'
import { Results } from './Results'

/** A small real run for the empty state quick start: Random Walk and Drift on SPY, 6 origins. */
export const QUICK_REQUEST: ForecastRequest = {
  data: { symbol: 'SPY' },
  models: ['random_walk', 'drift'],
  engines: [],
  horizon_days: 5,
  holdout_days: 60,
  step: 10,
  conformal: false,
  n_samples: 300,
  max_origins: 6,
}

/** Forecast Lab (#/forecast): rolling origin model comparison with honest significance wording. */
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
  const [estSeconds, setEstSeconds] = useState<number | null>(null)
  const onEstimate = useCallback((s: number | null) => setEstSeconds(s), [])

  const busy = job.status === 'estimating' || job.status === 'running' || job.status === 'cancelling'
  return (
    <div className="grid min-w-0 gap-5" data-testid="forecast-root" style={{ gridTemplateColumns: 'minmax(0, 1fr)', minWidth: 0 }}>
      <PageHeader view="forecast" />
      <Section id="settings" title="Setup" icon={SlidersHorizontal} reveal={false}>
        <ForecastForm busy={busy} onRun={(r) => void job.start(r)} onEstimate={onEstimate} />
      </Section>
      {busy && (
        <>
          <JobProgress
            label="Forecast"
            pct={job.runId ? job.progress.pct : null}
            stage={plainWords(job.progress.stage, false) || (job.status === 'estimating' ? 'Estimating' : 'Running forecast')}
            estSeconds={estSeconds ?? undefined}
            cancelling={job.status === 'cancelling'}
            onCancel={job.cancel}
          />
          <Skeleton lines={5} height={28} label="Running forecast" />
        </>
      )}
      {job.status === 'cancelled' && (
        <Notice icon={CircleSlash} testId="cancelled">
          Cancelled. Nothing was kept; adjust and run again.
        </Notice>
      )}
      {job.status === 'error' && job.error && <ErrorState title="Forecast failed" detail={friendlyError(job.error.message)} />}
      {job.status === 'idle' && (
        <EmptyState
          icon={TrendingUp}
          title="No forecast yet"
          hint="Pick a ticker and models, then run. Random Walk is the baseline most models fail to beat."
          actions={[{ label: 'Try SPY, Random Walk and Drift', icon: Rocket, onClick: () => void job.start(QUICK_REQUEST) }]}
        />
      )}
      {job.status === 'done' && job.result && <Results f={job.result} />}
    </div>
  )
}
