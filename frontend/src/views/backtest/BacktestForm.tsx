import { useId, type ReactNode } from 'react'
import { NumberField } from '../../components'
import {
  COST_FIELDS, SIZING_PARAMS, fieldKind, initParams, stringOptions,
  type FormState, type ModeInfo, type PropSchema, type ScenarioInfo, type Sizing, type StrategyInfo,
} from './formModel'

const inputCls = 'glass px-2 py-1 text-sm'
const dim = { color: 'var(--text-dim)' } as const

function Field({ label, hint, children, htmlFor }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="grid gap-1">
      <label htmlFor={htmlFor} className="text-xs" style={dim}>
        {label}
      </label>
      {children}
      {hint != null && (
        <span className="text-xs" style={dim}>
          {hint}
        </span>
      )}
    </div>
  )
}

function SelectField({ label, value, options, onChange, hint }: { label: string; value: string; options: string[]; onChange: (v: string) => void; hint?: ReactNode }) {
  const id = useId()
  return (
    <Field label={label} hint={hint} htmlFor={id}>
      <select id={id} className={inputCls} style={{ color: 'var(--text)' }} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </Field>
  )
}

function TextField({ label, value, onChange, hint, type = 'text', placeholder }: { label: string; value: string; onChange: (v: string) => void; hint?: ReactNode; type?: string; placeholder?: string }) {
  const id = useId()
  return (
    <Field label={label} hint={hint} htmlFor={id}>
      <input id={id} type={type} className={inputCls} style={{ color: 'var(--text)' }} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </Field>
  )
}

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
  if (keys.length === 0) return <p className="text-xs" style={dim}>No parameters.</p>
  return (
    <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }} data-testid={`${idPrefix}-params`}>
      {keys.map((k) => {
        const def = defaults[k]
        const prop = props?.[k]
        const kind = fieldKind(def, prop, k)
        const label = k
        const hint = prop?.description
        if (kind === 'boolean') {
          return (
            <label key={k} className="flex items-center gap-2 text-sm" title={hint}>
              <input type="checkbox" checked={values[k] === true} onChange={(e) => set(k, e.target.checked)} />
              {label}
            </label>
          )
        }
        if (kind === 'number') {
          const intLike = Number.isInteger(def) && prop?.type !== 'number'
          const cur = values[k]
          return (
            <NumberField
              key={k}
              label={label}
              value={cur == null || cur === '' ? null : Number(cur)}
              onChange={(v) => set(k, v)}
              min={prop?.minimum ?? prop?.exclusiveMinimum}
              max={prop?.maximum ?? prop?.exclusiveMaximum}
              step={intLike || prop?.type === 'integer' ? 1 : 'any'}
              hint={hint}
            />
          )
        }
        if (kind === 'select') {
          const opts = stringOptions(strategy ?? null, k, def, prop, engines)
          return <SelectField key={k} label={label} value={String(values[k] ?? def)} options={opts} onChange={(v) => set(k, v)} hint={hint} />
        }
        if (kind === 'scenarios') {
          const chosen = Array.isArray(values[k]) ? (values[k] as string[]) : []
          return (
            <fieldset key={k} className="grid gap-1" style={{ gridColumn: '1 / -1' }}>
              <legend className="text-xs" style={dim}>
                {label}: {hint ?? 'none selected = all that overlap the data'}
              </legend>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {(scenarios ?? []).map((s) => (
                  <label key={s.name} className="flex items-center gap-1 text-sm" title={`${s.start} to ${s.end} (${s.asset_class})`}>
                    <input
                      type="checkbox"
                      checked={chosen.includes(s.name)}
                      onChange={(e) => set(k, e.target.checked ? [...chosen, s.name] : chosen.filter((x) => x !== s.name))}
                    />
                    {s.label}
                  </label>
                ))}
              </div>
            </fieldset>
          )
        }
        return (
          <TextField
            key={k}
            label={`${label} (JSON)`}
            value={typeof values[k] === 'string' ? (values[k] as string) : JSON.stringify(values[k] ?? def)}
            onChange={(v) => set(k, v)}
            hint={hint ?? '{} uses the strategy default search space'}
          />
        )
      })}
    </div>
  )
}

const N_TRIALS_HINT =
  'Used by the deflated Sharpe. Counts trials you tried elsewhere. The result also reports how many distinct configs the trial log holds, and the count DSR actually used.'

