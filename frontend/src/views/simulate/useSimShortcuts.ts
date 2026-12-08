import { toast } from '../../components'
import { MAX_CELLS, MULTI_ASSET_ENGINE, useSimStore, type ViewMode } from '../../state/simStore'
import { useShortcut } from '../../state/shortcuts'
import { pathsInvalid } from './pathsGuard'

const ORDER: ViewMode[] = ['fan', 'paths', 'hist']

/** The next chart view in the cycle Fan, Paths, Histogram. */
export function nextView(v: ViewMode): ViewMode {
  return ORDER[(ORDER.indexOf(v) + 1) % ORDER.length]
}

/** True when the form's inputs may be run right now (the same rules as the Run button, minus the running state). */
export function inputsRunnable(): boolean {
  const s = useSimStore.getState()
  if (pathsInvalid()) return false
  const multi = s.engine === MULTI_ASSET_ENGINE
  const cells = s.n_paths * s.horizon * (multi ? 1 + s.copulaSymbols.length : 1)
  if (cells > MAX_CELLS) return false
  if (multi && s.copulaSymbols.length < 1) return false
  if (multi && s.copulaSymbols.includes(s.symbol.trim().toUpperCase())) return false
  return true
}

/**
 * The simulator's keyboard shortcuts: Ctrl+Enter and R run, Shift+R resets the inputs, V cycles the chart view.
 * Registered while the view is mounted through state/shortcuts. A press runs exactly once.
 */
export function useSimShortcuts({ run, running, onReset }: { run: () => void; running: boolean; onReset?: () => void }): void {
  const doRun = () => {
    if (!running && inputsRunnable()) run()
  }
  useShortcut({ id: 'sim-run-ctrl', keys: 'Ctrl+Enter', label: 'Run the simulation', group: 'Simulator', allowInInputs: true, run: doRun })
  useShortcut({ id: 'sim-run', keys: 'R', label: 'Run the simulation', group: 'Simulator', run: doRun })
  useShortcut({
    id: 'sim-reset',
    keys: 'Shift+R',
    label: 'Reset the inputs',
    group: 'Simulator',
    run: () => {
      useSimStore.getState().resetInputs()
      onReset?.()
      toast('Inputs reset')
    },
  })
  useShortcut({
    id: 'sim-view',
    keys: 'V',
    label: 'Switch the chart view',
    group: 'Simulator',
    run: () => {
      const st = useSimStore.getState()
      st.setViewMode(nextView(st.viewMode))
    },
  })
}
