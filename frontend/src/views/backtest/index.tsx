import { FlaskConical, Play, SlidersHorizontal } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { api, ApiError, type BacktestRequest, type BacktestResult } from '../../api/client'
import { useJob } from '../../api/useJob'
import { Button, EmptyState, ErrorState, JobProgress, Notice, PageHeader, Section, Skeleton } from '../../components'
import { useResultStore } from '../../state/resultStore'
import { plainWords } from '../../lib/words'
import { BacktestForm } from './BacktestForm'
import Results from './Results'
import {
  buildRequest, initParams, initialForm, parseModes, parseScenarios, parseStrategies,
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
  const [estSeconds, setEstSeconds] = useState<number | null>(null)
  const setLastRunId = useResultStore((s) => s.setLastRunId)

  const job = useJob<BacktestRequest, BacktestResult>({
    estimate: async (req, signal) => {
      const e = await api.backtestEstimate(req, signal)
      setEstSeconds(e.est_seconds)
      return e
    },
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

  const run = (f: FormState | null = form) => {
    if (!cat || !f) return
    const b = buildRequest(f, cat.strategies, cat.modes)
    setFormErrors(b.errors)
    if (b.req) void job.start(b.req)
  }

  /** Quick-start: reset to the defaults for SPY with the given strategy and mode, then run it. */
  const quick = (strategy: string, mode: string) => {
    if (!cat) return
    const base = initialForm(cat.strategies, cat.modes)
    const s = cat.strategies.find((x) => x.name === strategy)
    const m = cat.modes.find((x) => x.name === mode)
    const next: FormState = {
      ...base,
      ...(s ? { strategy: s.name, strategyParams: initParams(s.defaults) } : {}),
      ...(m ? { mode: m.name, modeParams: initParams(m.params) } : {}),
    }
    setForm(next)
    run(next)
  }

  if (catError) {
    return (
      <div className="grid min-w-0 gap-4" data-testid="backtest-view">
        <PageHeader view="backtest" />
        <Notice testId="catalogue-error">
          <span role="alert" className="flex flex-wrap items-center gap-3">
            <span>Could not load strategies and modes. Check that the backend is running, then try again.</span>
            <span className="w-full text-xs text-muted" style={{ overflowWrap: 'anywhere' }}>{catError}</span>
            <Button size="sm" onClick={load}>Retry</Button>
          </span>
        </Notice>
      </div>
    )
  }
  if (!cat || !form) return <Skeleton lines={6} height={24} label="Loading strategies and modes" />
  if (cat.strategies.length === 0 || cat.modes.length === 0) {
    return <EmptyState title="No strategies available" hint="The backend returned an empty strategy or mode list." />
  }

  const busy = job.status === 'estimating' || job.status === 'running' || job.status === 'cancelling'
  const has = (kind: 'strategies' | 'modes', name: string) => cat[kind].some((x) => x.name === name)
  const quickActions = [
    ...(has('strategies', 'sma_cross') && has('modes', 'walk_forward')
      ? [{ label: 'Try Walk Forward', icon: Play, variant: 'secondary' as const, onClick: () => quick('sma_cross', 'walk_forward') }]
      : []),
  ]
  return (
    <div
      className="grid min-w-0 gap-4"
      style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}
      data-testid="backtest-view"
      onKeyDown={(e) => {
        if (e.ctrlKey && e.key === 'Enter' && !busy) run()
      }}
    >
      <PageHeader view="backtest" />
      <Section id="settings" title="Setup" icon={SlidersHorizontal} reveal={false}>
        <BacktestForm form={form} setForm={setForm} strategies={cat.strategies} modes={cat.modes} scenarios={cat.scenarios} onRun={() => run()} running={busy} estSeconds={estSeconds} />
      </Section>
      {formErrors.length > 0 && <ErrorState title="Check the form" detail={formErrors.join(' ')} />}
      {busy && (
        <>
          <JobProgress
            label="Backtest"
            pct={job.status === 'running' ? job.progress.pct : null}
            stage={job.status === 'estimating' ? 'Estimating' : plainWords(job.progress.stage, false) || 'Running'}
            estSeconds={estSeconds}
            cancelling={job.status === 'cancelling'}
            onCancel={job.cancel}
          />
          <Skeleton lines={4} height={40} label="Running backtest" />
        </>
      )}
      {job.status === 'cancelled' && <Notice testId="cancelled">Cancelled</Notice>}
      {job.status === 'error' && job.error && <ErrorState title="Backtest failed" detail={job.error.message} onRetry={() => run()} />}
      {job.status === 'idle' && formErrors.length === 0 && (
        <EmptyState
          icon={FlaskConical}
          title="No backtest yet"
          hint="Walk Forward, Purged Cross Validation and Combinatorial Purged Cross Validation are out of sample."
          actions={quickActions}
        />
      )}
      {job.status === 'done' && job.result && <Results r={job.result} />}
    </div>
  )
}
