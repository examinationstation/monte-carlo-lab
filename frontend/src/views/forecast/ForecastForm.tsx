import { AlertTriangle, Boxes, Check, Clock, Database, Hourglass, Layers, Lock, Play, Ruler, SlidersHorizontal } from 'lucide-react'
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { api, type EngineInfo, type Estimate, type ForecastRequest } from '../../api/client'
import { Advanced, Badge, Button, CheckField, Chip, ControlCard, FormSection, Icon, InfoTip, Notice, NumberField, TextField } from '../../components'
import { engineName, modelName, plainWords } from '../../lib/words'
import { fmtNumber } from '../../lib/format'
import { expectedOrigins, formWarnings, validateForm } from '../../charts/forecast/helpers'
import { DEEP_HINT, groupModels, isDeepModel, modelBlurb, modelIcon } from '../../charts/forecast/models'

export interface ModelInfo {
  name: string
  available: boolean
  description: string
}

export function parseModels(raw: unknown): ModelInfo[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && typeof (r as Record<string, unknown>).name === 'string')
    .map((r) => ({ name: String(r.name), available: r.available !== false, description: typeof r.description === 'string' ? r.description : '' }))
}

const DEFAULT_MODELS = ['random_walk', 'drift', 'arima', 'lightgbm']
const TICKERS = ['SPY', 'QQQ', 'AAPL', 'NVDA', 'BTC/USD', 'ETH/USD']

type EstState = { kind: 'idle' } | { kind: 'loading' } | { kind: 'ok'; est: Estimate } | { kind: 'error'; message: string }

export interface ForecastFormProps {
  busy: boolean
  onRun: (req: ForecastRequest) => void
  /** Reports the latest cost estimate (seconds), or null, so the progress panel can show it. */
  onEstimate?: (seconds: number | null) => void
  /** Settings warnings (few origins, slow ensemble) wait until a run has started, so a fresh page is calm. */
  showWarnings?: boolean
}

/** One selectable card that is a real checkbox (accessible name = `name`, description via aria-describedby). */
function PickCard({
  name, ariaName, checked, disabled, onChange, icon, title, tags, note, tone, info,
}: {
  name: string
  ariaName?: string
  checked: boolean
  disabled?: boolean
  onChange: () => void
  icon: Parameters<typeof Icon>[0]['icon']
  title?: string
  tags?: ReactNode
  note?: ReactNode
  tone?: 'locked' | 'off'
  /** Technical description for an info tooltip. */
  info?: ReactNode
}) {
  const id = useId()
  const nameId = `${id}-n`
  const noteId = `${id}-d`
  return (
    <div className="relative min-w-0">
      <label className={`relative block h-full min-w-0 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`} title={title}>
        <input
          id={id} type="checkbox" className="peer sr-only" checked={checked} disabled={disabled} onChange={onChange}
          {...(ariaName ? { 'aria-label': ariaName } : { 'aria-labelledby': nameId })} aria-describedby={note ? noteId : undefined}
        />
        <span
          className={`flex h-full min-w-0 items-center gap-3 rounded-lg border py-3 pl-3 pr-[4.5rem] transition-colors peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--focus-ring)] ${
            checked ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:border-line-strong'
          } ${tone === 'off' ? 'opacity-60' : ''}`}
        >
          <span className={`grid size-8 shrink-0 place-items-center rounded-md ${checked ? 'bg-surface text-accent' : 'bg-surface-2 text-muted'}`} aria-hidden="true">
            <Icon icon={tone === 'locked' ? Lock : icon} size={15} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span id={nameId} className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]" title={name}>{name}</span>
              {tags}
            </span>
            {note && <span id={noteId} className="mt-1 block text-xs text-muted [overflow-wrap:anywhere]">{note}</span>}
          </span>
          <span
            aria-hidden="true"
            className={`absolute right-3 top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-sm border ${checked ? 'border-accent bg-accent text-on-accent' : 'border-control text-transparent'}`}
          >
            <Icon icon={Check} size={12} />
          </span>
        </span>
      </label>
      {info && <span className="absolute right-10 top-1/2 -translate-y-1/2"><InfoTip text={info} label={`About ${name}`} /></span>}
    </div>
  )
}

