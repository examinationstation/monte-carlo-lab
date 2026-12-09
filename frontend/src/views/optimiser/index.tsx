import { BarChart3, Coins, Database, Grid3x3, ListFilter, Play, Rocket, Search, SlidersHorizontal, Target } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { api, type OptimiseRequest, type OptimiseResult } from '../../api/client'
import { useJob } from '../../api/useJob'
import {
  Advanced, Button, Chip, ControlCard, EmptyState, ErrorState, FormSection, InfoTip, JobProgress, NumberField, Notice, PageHeader, POPULAR_SYMBOLS,
  Section, SelectField, Segmented, Skeleton, TextField,
} from '../../components'
import { useResultStore } from '../../state/resultStore'
import { methodName, objectiveName, plainWords, strategyName } from '../../lib/words'
import { paramLabel } from '../backtest/catalog'
import { Disclosure } from '../backtest/Disclosure'
import { StrategyPicker } from '../backtest/Pickers'
import { OptimiseResults } from './Results'
import { SpaceEditor } from './SpaceEditor'
import { checkSpace, parseStrategies, rowsFromStrategy, type Method, type ParamRow, type StrategyInfo } from './space'

const OBJECTIVES = ['sharpe', 'sortino', 'calmar', 'cagr', 'deflated_sharpe'] as const
const FALLBACK_STRATEGIES = ['sma_cross', 'ema_cross', 'rsi_mr', 'bollinger', 'momentum_12_1', 'vol_target', 'buy_hold']

