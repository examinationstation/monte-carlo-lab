import { create } from 'zustand'
import type { RunKind, SimResult } from '../api/client'

export interface ActiveJob {
  label: string
  pct: number | null
}

interface ResultState {
  /** Last successful simulate result: distribution / regime / convergence views read it. */
  lastSim: SimResult | null
  lastRunIds: Partial<Record<RunKind, string>>
  /** Compact indicator shown in the header while a long job runs. */
  activeJob: ActiveJob | null
  setLastSim: (r: SimResult | null) => void
  setLastRunId: (kind: RunKind, id: string) => void
  setActiveJob: (j: ActiveJob | null) => void
}

export const useResultStore = create<ResultState>()((set, get) => ({
  lastSim: null,
  lastRunIds: {},
  activeJob: null,
  setLastSim: (lastSim) => set({ lastSim }),
  setLastRunId: (kind, id) => set({ lastRunIds: { ...get().lastRunIds, [kind]: id } }),
  setActiveJob: (activeJob) => set({ activeJob }),
}))
