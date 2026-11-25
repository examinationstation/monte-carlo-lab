import { createContext, useContext } from 'react'
import type { SimRun } from '../useSimulate'

/**
 * The shell owns the simulate mutation so a run (and its result) survives switching views.
 * The simulate view falls back to its own useSimulate() when rendered without the shell.
 */
export const SimContext = createContext<SimRun | null>(null)
export const useSimContext = () => useContext(SimContext)