export function ForecastForm({ busy, onRun, onEstimate, showWarnings = true }: ForecastFormProps) {
  const [symbol, setSymbol] = useState('SPY')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [models, setModels] = useState<string[]>(DEFAULT_MODELS)
  const [engines, setEngines] = useState<string[]>([])
  const [horizon, setHorizon] = useState<number | null>(20)
  const [holdout, setHoldout] = useState<number | null>(250)
  const [step, setStep] = useState<number | null>(20)
  const [conformal, setConformal] = useState(true)
  const [nSamples, setNSamples] = useState<number | null>(1000)
  const [maxOrigins, setMaxOrigins] = useState<number | null>(60)

  const [modelList, setModelList] = useState<ModelInfo[] | null>(null)
  const [modelErr, setModelErr] = useState('')
  const [engineList, setEngineList] = useState<EngineInfo[] | null>(null)
  const [engineErr, setEngineErr] = useState('')

  useEffect(() => {
    let live = true
    api.models().then(
      (r) => {
        if (!live) return
        const list = parseModels(r)
        setModelList(list)
        const ok = new Set(list.filter((m) => m.available).map((m) => m.name))
        setModels((cur) => cur.filter((m) => m === 'random_walk' || ok.has(m)))
      },
      (e: unknown) => live && setModelErr(e instanceof Error ? e.message : String(e)),
    )
    api.engines().then(
      (r) => live && setEngineList(Array.isArray(r) ? r : []),
      (e: unknown) => live && setEngineErr(e instanceof Error ? e.message : String(e)),
    )
    return () => {
      live = false
    }
  }, [])

  const errors = validateForm(symbol, start, end, { horizon, holdout, step, nSamples, maxOrigins })
  const request = useMemo<ForecastRequest | null>(() => {
    if (errors.length > 0) return null
    const ms = ['random_walk', ...models.filter((m) => m !== 'random_walk')]
    return {
      data: { symbol: symbol.trim(), ...(start ? { start } : {}), ...(end ? { end } : {}) },
      models: ms as ForecastRequest['models'],
      engines: engines as ForecastRequest['engines'],
      horizon_days: horizon!, holdout_days: holdout!, step: step!, conformal, n_samples: nSamples!, max_origins: maxOrigins!,
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [errors.length, symbol, start, end, models, engines, horizon, holdout, step, conformal, nSamples, maxOrigins])

  // Cost estimate, debounced.
  const [est, setEst] = useState<EstState>({ kind: 'idle' })
  const reqKey = request ? JSON.stringify(request) : ''
  useEffect(() => {
    if (!request) {
      setEst({ kind: 'idle' })
      return
    }
    let live = true
    setEst({ kind: 'loading' })
    const t = setTimeout(() => {
      api.forecastEstimate(request).then(
        (r) => live && setEst({ kind: 'ok', est: r }),
        (e: unknown) => live && setEst({ kind: 'error', message: e instanceof Error ? e.message : String(e) }),
      )
    }, 350)
    return () => {
      live = false
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reqKey])
  useEffect(() => {
    onEstimate?.(est.kind === 'ok' ? est.est.est_seconds : null)
  }, [est, onEstimate])

  const warns =
    horizon != null && holdout != null && step != null && maxOrigins != null
      ? formWarnings({ models, horizon, holdout, step, conformal, maxOrigins })
      : []
  const nOrig = horizon != null && holdout != null && step != null && maxOrigins != null ? expectedOrigins(horizon, holdout, step, maxOrigins) : null
  const deepPicked = models.filter(isDeepModel)

  const toggle = (list: string[], v: string, set: (l: string[]) => void) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  const singleAsset = (engineList ?? []).filter((e) => !e.multi_asset)
  const groups = groupModels(modelList ?? [])
  const cols = { gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 260px), 1fr))' }

  return (
    <ControlCard
      title="Settings"
      ariaLabel="Forecast settings"
      icon={SlidersHorizontal}
      onSubmit={() => {
        if (request && !busy) onRun(request)
      }}
      actions={
        <>
          <Button type="submit" variant="primary" icon={Play} loading={busy} disabled={!request || busy}>Run forecast</Button>
          <div className="min-w-0 flex-1 basis-60 text-sm text-muted" data-testid="estimate-box" aria-live="polite">
            <Icon icon={Clock} size={14} className="mr-1.5 inline align-[-2px] text-accent" />
            {est.kind === 'loading' && 'Estimating'}
            {est.kind === 'idle' && errors.length === 0 && 'Estimate pending'}
            {est.kind === 'idle' && errors.length > 0 && 'Fix the settings first'}
            {est.kind === 'error' && <span role="alert" className="text-loss">Estimate failed: {est.message}</span>}
            {est.kind === 'ok' && (
              <span data-testid="estimate-text" className="num">
                {`Estimated ${fmtNumber(est.est.est_seconds, { dp: 1 })} seconds`}
                {typeof est.est.origins === 'number' && ` · ${est.est.origins} origins per model`}
                {typeof est.est.fits === 'number' && ` · ${est.est.fits} fits`}
                {est.est.est_seconds > 20 && ' · runs in the background'}
              </span>
            )}
            {nOrig != null && est.kind !== 'ok' && errors.length === 0 && ` · about ${nOrig} origins`}
          </div>
        </>
      }
    >
      <FormSection title="Data" icon={Database} help="Which price history to forecast.">
        <TextField label="Symbol" value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="For example SPY, Apple or Bitcoin" />
        <div className="col-span-full flex flex-wrap gap-2" role="group" aria-label="Quick tickers">
          {TICKERS.map((t) => <Chip key={t} mono selected={symbol.trim().toUpperCase() === t} onClick={() => setSymbol(t)}>{t}</Chip>)}
        </div>
      </FormSection>

      <FormSection title="Models" icon={Layers} min={230} help="Same holdout for every model. Random Walk always runs: it is the yardstick, and most models do not beat it.">
        {modelErr && <p role="alert" className="col-span-full text-sm text-loss">Could not load models: {modelErr}</p>}
        {!modelList && !modelErr && <span className="col-span-full text-sm text-muted">Loading models...</span>}
        <div className="col-span-full grid min-w-0 gap-4">
          {groups.map((g) => (
            <div key={g.id} role="group" aria-label={`${g.label} models`} className="grid min-w-0 gap-2">
              <div className="flex items-center gap-1 text-xs">
                <span className="font-semibold text-ink">{g.label}</span>
                {g.blurb && <InfoTip text={g.blurb} label={`About ${g.label}`} />}
              </div>
              <div className="grid min-w-0 gap-2" style={cols}>
                {g.items.map((m) => {
                  const base = m.name === 'random_walk'
                  const deep = isDeepModel(m.name)
                  return (
                    <PickCard
                      key={m.name}
                      name={modelName(m.name)}
                      icon={modelIcon(m.name)}
                      checked={base || models.includes(m.name)}
                      disabled={!m.available || base}
                      tone={base ? 'locked' : m.available ? undefined : 'off'}
                      info={
                        <>
                          {modelBlurb(m.name, plainWords(m.description, false))}
                          {deep && <span className="mt-1 block text-warning">{DEEP_HINT}</span>}
                          {m.name === 'ensemble' && <span className="mt-1 block text-warning">slower: refits every member at each origin</span>}
                        </>
                      }
                      onChange={() => toggle(models, m.name, setModels)}
                      tags={
                        <>
                          {base && <Badge tone="accent" title="Always on: the yardstick every other model is judged against.">Baseline</Badge>}
                          {(deep || m.name === 'ensemble') && m.available && <Badge tone="warning" icon={Hourglass} title={deep ? DEEP_HINT : 'slower: refits every member at each origin'}>slow</Badge>}
                        </>
                      }
                      note={!m.available ? <>unavailable: {plainWords(m.description, false) || 'not installed'}</> : undefined}
                    />
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      </FormSection>

      <Advanced persistKey="forecast-form">
        <FormSection title="Dates" icon={Database} help="Leave empty to use all available history.">
          <TextField label="Start date (optional)" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          <TextField label="End date (optional)" type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
        </FormSection>
        {(singleAsset.length > 0 || engineErr) && (
          <FormSection title="Monte Carlo engines (optional)" icon={Boxes} min={240} help="Score single asset Monte Carlo engines as forecasters on the same holdout.">
            {engineErr && <p className="col-span-full text-sm text-muted">Engines unavailable: {engineErr}</p>}
            {singleAsset.map((e) => (
              <PickCard
                key={e.name} name={engineName(e.name)} ariaName={`Monte Carlo engine ${engineName(e.name)}`} icon={Boxes} checked={engines.includes(e.name)} disabled={!e.available}
                tone={e.available ? undefined : 'off'} info={plainWords(e.description, false)} onChange={() => toggle(engines, e.name, setEngines)}
                note={e.available ? undefined : 'unavailable'}
              />
            ))}
          </FormSection>
        )}

        <FormSection title="Backtest design" icon={Ruler} min={140} help="Models forecast from many past dates and are scored on what happened next.">
          <NumberField label="Horizon (days)" value={horizon} onChange={setHorizon} min={1} max={252} step={1} help="How many trading days ahead each forecast looks." />
          <NumberField label="Holdout (days)" value={holdout} onChange={setHoldout} min={20} max={2000} step={1} help="The most recent days kept out for scoring." />
          <NumberField label="Step (days)" value={step} onChange={setStep} min={1} max={252} step={1} hint="Rolling origin step" help="Days between forecast origins inside the holdout." />
          <NumberField label="Samples" value={nSamples} onChange={setNSamples} min={100} max={5000} step={100} hint="Per forecast" help="Simulated outcomes per forecast, used to build the quantiles." />
          <NumberField label="Max origins" value={maxOrigins} onChange={setMaxOrigins} min={1} max={500} step={1} help="Upper cap on forecast origins, to keep the run short." />
          <div className="self-end pb-1.5">
            <CheckField label="Conformal calibration" checked={conformal} onChange={setConformal} help="Widens or narrows the bands using past errors so they cover what they claim. Needs at least 20 prior origins." />
          </div>
        </FormSection>
      </Advanced>

      {errors.length > 0 && (
        <ul role="alert" className="list-disc pl-5 text-sm text-loss">
          {errors.map((e) => <li key={e}>{e}</li>)}
        </ul>
      )}
      {deepPicked.length > 0 && (
        <Notice icon={Hourglass} testId="deep-note">
          <span className="text-warning">{`${deepPicked.map(modelName).join(', ')}: ${DEEP_HINT}. Expect a long run; it goes to the background.`}</span>
        </Notice>
      )}
      {showWarnings && warns.map((w) => (
        <Notice key={w} icon={AlertTriangle}>
          <span className="text-warning">{w}</span>
        </Notice>
      ))}
    </ControlCard>
  )
}