const OBJECTIVE_HELP: Record<(typeof OBJECTIVES)[number], string> = {
  sharpe: 'Return per unit of risk. The usual default.',
  sortino: 'Like Sharpe but only downside swings count as risk.',
  calmar: 'Yearly growth divided by the worst drawdown.',
  cagr: 'Plain compound growth. Ignores risk, so it favours aggressive settings.',
  deflated_sharpe: 'Sharpe corrected for how many settings were tried. The most cautious choice.',
}
const METHOD_HELP: Record<Method, string> = {
  grid: 'Try every combination of the values you list. Thorough, and the heatmap is complete.',
  random: 'Sample settings at random between a low and a high value. Good when there are many parameters.',
  optuna: 'A smart search that learns where the good values are and spends more trials there.',
}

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

  const [estSeconds, setEstSeconds] = useState<number | null>(null)
  const job = useJob<OptimiseRequest, OptimiseResult>({
    estimate: async (req, signal) => {
      const e = await api.optimiseEstimate(req, signal)
      setEstSeconds(e.est_seconds)
      return e
    },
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
  const xEff = searched.includes(xParam) ? xParam : ''
  const yEff = searched.includes(yParam) ? yParam : ''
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
      ...(xEff ? { x_param: xEff } : {}),
      ...(yEff ? { y_param: yEff } : {}),
      oos_fraction: oos!,
      costs: { commission_bps: commission ?? 0, slippage_bps: slippage ?? 0, spread_bps: spread ?? 0, impact_coef: impact ?? 0, borrow_bps_annual: borrow ?? 0, funding_bps_daily: funding ?? 0, notional: notional && notional > 0 ? notional : 100000 },
    } as OptimiseRequest
    void job.start(req)
  }

  const names = strategies.length > 0 ? strategies.map((s) => s.name) : FALLBACK_STRATEGIES
  const axisSelect = (label: string, value: string, onChange: (v: string) => void, help: string) => (
    <SelectField label={label} help={help} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Automatic</option>
      {searched.map((n) => (
        <option key={n} value={n}>
          {paramLabel(n)}
        </option>
      ))}
    </SelectField>
  )
  const quick = () => {
    setSymbol('SPY')
    setStart('')
    setEnd('')
    setStrategy('sma_cross')
    setMethod('grid')
    setObjective('sharpe')
  }

  return (
    <div className="grid min-w-0 gap-6" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }} data-testid="optimiser-view">
      <PageHeader view="optimiser" />
      <Section id="settings" title="Setup" icon={SlidersHorizontal} reveal={false}>
      <ControlCard
        title="Settings"
        ariaLabel="Optimiser settings"
        icon={Search}
        onSubmit={run}
        actions={
          <>
            <Button type="submit" variant="primary" icon={Play} disabled={!canRun} loading={busy}>
              Run optimiser
            </Button>
            <span className="inline-flex items-center gap-1 text-xs text-muted">
              Not investment advice. Searching inflates tuning results.
              <InfoTip text="Research and education only. Searching inflates results on the tuning data; read the plateau, the out of sample result, the Deflated Sharpe Ratio and the Probability of Backtest Overfitting." label="About the warning" />
            </span>
          </>
        }
      >
        <FormSection title="Data" icon={Database} help="Prices to optimise on.">
          <TextField label="Symbol" help="The ticker to optimise, for example SPY, Apple or Bitcoin." value={symbol} onChange={(e) => setSymbol(e.target.value)} />
          <div className="flex flex-wrap gap-2" style={{ gridColumn: '1 / -1' }} role="group" aria-label="Quick tickers">
            {POPULAR_SYMBOLS.map((s) => (
              <Chip key={s} mono selected={symbol.trim().toUpperCase() === s} onClick={() => setSymbol(s)}>
                {s}
              </Chip>
            ))}
          </div>
        </FormSection>

        <FormSection title="Trading rule" icon={Rocket} help="The strategy whose settings will be searched. Pick a card, or use the list in the collapsed section.">
          <div className="grid min-w-0 gap-3" style={{ gridColumn: '1 / -1' }}>
            <StrategyPicker strategies={names.map((n) => ({ name: n }))} value={strategy} onChange={setStrategy} />
          </div>
        </FormSection>
        {catalogueError && (
          <p role="alert" className="text-sm text-loss">
            Could not load strategy defaults: {catalogueError}
          </p>
        )}

        <FormSection title="Search" icon={Target} help="Method, objective and the settings to vary.">
          <div className="flex min-w-0 flex-wrap items-center gap-2" style={{ gridColumn: '1 / -1' }}>
            <span className="text-xs font-medium text-muted">Method</span>
            <Segmented
              label="Method"
              value={method}
              onChange={(v) => setMethod(v as Method)}
              options={[
                { value: 'grid', label: methodName('grid') },
                { value: 'random', label: methodName('random') },
                { value: 'optuna', label: methodName('optuna') },
              ]}
            />
            <InfoTip text={METHOD_HELP[method]} label="About the method" />
          </div>
          {method !== 'grid' && (
            <NumberField label="Iterations" help="How many settings to try. More is slower and counts as more trials." value={nIter} onChange={setNIter} min={1} max={2000} step={1} />
          )}
          <div className="flex min-w-0 flex-wrap items-center gap-2" style={{ gridColumn: '1 / -1' }}>
            <span className="text-xs font-medium text-muted">Objective</span>
            <Segmented label="Objective" value={objective} onChange={(v) => setObjective(v as typeof objective)} options={OBJECTIVES.map((o) => ({ value: o, label: objectiveName(o) }))} />
            <InfoTip text={OBJECTIVE_HELP[objective]} label="About the objective" />
          </div>
          <div className="grid min-w-0" style={{ gridColumn: '1 / -1' }}>
            <SpaceEditor rows={rows} method={method} onChange={setRows} />
          </div>
        </FormSection>

        <Advanced persistKey="optimiser-form">
          <FormSection title="Lists" icon={ListFilter} help="The same choice as the cards, as a dropdown list.">
            <SelectField label="Strategy" help="The strategy whose settings will be searched." value={strategy} onChange={(e) => setStrategy(e.target.value)}>
              {names.map((n) => (
                <option key={n} value={n}>
                  {strategyName(n)}
                </option>
              ))}
            </SelectField>
          </FormSection>

          <FormSection title="Dates" icon={Database} help="Blank start means ten years back; blank end means today.">
            <TextField label="Start date (optional)" type="date" value={start} onChange={(e) => setStart(e.target.value)} help="First day of history. Blank means ten years back." />
            <TextField label="End date (optional)" type="date" value={end} onChange={(e) => setEnd(e.target.value)} help="Last day of history. Blank means today." />
          </FormSection>

          <FormSection title="Validation" icon={Grid3x3} help="How the result is checked, and the heatmap axes.">
            {axisSelect('Heatmap x axis', xParam, setXParam, 'Which searched parameter runs along the horizontal axis. Automatic picks the first.')}
            {axisSelect('Heatmap y axis', yParam, setYParam, 'Which searched parameter runs along the vertical axis. Automatic picks the second.')}
            <NumberField
              label="Held out fraction"
              help="The share of the most recent history kept aside and never used for tuning. The best settings are scored again on it as an honest check."
              value={oos}
              onChange={setOos}
              min={0}
              max={0.7}
              step={0.05}
              hint="0 turns off the out of sample score"
            />
            <NumberField
              label="Trials tried elsewhere (for the Deflated Sharpe Ratio)"
              help="How many other ideas or settings you tried before this search. The deflated Sharpe uses it to penalise cherry picking."
              value={nTrials}
              onChange={setNTrials}
              min={1}
              step={1}
            />
          </FormSection>

          <Disclosure
            title="Trading costs"
            icon={Coins}
            summary={`${commission ?? 'not set'} basis points commission · ${slippage ?? 'not set'} slippage · ${spread ?? 'not set'} spread`}
            help="Every cost below is subtracted from returns while searching, so settings that only work without costs do not win."
            testId="opt-costs"
          >
            <div className="grid min-w-0 gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))' }}>
              <NumberField label="Commission (basis points)" value={commission} onChange={setCommission} min={0} step={0.5} help="Fee per trade, in basis points." />
              <NumberField label="Slippage (basis points)" value={slippage} onChange={setSlippage} min={0} step={0.5} help="Assumed price slip per trade." />
              <NumberField label="Spread (basis points)" value={spread} onChange={setSpread} min={0} step={0.5} help="Half the gap between the buying and selling price, paid on each trade." />
              <NumberField label="Market impact coefficient" value={impact} onChange={setImpact} min={0} max={1000} step={0.5} help="Impact in basis points is this coefficient times the size of the position change times the square root of that change times the notional divided by the average daily volume." />
              <NumberField label="Borrow cost (basis points per year)" value={borrow} onChange={setBorrow} min={0} max={10000} step={10} help="Annual cost charged on short positions." />
              <NumberField label="Funding cost (basis points per day)" value={funding} onChange={setFunding} min={0} max={1000} step={0.5} help="Daily funding cost (crypto perpetual contracts)." />
              <NumberField label="Notional (account size)" value={notional} onChange={setNotional} min={1} step="any" help="Account size, used by market impact only." />
            </div>
          </Disclosure>
        </Advanced>
      </ControlCard>
      </Section>

      {busy && (
        <div className="grid min-w-0 gap-3">
          <JobProgress
            label="Optimise"
            pct={job.status === 'running' && job.runId ? job.progress.pct : null}
            stage={job.status === 'estimating' ? 'Estimating' : plainWords(job.progress.stage, false) || 'Optimising'}
            estSeconds={estSeconds}
            cancelling={job.status === 'cancelling'}
            onCancel={job.cancel}
          />
          <Skeleton height={320} label="Running optimiser" />
        </div>
      )}
      {job.status === 'cancelled' && (
        <Notice testId="cancelled">
          <strong>Cancelled.</strong>
        </Notice>
      )}
      {job.status === 'error' && job.error && <ErrorState title="Optimiser failed" detail={job.error.message} onRetry={run} />}
      {job.status === 'idle' && (
        <EmptyState
          icon={BarChart3}
          title="No optimisation yet"
          hint="Pick a strategy and search space, then run. The surface, plateau, out of sample result, Deflated Sharpe Ratio and Probability of Backtest Overfitting appear here."
          actions={[{ label: 'Run with defaults', icon: Play, variant: 'secondary', onClick: quick }]}
        />
      )}
      {job.status === 'done' && job.result && <OptimiseResults r={job.result} />}
    </div>
  )
}
