import { motion } from 'framer-motion'
import { SlidersHorizontal } from 'lucide-react'
import { plainWords } from '../../lib/words'
import { Notice, PageHeader, JobProgress, SampleBadge, Section } from '../../components'
import { EngineParams } from '../EngineParams'
import { SimulateView } from '../SimulateView'
import { useSimulate, type SimRun } from '../useSimulate'
import { SimForm } from './SimForm'
import { useSimContext } from './SimContext'

function SimulateBody({ sim }: { sim: SimRun }) {
  return (
    <div className="grid min-w-0 gap-5" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <PageHeader view="simulate" chips={sim.data?.data.is_sample ? <SampleBadge /> : undefined} />
      <Section id="sim-settings" title="Settings" icon={SlidersHorizontal} reveal={false} className="grid min-w-0 gap-5">
      <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }} className="min-w-0">
        <SimForm onRun={sim.run} running={sim.status === 'pending'} extra={<EngineParams result={sim.data} bare />} />
      </motion.div>
      {sim.status === 'pending' && (
        <JobProgress
          label="Simulation"
          pct={sim.background ? sim.progress.pct : null}
          stage={sim.background ? plainWords(sim.progress.stage) || 'Running in the background' : 'Running simulation'}
          onCancel={sim.cancel}
          cancelling={sim.cancelling}
        />
      )}
      {sim.cancelled && <Notice testId="sim-cancelled">Cancelled. Press Run to start again.</Notice>}
      </Section>
      <SimulateView sim={sim} />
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
