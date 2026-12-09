import { useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { plainWords } from '../../lib/words'
import { Button, Notice, PageHeader, JobProgress, SampleBadge, useIsMobile } from '../../components'
import { EngineParams } from '../EngineParams'
import { SimulateView } from '../SimulateView'
import { useSimulate, type SimRun } from '../useSimulate'
import { CompareBar } from './CompareBar'
import { MobileSwitch, type MobileTab } from './MobileSwitch'
import { ResultSummary } from './ResultSummary'
import { SimForm } from './SimForm'
import { useSimContext } from './SimContext'
import { useAutoUpdate, useLastResult } from './useAutoUpdate'
import { useSimShortcuts } from './useSimShortcuts'
import { rejectedWord, useUrlSync } from './useUrlSync'

function SimulateBody({ sim }: { sim: SimRun }) {
  const last = useLastResult(sim.data)
  const { onCommit, onLive, stale } = useAutoUpdate(sim, !!last)
  const mobile = useIsMobile()
  const url = useUrlSync(sim)
  useSimShortcuts({ run: sim.run, running: sim.status === 'pending', onReset: onCommit })

  // Phone: one of the two halves at a time. The first run switches to the results; later runs leave the choice alone.
  const [tab, setTab] = useState<MobileTab | null>(null)
  const tabNow: MobileTab = tab ?? (last ? 'results' : 'inputs')
  const [seenStatus, setSeenStatus] = useState(sim.status)
  if (seenStatus !== sim.status) {
    setSeenStatus(sim.status)
    if (sim.status === 'pending' && !last) setTab('results')
  }
  const showInputs = !mobile || tabNow === 'inputs'
  const showResults = !mobile || tabNow === 'results'
  const showProgress = sim.status === 'pending' && (sim.background || !last)

  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader view="simulate" chips={last?.data.is_sample ? <SampleBadge /> : undefined} />
      {mobile && <MobileSwitch value={tabNow} onChange={setTab} />}
      {url.rejected.length > 0 && (
        <Notice tone="warning" icon={TriangleAlert} testId="url-rejected">
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span>These link settings were not valid and were ignored: {url.rejected.map(rejectedWord).join(', ')}.</span>
            <Button size="sm" variant="ghost" onClick={url.dismiss}>
              Dismiss
            </Button>
          </span>
        </Notice>
      )}
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[288px_minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)]">
        <div hidden={!showInputs} className="min-w-0">
          <SimForm
            onRun={sim.run}
            running={sim.status === 'pending'}
            result={last}
            onCommit={onCommit}
            onLive={onLive}
            stale={stale}
            advancedSignal={url.applied}
            extra={<EngineParams result={last} bare exclude={['mu', 'sigma']} />}
          />
        </div>
        <div hidden={!showResults} id="sim-results" className="min-w-0">
          <div className="grid min-w-0 gap-4">
            <CompareBar result={last} />
            {showProgress && (
              <JobProgress
                label="Simulation"
                pct={sim.background ? sim.progress.pct : null}
                stage={sim.background ? plainWords(sim.progress.stage) || 'Running in the background' : 'Running simulation'}
                onCancel={sim.cancel}
                cancelling={sim.cancelling}
              />
            )}
            {sim.cancelled && <Notice testId="sim-cancelled">Cancelled. Press Run to start again.</Notice>}
            <SimulateView sim={sim} last={last} />
          </div>
        </div>
      </div>
      {mobile && last && tabNow === 'inputs' && (
        <ResultSummary
          r={last}
          onShow={() => {
            setTab('results')
            document.getElementById('sim-results')?.scrollIntoView?.({ block: 'start' })
          }}
        />
      )}
    </div>
  )
}

function Standalone() {
  return <SimulateBody sim={useSimulate()} />
}

/** Path Fan: the simulate experience, wrapped for the view registry. */
export default function SimulateRoute() {
  const shared = useSimContext()
  return shared ? <SimulateBody sim={shared} /> : <Standalone />
}
