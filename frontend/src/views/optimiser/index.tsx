import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { api, type OptimiseRequest, type OptimiseResult } from '../../api/client'
import { useJob } from '../../api/useJob'
import { EmptyState, ErrorState, NumberField, ProgressBar, Segmented, Skeleton } from '../../components'
import { useResultStore } from '../../state/resultStore'
import { OptimiseResults } from './Results'
import { SpaceEditor } from './SpaceEditor'
import { checkSpace, parseStrategies, rowsFromStrategy, type Method, type ParamRow, type StrategyInfo } from './space'

const OBJECTIVES = ['sharpe', 'sortino', 'calmar', 'cagr', 'deflated_sharpe'] as const
const FALLBACK_STRATEGIES = ['sma_cross', 'ema_cross', 'rsi_mr', 'bollinger', 'momentum_12_1', 'vol_target', 'buy_hold']

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-xs" style={{ color: 'var(--text-dim)' }}>
        {label}
      </label>
      {children(id)}
    </div>
  )
}

const inputCls = 'glass px-2 py-1 text-sm'
const inputStyle = { color: 'var(--text)' } as const

export default function OptimiserView() {
  const [strategies, setStrategies] = useState<StrategyInfo[]>([])
  const [catalogueError, setCatalogueError] = useState<string | null>(null)
  const [symbol, setSymbol] = useState('SPY')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [strategy, setStrategy] = useState('sma_cross')
  const [rows, setRows] = useState<ParamRow[]>([])
  const [method, setMethod] = useState<Method>('grid')
  const [nIter, setNIter] = useState<number | null>(50)
  const [objective, setObjective] = useState<(typeof OBJECTIVES)[number]>('sharpe')
  const [xParam, setXParam] = useState('')
  const [yParam, setYParam] = useState('')
  const [oos, setOos] = useState<number | null>(0.3)
  const [commission, setCommission] = useState<number | null>(1)
  const [slippage, setSlippage] = useState<number | null>(2)
  const [spread, setSpread] = useState<number | null>(1)
  const [impact, setImpact] = useState<number | null>(0)
  const [borrow, setBorrow] = useState<number | null>(0)
  const [funding, setFunding] = useState<number | null>(0)
  const [notional, setNotional] = useState<number | null>(100000)
  const [nTrials, setNTrials] = useState<number | null>(1)

  const job = useJob<OptimiseRequest, OptimiseResult>({
    estimate: api.optimiseEstimate,
    run: api.optimise,
    runBackground: api.optimiseBackground,
    fetchResult: (id) => api.run<OptimiseResult>(id) as Promise<OptimiseResult>,
    label: 'Optimise',
  })
  const setLastRunId = useResultStore((s) => s.setLastRunId)

  useEffect(() => {
    let live = true
    api
      .backtestStrategies()
      .then((raw) => {
        if (live) setStrategies(parseStrategies(raw))
      })
      .catch((e: unknown) => {
        if (live) setCatalogueError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      live = false
    }
  }, [])

  // Prefill the editor from the strategy's default space whenever the strategy (or the catalogue) changes.
  useEffect(() => {
    const s = strategies.find((x) => x.name === strategy)
    setRows(s ? rowsFromStrategy(s.defaults, s.space) : [])
    setXParam('')
    setYParam('')
  }, [strategy, strategies])

  useEffect(() => {
    if (job.status === 'done' && job.result) setLastRunId('optimise', job.result.run_id)
  }, [job.status, job.result, setLastRunId])

  const check = useMemo(() => checkSpace(rows, method), [rows, method])
  const searched = rows.filter((r) => r.search).map((r) => r.name)
  const busy = job.status === 'estimating' || job.status === 'running' || job.status === 'cancelling'
  const symbolOk = symbol.trim() !== ''
  const numbersOk = oos != null && oos >= 0 && oos <= 0.7 && nTrials != null && nTrials >= 1 && (method === 'grid' || (nIter != null && nIter >= 1 && nIter <= 2000))
  const canRun = check.ok && symbolOk && numbersOk && !busy

  const run = () => {
    if (!canRun) return
    const req = {
      data: { symbol: symbol.trim(), ...(start ? { start } : {}), ...(end ? { end } : {}) },
      strategy: strategy as OptimiseRequest['strategy'],
      strategy_params: check.strategy_params,
      n_trials: nTrials!,
      space: check.space,
      method,
      ...(method === 'grid' ? {} : { n_iter: nIter! }),
      objective,
      ...(xParam ? { x_param: xParam } : {}),
      ...(yParam ? { y_param: yParam } : {}),
      oos_fraction: oos!,
      costs: { commission_bps: commission ?? 0, slippage_bps: slippage ?? 0, spread_bps: spread ?? 0, impact_coef: impact ?? 0, borrow_bps_annual: borrow ?? 0, funding_bps_daily: funding ?? 0, notional: notional && notional > 0 ? notional : 100000 },
    } as OptimiseRequest
    void job.start(req)
  }

  const names = strategies.length > 0 ? strategies.map((s) => s.name) : FALLBACK_STRATEGIES
  const axisSelect = (label: string, value: string, onChange: (v: string) => void) => (
    <Field label={label}>
      {(id) => (
        <select id={id} className={inputCls} style={inputStyle} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">auto</option>
          {searched.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      )}
    </Field>
  )

  return (
    <div className="grid gap-4" data-testid="optimiser-view">
      <form
        className="glass grid gap-3 p-4"
        aria-label="Optimiser settings"
        onSubmit={(e) => {
          e.preventDefault()
          run()
        }}
      >
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
          <Field label="Symbol">
            {(id) => <input id={id} className={inputCls} style={inputStyle} value={symbol} onChange={(e) => setSymbol(e.target.value)} />}
          </Field>
          <Field label="Start date (optional)">
            {(id) => <input id={id} type="date" className={inputCls} style={inputStyle} value={start} onChange={(e) => setStart(e.target.value)} />}
          </Field>
          <Field label="End date (optional)">
            {(id) => <input id={id} type="date" className={inputCls} style={inputStyle} value={end} onChange={(e) => setEnd(e.target.value)} />}
          </Field>
          <Field label="Strategy">
            {(id) => (
              <select id={id} className={inputCls} style={inputStyle} value={strategy} onChange={(e) => setStrategy(e.target.value)}>
                {names.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Objective">
            {(id) => (
              <select id={id} className={inputCls} style={inputStyle} value={objective} onChange={(e) => setObjective(e.target.value as typeof objective)}>
                {OBJECTIVES.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        {catalogueError && (
          <p role="alert" className="text-sm" style={{ color: 'var(--c6)' }}>
            Could not load strategy defaults: {catalogueError}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Segmented
            label="Method"
            value={method}
            onChange={(v) => setMethod(v as Method)}
            options={[
              { value: 'grid', label: 'Grid' },
              { value: 'random', label: 'Random' },
              { value: 'optuna', label: 'Optuna' },
            ]}
          />
          {method !== 'grid' && <NumberField label="Iterations (n_iter)" value={nIter} onChange={setNIter} min={1} max={2000} step={1} />}
        </div>

        <SpaceEditor rows={rows} method={method} onChange={setRows} />

        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
          {axisSelect('Heatmap x axis', xParam, setXParam)}
          {axisSelect('Heatmap y axis', yParam, setYParam)}
          <NumberField label="Held-out fraction (OOS)" value={oos} onChange={setOos} min={0} max={0.7} step={0.05} hint="0 disables the out-of-sample score" />
          <NumberField label="Trials tried elsewhere (n_trials, for DSR)" value={nTrials} onChange={setNTrials} min={1} step={1} />
          <NumberField label="Commission (bps)" value={commission} onChange={setCommission} min={0} step={0.5} hint="Fee per trade, in basis points." />
          <NumberField label="Slippage (bps)" value={slippage} onChange={setSlippage} min={0} step={0.5} hint="Assumed price slip per trade." />
          <NumberField label="Spread (bps)" value={spread} onChange={setSpread} min={0} step={0.5} hint="Half-spread paid on each trade." />
          <NumberField label="Impact coefficient" value={impact} onChange={setImpact} min={0} max={1000} step={0.5} hint="Impact bps = coef x |dpos| x sqrt(|dpos| x notional / ADV)." />
          <NumberField label="Borrow (bps / year)" value={borrow} onChange={setBorrow} min={0} max={10000} step={10} hint="Annual cost charged on short positions." />
          <NumberField label="Funding (bps / day)" value={funding} onChange={setFunding} min={0} max={1000} step={0.5} hint="Daily funding cost (crypto perpetuals)." />
          <NumberField label="Notional (account size)" value={notional} onChange={setNotional} min={1} step="any" hint="Account size, used by market impact only." />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={!canRun}
            className="cursor-pointer rounded-md px-4 py-2 text-sm font-semibold"
            style={{ background: 'var(--accent)', color: 'var(--bg)', opacity: canRun ? 1 : 0.5 }}
          >
            Run optimiser
          </button>
          <span className="text-xs" style={{ color: 'var(--text-dim)' }}>
            Research and education only, not investment advice. Searching many configurations inflates in-sample results; read the plateau, OOS, DSR and PBO.
          </span>
        </div>
      </form>

      {busy && (
        <div className="grid gap-3">
          <ProgressBar pct={job.status === 'running' && job.runId ? job.progress.pct : null} stage={job.status === 'estimating' ? 'Estimating' : job.progress.stage || 'Optimising'} cancelling={job.status === 'cancelling'} onCancel={job.cancel} />
          <Skeleton height={320} label="Running optimiser" />
        </div>
      )}
      {job.status === 'cancelled' && <EmptyState title="Cancelled" hint="The run was cancelled. Adjust the settings and run again." />}
      {job.status === 'error' && job.error && <ErrorState title="Optimiser failed" detail={job.error.message} onRetry={run} />}
      {job.status === 'idle' && (
        <EmptyState title="No optimisation yet" hint="Pick a strategy, check the search space and press Run optimiser. The surface, plateau verdict, OOS, DSR and PBO appear here." />
      )}
      {job.status === 'done' && job.result && <OptimiseResults r={job.result} />}
    </div>
  )
}
