import { useEffect, useMemo, useState } from 'react'
import { api, type EngineInfo, type Estimate, type ForecastRequest } from '../../api/client'
import { NumberField } from '../../components'
import { expectedOrigins, formWarnings, validateForm } from '../../charts/forecast/helpers'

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

type EstState = { kind: 'idle' } | { kind: 'loading' } | { kind: 'ok'; est: Estimate } | { kind: 'error'; message: string }

export interface ForecastFormProps {
  busy: boolean
  onRun: (req: ForecastRequest) => void
}

const input = 'glass px-2 py-1 text-sm'

export function ForecastForm({ busy, onRun }: ForecastFormProps) {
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

  const warns =
    horizon != null && holdout != null && step != null && maxOrigins != null
      ? formWarnings({ models, horizon, holdout, step, conformal, maxOrigins })
      : []
  const nOrig = horizon != null && holdout != null && step != null && maxOrigins != null ? expectedOrigins(horizon, holdout, step, maxOrigins) : null

  const toggle = (list: string[], v: string, set: (l: string[]) => void) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  const singleAsset = (engineList ?? []).filter((e) => !e.multi_asset)

  return (
    <form
      className="glass grid gap-4 p-4"
      style={{ gridTemplateColumns: "minmax(0, 1fr)", minWidth: 0 }}
      aria-label="Forecast settings"
      onSubmit={(e) => {
        e.preventDefault()
        if (request && !busy) onRun(request)
      }}
    >
      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
        <label className="grid gap-1 text-xs" style={{ color: 'var(--text-dim)' }}>
          Symbol
          <input className={input} style={{ color: 'var(--text)' }} value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="SPY or BTC/USD" />
        </label>
        <label className="grid gap-1 text-xs" style={{ color: 'var(--text-dim)' }}>
          Start date (optional)
          <input className={input} style={{ color: 'var(--text)' }} type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="grid gap-1 text-xs" style={{ color: 'var(--text-dim)' }}>
          End date (optional)
          <input className={input} style={{ color: 'var(--text)' }} type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
      </div>

      <fieldset className="grid gap-1">
        <legend className="mb-1 text-xs" style={{ color: 'var(--text-dim)' }}>Models (random walk is always the baseline)</legend>
        {modelErr && <p role="alert" className="text-sm" style={{ color: 'var(--c6)' }}>Could not load models: {modelErr}</p>}
        {!modelList && !modelErr && <span className="text-sm" style={{ color: 'var(--text-dim)' }}>Loading models...</span>}
        <div className="grid gap-1" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}>
          {(modelList ?? []).map((m) => {
            const base = m.name === 'random_walk'
            const disabled = !m.available || base
            return (
              <label key={m.name} className="flex items-start gap-2 text-sm" title={m.description} style={{ opacity: m.available ? 1 : 0.55 }}>
                <input
                  type="checkbox"
                  checked={base || models.includes(m.name)}
                  disabled={disabled}
                  onChange={() => toggle(models, m.name, setModels)}
                />
                <span>
                  {m.name}
                  {base && <em className="ml-1 text-xs" style={{ color: 'var(--text-dim)' }}>(baseline, always on)</em>}
                  {!m.available && <span className="block text-xs" style={{ color: 'var(--text-dim)' }}>unavailable: {m.description || 'not installed'}</span>}
                </span>
              </label>
            )
          })}
        </div>
      </fieldset>

      <fieldset className="grid gap-1">
        <legend className="mb-1 text-xs" style={{ color: 'var(--text-dim)' }}>Monte Carlo engines to score as models (optional)</legend>
        {engineErr && <p className="text-sm" style={{ color: 'var(--text-dim)' }}>Engines unavailable: {engineErr}</p>}
        <div className="grid gap-1" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))' }}>
          {singleAsset.map((e) => (
            <label key={e.name} className="flex items-start gap-2 text-sm" title={e.description} style={{ opacity: e.available ? 1 : 0.55 }}>
              <input type="checkbox" checked={engines.includes(e.name)} disabled={!e.available} onChange={() => toggle(engines, e.name, setEngines)} />
              <span>
                {`MC engine: ${e.name}`}
                {!e.available && <span className="block text-xs" style={{ color: 'var(--text-dim)' }}>unavailable</span>}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))' }}>
        <NumberField label="Horizon (days)" value={horizon} onChange={setHorizon} min={1} max={252} step={1} />
        <NumberField label="Holdout (days)" value={holdout} onChange={setHoldout} min={20} max={2000} step={1} />
        <NumberField label="Step (days)" value={step} onChange={setStep} min={1} max={252} step={1} hint="Rolling-origin step" />
        <NumberField label="Samples" value={nSamples} onChange={setNSamples} min={100} max={5000} step={100} hint="Per forecast" />
        <NumberField label="Max origins" value={maxOrigins} onChange={setMaxOrigins} min={1} max={500} step={1} />
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" checked={conformal} onChange={(e) => setConformal(e.target.checked)} />
          Conformal calibration
        </label>
      </div>

      {errors.length > 0 && (
        <ul role="alert" className="list-disc pl-5 text-sm" style={{ color: 'var(--c6)' }}>
          {errors.map((e) => <li key={e}>{e}</li>)}
        </ul>
      )}

      <div className="grid gap-2" data-testid="estimate-box" aria-live="polite">
        <div className="text-sm" style={{ color: 'var(--text-dim)' }}>
          {est.kind === 'loading' && 'Estimating cost...'}
          {est.kind === 'idle' && errors.length === 0 && 'Cost estimate pending.'}
          {est.kind === 'idle' && errors.length > 0 && 'Fix the settings above to see a cost estimate.'}
          {est.kind === 'error' && <span role="alert" style={{ color: 'var(--c6)' }}>Estimate failed: {est.message}</span>}
          {est.kind === 'ok' && (
            <span data-testid="estimate-text">
              {`Estimated ${est.est.est_seconds.toFixed(1)} s`}
              {typeof est.est.origins === 'number' && ` · ${est.est.origins} origins per model`}
              {typeof est.est.fits === 'number' && ` · ${est.est.fits} fits`}
              {est.est.est_seconds > 20 && ' · runs in the background'}
            </span>
          )}
          {nOrig != null && est.kind !== 'ok' && errors.length === 0 && ` (about ${nOrig} origins)`}
        </div>
        {warns.map((w) => (
          <p key={w} role="status" className="rounded-lg px-3 py-2 text-sm" style={{ border: '1px solid var(--c1)', color: 'var(--c1)' }}>
            <span aria-hidden="true">{'⚠ '}</span>{w}
          </p>
        ))}
      </div>

      <div>
        <button type="submit" disabled={!request || busy} className="cursor-pointer rounded-lg px-4 py-2 text-sm font-semibold" style={{ background: 'var(--accent)', color: 'var(--bg)', opacity: !request || busy ? 0.5 : 1 }}>
          {busy ? 'Running...' : 'Run forecast'}
        </button>
      </div>
    </form>
  )
}
