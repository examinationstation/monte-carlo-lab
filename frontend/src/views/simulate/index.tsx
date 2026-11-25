import { motion } from 'framer-motion'
import { ProgressBar } from '../../components'
import { CommandBar } from '../CommandBar'
import { EngineParams } from '../EngineParams'
import { SimulateView } from '../SimulateView'
import { useSimulate, type SimRun } from '../useSimulate'
import { useSimContext } from './SimContext'

function SimulateBody({ sim }: { sim: SimRun }) {
  return (
    <div className="flex flex-col gap-3">
      <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
        <CommandBar onRun={sim.run} running={sim.status === 'pending'} />
      </motion.div>
      {sim.status === 'pending' && (
        <ProgressBar
          pct={sim.background ? sim.progress.pct : null}
          stage={sim.background ? sim.progress.stage || 'Running in the background' : 'Running simulation'}
          onCancel={sim.cancel}
          cancelling={sim.cancelling}
        />
      )}
      {sim.cancelled && (
        <p role="status" data-testid="sim-cancelled" className="glass px-4 py-2 text-sm">
          Cancelled. Press Run to start again.
        </p>
      )}
      <EngineParams result={sim.data} />
      <SimulateView sim={sim} />
    </div>
  )
}

function Standalone() {
  return <SimulateBody sim={useSimulate()} />
}

/** Path Fan: the original simulate experience, wrapped for the view registry. */
export default function SimulateRoute() {
  const shared = useSimContext()
  return shared ? <SimulateBody sim={shared} /> : <Standalone />
}
