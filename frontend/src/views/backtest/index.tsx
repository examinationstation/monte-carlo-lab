import { useCallback, useEffect, useState } from 'react'
import { api, ApiError, type BacktestRequest, type BacktestResult } from '../../api/client'
import { useJob } from '../../api/useJob'
import { EmptyState, ErrorState, ProgressBar, Skeleton } from '../../components'
import { useResultStore } from '../../state/resultStore'
import { BacktestForm } from './BacktestForm'
import Results from './Results'
import {
  buildRequest, initialForm, parseModes, parseScenarios, parseStrategies,
  type FormState, type ModeInfo, type ScenarioInfo, type StrategyInfo,
} from './formModel'

interface Catalogue {
  strategies: StrategyInfo[]
  modes: ModeInfo[]
  scenarios: ScenarioInfo[]
}

/** Backtest Studio (#/backtest). Local shortcut: Ctrl+Enter in the form runs the backtest. */
export default function BacktestView() {
  const [cat, setCat] = useState<Catalogue | null>(null)
  const [catError, setCatError] = useState<string | null>(null)
  const [form, setForm] = useState<FormState | null>(null)
  const [formErrors, setFormErrors] = useState<string[]>([])
  const setLastRunId = useResultStore((s) => s.setLastRunId)

  const job = useJob<BacktestRequest, BacktestResult>({
    estimate: api.backtestEstimate,
    run: api.backtest,
    runBackground: api.backtestBackground,
    fetchResult: (id) => api.run<BacktestResult>(id) as Promise<BacktestResult>,
    label: 'Backtest',
  })

  const load = useCallback(() => {
    setCatError(null)
    Promise.all([api.backtestStrategies(), api.backtestModes(), api.backtestScenarios().catch(() => [])])
      .then(([s, m, sc]) => {
        const strategies = parseStrategies(s)
        const modes = parseModes(m)
        setCat({ strategies, modes, scenarios: parseScenarios(sc) })
        setForm((f) => f ?? initialForm(strategies, modes))
      })
      .catch((e: unknown) => setCatError(e instanceof ApiError ? e.message : e instanceof Error ? e.message : String(e)))
  }, [])
  useEffect(load, [load])

  useEffect(() => {
    if (job.status === 'done' && job.result) setLastRunId('backtest', job.result.run_id)
  }, [job.status, job.result, setLastRunId])

  const run = () => {
    if (!cat || !form) return
    const b = buildRequest(form, cat.strategies, cat.modes)
    setFormErrors(b.errors)
    if (b.req) void job.start(b.req)
  }

  if (catError) return <ErrorState title="Could not load strategies and modes" detail={catError} onRetry={load} />
  if (!cat || !form) return <Skeleton lines={6} height={24} label="Loading strategies and modes" />
  if (cat.strategies.length === 0 || cat.modes.length === 0) {
    return <EmptyState title="No strategies available" hint="The backend returned an empty strategy or mode list." />
  }

  const busy = job.status === 'estimating' || job.status === 'running' || job.status === 'cancelling'
  return (
    <div className="flex flex-col gap-3" data-testid="backtest-view" onKeyDown={(e) => { if (e.ctrlKey && e.key === 'Enter' && !busy) run() }}>
      <header>
        <h1 className="text-lg font-semibold">Backtest Studio</h1>
        <p className="text-xs" style={{ color: 'var(--text-dim)' }}>
          Research and education tool, not investment advice. Shortcut: Ctrl+Enter runs the backtest.
        </p>
      </header>
      <BacktestForm form={form} setForm={setForm} strategies={cat.strategies} modes={cat.modes} scenarios={cat.scenarios} onRun={run} running={busy} />
      {formErrors.length > 0 && (
        <ErrorState title="Check the form" detail={formErrors.join(' ')} />
      )}
      {busy && (
        <>
          <ProgressBar pct={job.status === 'running' ? job.progress.pct : null} stage={job.status === 'estimating' ? 'Estimating' : job.progress.stage || 'Running'} cancelling={job.status === 'cancelling'} onCancel={job.cancel} />
          <Skeleton lines={4} height={40} label="Running backtest" />
        </>
      )}
      {job.status === 'cancelled' && (
        <div role="status" className="glass p-4 text-sm font-semibold" data-testid="cancelled">
          Cancelled
        </div>
      )}
      {job.status === 'error' && job.error && <ErrorState title="Backtest failed" detail={job.error.message} onRetry={run} />}
      {job.status === 'idle' && formErrors.length === 0 && (
        <EmptyState title="No backtest yet" hint="Pick a strategy and a validation mode, then press Run backtest. Walk-forward, purged k-fold and CPCV report out-of-sample results." />
      )}
      {job.status === 'done' && job.result && <Results r={job.result} />}
    </div>
  )
}
