import { useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { plainWords } from '../../lib/words'
import { fmtInt } from '../../lib/format'
import { Button, Notice, PageHeader, JobProgress, SampleBadge, useIsMobile } from '../../components'
import { engineLabel } from '../useEngines'
import { EngineParams } from '../EngineParams'
import { SimulateView } from '../SimulateView'
import { useSimStore } from '../../state/simStore'
import { useSimulate, type SimRun } from '../useSimulate'
import { SimForm } from './SimForm'
import { useSimContext } from './SimContext'
import { useAutoUpdate, useLastResult } from './useAutoUpdate'

function SimulateBody({ sim }: { sim: SimRun }) {
  const last = useLastResult(sim.data)
  const { onCommit, stale } = useAutoUpdate(sim, !!last)
  const mobile = useIsMobile()
  const [editing, setEditing] = useState(false)
  const symbol = useSimStore((s) => s.symbol)
  const engine = useSimStore((s) => s.engine)
  const horizon = useSimStore((s) => s.horizon)
  const nPaths = useSimStore((s) => s.n_paths)
  // On a phone the inputs fold into a summary row once there is a result.
  const collapsed = mobile && !!last && !editing
  const showProgress = sim.status === 'pending' && (sim.background || !last)

  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader view="simulate" chips={last?.data.is_sample ? <SampleBadge /> : undefined} />
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[288px_minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)]">
        <div className="grid min-w-0 gap-4">
          {mobile && last && (
            <div className="card flex items-center justify-between gap-3" data-testid="inputs-summary">
              <p className="min-w-0 text-sm text-ink-2">
                {symbol} · {engineLabel(engine)} · {fmtInt(horizon)} days · {fmtInt(nPaths)} paths
              </p>
              <Button size="sm" icon={SlidersHorizontal} aria-expanded={!collapsed} onClick={() => setEditing(!editing)}>
                {editing ? 'Hide inputs' : 'Edit inputs'}
              </Button>
            </div>
          )}
          <div hidden={collapsed} className="min-w-0">
            <SimForm onRun={sim.run} running={sim.status === 'pending'} result={last} onCommit={onCommit} stale={stale} extra={<EngineParams result={last} bare exclude={['mu', 'sigma']} />} />
          </div>
        </div>
        <div className="grid min-w-0 gap-4">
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