export function BacktestForm({
  form, setForm, strategies, modes, scenarios, onRun, running,
}: {
  form: FormState
  setForm: (f: FormState) => void
  strategies: StrategyInfo[]
  modes: ModeInfo[]
  scenarios: ScenarioInfo[]
  onRun: () => void
  running: boolean
}) {
  const strat = strategies.find((s) => s.name === form.strategy)
  const mode = modes.find((m) => m.name === form.mode)
  const engines = (modes.find((m) => m.name === 'mc_paths')?.props.engine?.enum ?? []).filter((e): e is string => typeof e === 'string')
  const patch = (p: Partial<FormState>) => setForm({ ...form, ...p })
  const shortOk = !!strat?.uses_short
  return (
    <form
      className="glass grid gap-4 p-4"
      aria-label="Backtest settings"
      onSubmit={(e) => {
        e.preventDefault()
        onRun()
      }}
    >
      <fieldset className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
        <legend className="mb-1 text-sm font-semibold">Data</legend>
        <TextField label="Symbol" value={form.symbol} onChange={(v) => patch({ symbol: v })} hint="SPY, BRK-B or BTC/USD" />
        <TextField label="Start" type="date" value={form.start} onChange={(v) => patch({ start: v })} hint="blank = 10 years back" />
        <TextField label="End" type="date" value={form.end} onChange={(v) => patch({ end: v })} hint="blank = today" />
      </fieldset>

      <fieldset className="grid gap-3">
        <legend className="mb-1 text-sm font-semibold">Strategy</legend>
        <SelectField
          label="Strategy"
          value={form.strategy}
          options={strategies.map((s) => s.name)}
          onChange={(v) => {
            const s = strategies.find((x) => x.name === v)
            patch({ strategy: v, strategyParams: initParams(s?.defaults ?? {}), allowShort: false })
          }}
          hint={strat?.description}
        />
        <ParamFields idPrefix="strategy" defaults={strat?.defaults ?? {}} values={form.strategyParams} onChange={(strategyParams) => patch({ strategyParams })} strategy={form.strategy} engines={engines} />
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
          <SelectField
            label="Sizing"
            value={form.sizing}
            options={['fixed', 'kelly', 'half_kelly', 'vol_target']}
            onChange={(v) => patch({ sizing: v as Sizing, sizingParams: {} })}
          />
          {SIZING_PARAMS[form.sizing].map((p) => (
            <NumberField
              key={p.key}
              label={p.label}
              value={form.sizingParams[p.key] ?? null}
              onChange={(v) => patch({ sizingParams: { ...form.sizingParams, [p.key]: v } })}
              step="any"
              hint={`${p.help} Blank = ${p.def}.`}
            />
          ))}
          <span className="flex items-center" title={shortOk ? 'Allow the strategy to take short positions' : 'This strategy never goes short (uses_short is false), so shorting is disabled.'}>
            <label className="flex items-center gap-2 text-sm" style={{ opacity: shortOk ? 1 : 0.5 }}>
              <input type="checkbox" disabled={!shortOk} checked={shortOk && form.allowShort} onChange={(e) => patch({ allowShort: e.target.checked })} />
              Allow short
            </label>
          </span>
        </div>
      </fieldset>

      <fieldset className="grid gap-3">
        <legend className="mb-1 text-sm font-semibold">Validation mode</legend>
        <SelectField
          label="Mode"
          value={form.mode}
          options={modes.map((m) => m.name)}
          onChange={(v) => {
            const m = modes.find((x) => x.name === v)
            patch({ mode: v, modeParams: initParams(m?.params ?? {}) })
          }}
          hint={mode?.description}
        />
        {form.mode === 'split' && (
          <p role="alert" className="rounded-lg px-3 py-2 text-sm font-semibold" style={{ border: '1px solid var(--c1)', color: 'var(--c1)' }} data-testid="split-warning">
            <span aria-hidden="true">{'⚠ '}</span>
            {mode?.description || 'Single train/test split. Least trustworthy: one lucky split proves nothing.'}
          </p>
        )}
        <ParamFields idPrefix="mode" defaults={mode?.params ?? {}} props={mode?.props} values={form.modeParams} onChange={(modeParams) => patch({ modeParams })} engines={engines} scenarios={scenarios} />
        <p className="text-xs" style={dim}>Window sizes are in rows (trading bars), not calendar days.</p>
      </fieldset>

      <fieldset className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
        <legend className="mb-1 text-sm font-semibold">Costs</legend>
        {COST_FIELDS.map((c) => (
          <NumberField key={c.key} label={c.label} value={form.costs[c.key]} min={0} step={c.step} hint={c.help} onChange={(v) => patch({ costs: { ...form.costs, [c.key]: v } })} />
        ))}
      </fieldset>

      <fieldset className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
        <legend className="mb-1 text-sm font-semibold">Benchmark and statistics</legend>
        <TextField label="Benchmark" value={form.benchmark} onChange={(v) => patch({ benchmark: v })} hint="auto = SPY (equity) or BTC/USD (crypto); blank = none" />
        <NumberField label="Risk-free rate (annual)" value={form.riskFree} min={0} max={0.25} step="any" onChange={(v) => patch({ riskFree: v })} hint="Fraction, 0.04 = 4%" />
        <NumberField label="n_trials" value={form.nTrials} min={1} step={1} onChange={(v) => patch({ nTrials: v })} hint={N_TRIALS_HINT} />
        <NumberField label="Seed" value={form.seed} min={0} step={1} onChange={(v) => patch({ seed: v })} />
      </fieldset>

      <div>
        <button type="submit" disabled={running} className="cursor-pointer rounded-lg px-4 py-2 text-sm font-semibold" style={{ background: 'var(--accent)', color: 'var(--bg)', opacity: running ? 0.6 : 1 }}>
          {running ? 'Running…' : 'Run backtest'}
        </button>
      </div>
    </form>
  )
}
