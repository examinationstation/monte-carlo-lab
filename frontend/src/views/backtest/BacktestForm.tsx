import { BarChart3, Coins, Database, FlaskConical, Play, Rocket, Scale } from 'lucide-react'
import {
  Advanced, Button, Chip, CheckField, ControlCard, FormSection, NumberField, POPULAR_SYMBOLS, SelectField, TextField,
} from '../../components'
import { HELP } from './catalog'
import { Disclosure } from './Disclosure'
import { ModePicker, StrategyPicker } from './Pickers'
import {
  COST_FIELDS, SIZING_PARAMS, fieldKind, initParams, stringOptions,
  type FormState, type ModeInfo, type PropSchema, type ScenarioInfo, type Sizing, type StrategyInfo,
} from './formModel'

const FULL = { gridColumn: '1 / -1' } as const

/** Generates one input per default: number, select (strings), checkbox (booleans), scenario checklist, or JSON text (objects). */
export function ParamFields({
  defaults, props, values, onChange, strategy, engines, scenarios, idPrefix,
}: {
  defaults: Record<string, unknown>
  props?: Record<string, PropSchema>
  values: Record<string, unknown>
  onChange: (next: Record<string, unknown>) => void
  strategy?: string | null
  engines?: string[]
  scenarios?: ScenarioInfo[]
  idPrefix: string
}) {
  const set = (k: string, v: unknown) => onChange({ ...values, [k]: v })
  const keys = Object.keys(defaults)
  if (keys.length === 0) return <p className="text-xs text-muted" style={FULL}>No parameters.</p>
  return (
    <div className="grid min-w-0 gap-3" style={{ ...FULL, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))' }} data-testid={`${idPrefix}-params`}>
      {keys.map((k) => {
        const def = defaults[k]
        const prop = props?.[k]
        const kind = fieldKind(def, prop, k)
        const help = prop?.description
        if (kind === 'boolean') {
          return <CheckField key={k} label={k} help={help} checked={values[k] === true} onChange={(v) => set(k, v)} />
        }
        if (kind === 'number') {
          const intLike = Number.isInteger(def) && prop?.type !== 'number'
          const cur = values[k]
          return (
            <NumberField
              key={k}
              label={k}
              value={cur == null || cur === '' ? null : Number(cur)}
              onChange={(v) => set(k, v)}
              min={prop?.minimum ?? prop?.exclusiveMinimum}
              max={prop?.maximum ?? prop?.exclusiveMaximum}
              step={intLike || prop?.type === 'integer' ? 1 : 'any'}
              help={help}
            />
          )
        }
        if (kind === 'select') {
          const opts = stringOptions(strategy ?? null, k, def, prop, engines)
          return (
            <SelectField key={k} label={k} help={help} value={String(values[k] ?? def)} onChange={(e) => set(k, e.target.value)}>
              {opts.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </SelectField>
          )
        }
        if (kind === 'scenarios') {
          const chosen = Array.isArray(values[k]) ? (values[k] as string[]) : []
          return (
            <fieldset key={k} className="grid min-w-0 gap-2" style={FULL}>
              <legend className="mb-1 text-xs font-medium text-muted">
                {k}: {help ?? 'none selected = all that overlap the data'}
              </legend>
              <div className="grid gap-x-4 gap-y-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 260px), 1fr))' }}>
                {(scenarios ?? []).map((s) => (
                  <CheckField
                    key={s.name}
                    label={s.label}
                    title={`${s.start} to ${s.end} (${s.asset_class})`}
                    checked={chosen.includes(s.name)}
                    onChange={(v) => set(k, v ? [...chosen, s.name] : chosen.filter((x) => x !== s.name))}
                  />
                ))}
              </div>
            </fieldset>
          )
        }
        return (
          <TextField
            key={k}
            label={`${k} (JSON)`}
            value={typeof values[k] === 'string' ? (values[k] as string) : JSON.stringify(values[k] ?? def)}
            onChange={(e) => set(k, e.target.value)}
            hint={help ?? '{} uses the strategy default search space'}
            className="sm:col-span-2"
          />
        )
      })}
    </div>
  )
}

const N_TRIALS_HINT =
  'Used by the deflated Sharpe. Counts trials you tried elsewhere. The result also reports how many distinct configs the trial log holds, and the count DSR actually used.'

export function BacktestForm({
  form, setForm, strategies, modes, scenarios, onRun, running, estSeconds,
}: {
  form: FormState
  setForm: (f: FormState) => void
  strategies: StrategyInfo[]
  modes: ModeInfo[]
  scenarios: ScenarioInfo[]
  onRun: () => void
  running: boolean
  estSeconds?: number | null
}) {
  const strat = strategies.find((s) => s.name === form.strategy)
  const mode = modes.find((m) => m.name === form.mode)
  const engines = (modes.find((m) => m.name === 'mc_paths')?.props.engine?.enum ?? []).filter((e): e is string => typeof e === 'string')
  const patch = (p: Partial<FormState>) => setForm({ ...form, ...p })
  const shortOk = !!strat?.uses_short
  const pickStrategy = (v: string) => {
    const s = strategies.find((x) => x.name === v)
    patch({ strategy: v, strategyParams: initParams(s?.defaults ?? {}), allowShort: false })
  }
  const pickMode = (v: string) => {
    const m = modes.find((x) => x.name === v)
    patch({ mode: v, modeParams: initParams(m?.params ?? {}) })
  }
  const c = form.costs
  const costSummary = `${c.commission_bps ?? '—'} bps commission · ${c.slippage_bps ?? '—'} slippage · ${c.spread_bps ?? '—'} spread`
  return (
    <ControlCard
      title="Backtest settings"
      icon={FlaskConical}
      description="Pick a strategy and how strictly to judge it."
      onSubmit={onRun}
      testId="backtest-form"
      actions={
        <>
          <Button type="submit" variant="primary" icon={Play} loading={running} disabled={running}>
            Run backtest
          </Button>
          <span className="text-xs text-muted">
            <kbd className="kbd">Ctrl</kbd> + <kbd className="kbd">Enter</kbd> also runs it
            {estSeconds != null && Number.isFinite(estSeconds) && estSeconds > 0 ? ` · last estimate ${Math.round(estSeconds)} s` : ''}
          </span>
        </>
      }
    >
      <FormSection title="Data" icon={Database} help="Prices to test on, from adjusted closes.">
        <TextField label="Symbol" help={HELP.symbol} value={form.symbol} onChange={(e) => patch({ symbol: e.target.value })} hint="SPY, BRK-B or BTC/USD" />
        <div className="flex flex-wrap gap-1.5" style={FULL} role="group" aria-label="Quick tickers">
          {POPULAR_SYMBOLS.map((s) => (
            <Chip key={s} mono selected={form.symbol.trim().toUpperCase() === s} onClick={() => patch({ symbol: s })}>
              {s}
            </Chip>
          ))}
        </div>
      </FormSection>

      <FormSection title="Pick a strategy" icon={Rocket} help="The trading rule being tested. Pick a card or use the list; the settings below belong to it.">
        <div style={FULL} className="grid min-w-0 gap-3">
          <StrategyPicker strategies={strategies} value={form.strategy} onChange={pickStrategy} />
        </div>
        <SelectField label="Strategy" help={HELP.strategy} value={form.strategy} onChange={(e) => pickStrategy(e.target.value)} hint={strat?.description}>
          {strategies.map((s) => (
            <option key={s.name} value={s.name}>
              {s.name}
            </option>
          ))}
        </SelectField>
        <ParamFields idPrefix="strategy" defaults={strat?.defaults ?? {}} values={form.strategyParams} onChange={(strategyParams) => patch({ strategyParams })} strategy={form.strategy} engines={engines} />
      </FormSection>

      <FormSection title="How to validate it" icon={FlaskConical} help="Out-of-sample modes score only untuned data. Simulation and significance modes ask how lucky the result was.">
        <div style={FULL} className="grid min-w-0 gap-3">
          <ModePicker modes={modes} value={form.mode} onChange={pickMode} />
        </div>
        <SelectField label="Mode" help={HELP.mode} value={form.mode} onChange={(e) => pickMode(e.target.value)} hint={mode?.description}>
          {modes.map((m) => (
            <option key={m.name} value={m.name}>
              {m.name}
            </option>
          ))}
        </SelectField>
        {form.mode === 'split' && (
          <p role="alert" className="rounded-control border border-warn/50 bg-warn/10 px-3 py-2 text-sm font-semibold text-warn" style={FULL} data-testid="split-warning">
            <span aria-hidden="true">{'⚠ '}</span>
            {mode?.description || 'Single train/test split. Least trustworthy: one lucky split proves nothing.'}
          </p>
        )}
        <ParamFields idPrefix="mode" defaults={mode?.params ?? {}} props={mode?.props} values={form.modeParams} onChange={(modeParams) => patch({ modeParams })} engines={engines} scenarios={scenarios} />
        <p className="text-xs text-muted" style={FULL}>Window sizes are in rows (trading bars), not calendar days.</p>
      </FormSection>

      <Advanced persistKey="backtest-form" hint="dates, sizing, costs, benchmark, seed">
        <FormSection title="Dates" icon={Database} help="Blank start means 10 years back; blank end means today.">
          <TextField label="Start" help={HELP.start} type="date" value={form.start} onChange={(e) => patch({ start: e.target.value })} hint="blank = 10 years back" />
          <TextField label="End" help={HELP.end} type="date" value={form.end} onChange={(e) => patch({ end: e.target.value })} hint="blank = today" />
        </FormSection>

        <Disclosure title="Position sizing" icon={Scale} summary={form.sizing + (form.allowShort && shortOk ? ' · shorting allowed' : '')} testId="sizing-section">
          <div className="grid min-w-0 gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))' }}>
            <SelectField label="Sizing" help={HELP.sizing} value={form.sizing} onChange={(e) => patch({ sizing: e.target.value as Sizing, sizingParams: {} })}>
              {['fixed', 'kelly', 'half_kelly', 'vol_target'].map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </SelectField>
            {SIZING_PARAMS[form.sizing].map((p) => (
              <NumberField
                key={p.key}
                label={p.label}
                value={form.sizingParams[p.key] ?? null}
                onChange={(v) => patch({ sizingParams: { ...form.sizingParams, [p.key]: v } })}
                step="any"
                hint={`Blank = ${p.def}.`}
                help={p.help}
              />
            ))}
            <div className="flex items-end pb-2">
              <CheckField
                label="Allow short"
                help={HELP.allowShort}
                disabled={!shortOk}
                checked={shortOk && form.allowShort}
                onChange={(v) => patch({ allowShort: v })}
                title={shortOk ? 'Allow the strategy to take short positions' : 'This strategy never goes short (uses_short is false), so shorting is disabled.'}
              />
            </div>
          </div>
        </Disclosure>

        <Disclosure title="Trading costs" icon={Coins} summary={costSummary} help={HELP.costs} testId="costs-section">
          <div className="grid min-w-0 gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))' }}>
            {COST_FIELDS.map((f) => (
              <NumberField key={f.key} label={f.label} value={form.costs[f.key]} min={0} step={f.step} help={f.help} onChange={(v) => patch({ costs: { ...form.costs, [f.key]: v } })} />
            ))}
          </div>
        </Disclosure>

        <FormSection title="Benchmark and statistics" icon={BarChart3} help="What to compare against, plus inputs of the overfitting statistics (deflated Sharpe, PBO).">
          <TextField label="Benchmark" help={HELP.benchmark} value={form.benchmark} onChange={(e) => patch({ benchmark: e.target.value })} hint="auto = SPY (equity) or BTC/USD (crypto); blank = none" />
          <NumberField label="Risk-free rate (annual)" help={HELP.riskFree} value={form.riskFree} min={0} max={0.25} step="any" onChange={(v) => patch({ riskFree: v })} hint="Fraction, 0.04 = 4%" />
          <NumberField label="n_trials" help={HELP.nTrials} value={form.nTrials} min={1} step={1} onChange={(v) => patch({ nTrials: v })} hint={N_TRIALS_HINT} />
          <NumberField label="Seed" help={HELP.seed} value={form.seed} min={0} step={1} onChange={(v) => patch({ seed: v })} />
        </FormSection>
      </Advanced>
    </ControlCard>
  )
}
