import { useEffect, useRef, useState } from 'react'
import { EmptyState, ErrorState, MetricCard, NumberField, ProgressBar, Skeleton, WarningList } from '../../components'
import { ApiError, api, type EngineInfo, type Forecast, type ForecastRequest, type SimRequest, type SimResult } from '../../api/client'
import { useJob } from '../../api/useJob'
import { FanOverlay, engineColor } from '../../charts/compare/FanOverlay'
import { VERDICT_TEXT, coverageSE, dmVerdict, engineMetrics } from '../../charts/compare/metrics'
import { readThemeTokens } from '../../charts/plotTheme'

const MIN_ENGINES = 2
const MAX_ENGINES = 5
const DISPLAY_PATHS = 200

type RunState = 'pending' | 'running' | 'done' | 'error' | 'cancelled'

const pct = (v: number | null | undefined, d = 1) => (v == null || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(d)}%`)
const px = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '—' : v.toLocaleString(undefined, { maximumFractionDigits: 2 }))
const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'

function PitBars({ hist }: { hist: number[] }) {
  const max = Math.max(1, ...hist)
  return (
    <div role="img" aria-label={`PIT histogram, ${hist.length} bins: ${hist.join(', ')}`} className="flex items-end gap-px" style={{ height: 24, width: 60 }}>
      {hist.map((c, i) => (
        <div key={i} style={{ flex: 1, height: `${Math.max(4, (c / max) * 100)}%`, background: 'var(--accent)', opacity: 0.8 }} />
      ))}
    </div>
  )
}

function bestByCrps(fc: Forecast) {
  const ok = fc.scores.filter((s) => s.crps != null && Number.isFinite(s.crps))
  return ok.length ? ok.reduce((a, b) => ((b.crps as number) < (a.crps as number) ? b : a)) : undefined
}

function Leaderboard({ fc }: { fc: Forecast }) {
  const rows = [...fc.scores]
  return (
    <div className="grid gap-2" data-testid="leaderboard">
      <div className="max-w-full overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left" style={{ color: 'var(--text-dim)' }}>
              <th className="p-1">Model</th>
              <th className="p-1">CRPS</th>
              <th className="p-1">cov90 ± SE</th>
              <th className="p-1">PIT</th>
              <th className="p-1">DM p vs random walk</th>
              <th className="p-1">Verdict</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const v = dmVerdict(s)
              const se = coverageSE(s.coverage90, s.n_origins)
              return (
                <tr key={s.model} data-testid="lb-row" data-verdict={v} style={{ background: v === 'better' ? 'color-mix(in srgb, var(--accent) 15%, transparent)' : undefined, borderTop: '1px solid var(--panel-border)' }}>
                  <td className="p-1 font-semibold">{s.model}</td>
                  <td className="p-1">{s.crps == null ? '—' : s.crps.toFixed(4)}</td>
                  <td className="p-1">
                    {s.coverage90 == null ? '—' : `${(s.coverage90 * 100).toFixed(0)}%`}
                    {se != null && ` ± ${(se * 100).toFixed(0)}%`} <span className="text-xs" style={{ color: 'var(--text-dim)' }}>(n={s.n_origins})</span>
                  </td>
                  <td className="p-1">{s.pit_hist.length > 0 ? <PitBars hist={s.pit_hist} /> : '—'}</td>
                  <td className="p-1">{s.dm_pvalue == null ? '—' : s.dm_pvalue.toFixed(3)}</td>
                  <td className="p-1">{v === 'better' ? <strong>{'✓ '}{VERDICT_TEXT[v]}</strong> : VERDICT_TEXT[v]}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs" style={{ color: 'var(--text-dim)' }}>
        cov90 is the share of realised outcomes inside the 90% interval (target 90%). The ± is the binomial SE with n = number of origins; rolling origins overlap, so the true uncertainty is larger.
        A model is marked better than random walk only when the Diebold-Mariano p-value is below 0.05 and its CRPS is lower.
      </p>
    </div>
  )
}

export default function CompareView() {
  const [engines, setEngines] = useState<EngineInfo[] | null>(null)
  const [enginesErr, setEnginesErr] = useState<string | null>(null)
  const [symbol, setSymbol] = useState('SPY')
  const [selected, setSelected] = useState<string[]>([])
  const [horizon, setHorizon] = useState<number | null>(63)
  const [nPaths, setNPaths] = useState<number | null>(5000)
  const [seed, setSeed] = useState<number | null>(42)

  const [states, setStates] = useState<Record<string, RunState>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [results, setResults] = useState<SimResult[]>([])
  const [running, setRunning] = useState(false)
  const [visible, setVisible] = useState<Record<string, boolean>>({})
  const ctl = useRef<AbortController | null>(null)
  const cancelled = useRef(false)

  useEffect(() => {
    let live = true
    api.engines().then(
      (e) => {
        if (!live) return
        const ok = (Array.isArray(e) ? e : []).filter((x) => x.available && !x.multi_asset)
        setEngines(ok)
        setSelected(ok.slice(0, 2).map((x) => x.name))
      },
      (err) => live && setEnginesErr(err instanceof ApiError ? err.message : String(err)),
    )
    return () => {
      live = false
      ctl.current?.abort()
    }
  }, [])

  const job = useJob<ForecastRequest, Forecast>({
    estimate: api.forecastEstimate,
    run: api.forecast,
    runBackground: api.forecastBackground,
    fetchResult: (id) => api.run<Forecast>(id) as Promise<Forecast>,
    label: 'Calibration',
  })

  const busy = job.status === 'estimating' || job.status === 'running' || job.status === 'cancelling'
  const toggle = (name: string) =>
    setSelected((s) => (s.includes(name) ? s.filter((x) => x !== name) : s.length >= MAX_ENGINES ? s : [...s, name]))

  const sym = symbol.trim().toUpperCase()
  const inputsOk = sym.length > 0 && horizon != null && horizon >= 1 && nPaths != null && nPaths >= 1 && seed != null && seed >= 0
  const countOk = selected.length >= MIN_ENGINES && selected.length <= MAX_ENGINES

  const run = async () => {
    if (!inputsOk || !countOk || running) return
    const order = [...selected]
    cancelled.current = false
    ctl.current = new AbortController()
    setRunning(true)
    setResults([])
    setErrors({})
    setVisible({})
    setStates(Object.fromEntries(order.map((e) => [e, 'pending' as RunState])))
    const acc: SimResult[] = []
    for (const eng of order) {
      if (cancelled.current) {
        setStates((s) => ({ ...s, [eng]: 'cancelled' }))
        continue
      }
      setStates((s) => ({ ...s, [eng]: 'running' }))
      const req = {
        data: { symbol: sym },
        engine: eng,
        horizon_days: horizon!,
        n_paths: nPaths!,
        seed: seed!,
        display_paths: DISPLAY_PATHS,
      } as SimRequest
      try {
        const r = await api.simulate(req, ctl.current.signal)
        acc.push(r)
        setResults([...acc])
        setStates((s) => ({ ...s, [eng]: 'done' }))
      } catch (e) {
        if (cancelled.current || isAbort(e)) {
          setStates((s) => ({ ...s, [eng]: 'cancelled' }))
        } else {
          setStates((s) => ({ ...s, [eng]: 'error' }))
          setErrors((m) => ({ ...m, [eng]: e instanceof ApiError ? e.message : e instanceof Error ? e.message : String(e) }))
        }
      }
    }
    setRunning(false)
  }

  const cancel = () => {
    cancelled.current = true
    ctl.current?.abort()
  }

  const calibrate = () => {
    if (!sym || !countOk) return
    void job.start({ data: { symbol: sym }, models: ['random_walk'], engines: selected, seed: seed ?? 42 } as ForecastRequest)
  }

  const shown = results.filter((r) => visible[r.engine] !== false)
  const tokens = readThemeTokens()
  const doneCount = Object.values(states).filter((s) => s === 'done' || s === 'error' || s === 'cancelled').length
  const total = Object.keys(states).length
  const allWarnings = results.flatMap((r) => r.warnings.map((w) => `${r.engine}: ${w}`))
  const sampleData = results.some((r) => r.data.is_sample)

  return (
    <section aria-label="Engine compare" className="grid min-w-0 max-w-full gap-4">
      <div>
        <h2 className="text-lg font-semibold">Engine compare</h2>
        <p className="text-sm" style={{ color: 'var(--text-dim)' }}>
          Same data and seed for every engine; engines differ by risk model only. Research and education only, not investment advice.
        </p>
      </div>

      <div className="glass grid min-w-0 gap-3 p-3">
        <div className="grid gap-3 md:grid-cols-4">
          <div className="grid gap-1">
            <label htmlFor="cmp-symbol" className="text-xs" style={{ color: 'var(--text-dim)' }}>Symbol</label>
            <input id="cmp-symbol" className="glass px-2 py-1 text-sm" style={{ color: 'var(--text)' }} value={symbol} onChange={(e) => setSymbol(e.target.value)} />
          </div>
          <NumberField label="Horizon (trading days)" value={horizon} onChange={setHorizon} min={1} max={2520} step={1} />
          <NumberField label="Paths per engine" value={nPaths} onChange={setNPaths} min={1} max={100000} step={500} />
          <NumberField label="Seed" value={seed} onChange={setSeed} min={0} step={1} />
        </div>

        <fieldset className="grid gap-1">
          <legend className="text-xs" style={{ color: 'var(--text-dim)' }}>Engines ({MIN_ENGINES} to {MAX_ENGINES}, single-asset only)</legend>
          {enginesErr ? (
            <ErrorState title="Could not load engines" detail={enginesErr} />
          ) : engines == null ? (
            <Skeleton lines={2} label="Loading engines" />
          ) : engines.length === 0 ? (
            <EmptyState title="No engines available" hint="The backend reported no single-asset engines." />
          ) : (
            <div className="flex flex-wrap gap-3">
              {engines.map((e) => {
                const on = selected.includes(e.name)
                return (
                  <label key={e.name} className="flex items-center gap-1 text-sm" title={e.description}>
                    <input type="checkbox" checked={on} disabled={!on && selected.length >= MAX_ENGINES} onChange={() => toggle(e.name)} />
                    {e.name}
                  </label>
                )
              })}
            </div>
          )}
          {!countOk && engines != null && engines.length > 0 && (
            <span role="alert" className="text-xs" style={{ color: 'var(--c6)' }}>Select between {MIN_ENGINES} and {MAX_ENGINES} engines.</span>
          )}
        </fieldset>

        <div className="flex flex-wrap gap-2">
          <button type="button" className="glass cursor-pointer px-3 py-1 text-sm" style={{ color: 'var(--accent)' }} disabled={!inputsOk || !countOk || running} onClick={() => void run()}>
            Run comparison
          </button>
        </div>
      </div>

      {running && (
        <div className="grid gap-1" data-testid="run-progress">
          <ProgressBar pct={total > 0 ? (doneCount / total) * 100 : null} stage={`Engine ${Math.min(doneCount + 1, total)} of ${total}`} onCancel={cancel} />
        </div>
      )}
      {total > 0 && (
        <ul className="flex flex-wrap gap-2 text-sm" data-testid="engine-status" aria-label="Per-engine progress">
          {Object.entries(states).map(([e, s]) => (
            <li key={e} className="glass px-2 py-1" data-state={s}>
              {e}: {s === 'running' ? 'running…' : s === 'cancelled' ? 'Cancelled' : s === 'error' ? 'failed' : s}
            </li>
          ))}
        </ul>
      )}
      {Object.entries(errors).map(([e, m]) => (
        <ErrorState key={e} title={`${e} failed`} detail={m} />
      ))}

      {results.length === 0 && !running && total === 0 && (
        <EmptyState title="Nothing to compare yet" hint="Pick two to five engines and run the comparison. Each engine is simulated in turn with the same seed." />
      )}

      {results.length > 0 && (
        <>
          {sampleData && <span className="w-fit rounded px-2 py-0.5 text-xs font-bold" style={{ background: 'var(--c1)', color: '#000' }}>SAMPLE</span>}
          <div className="flex flex-wrap gap-3 text-sm" role="group" aria-label="Show engines">
            {results.map((r, i) => (
              <label key={r.engine} className="flex items-center gap-1">
                <input type="checkbox" checked={visible[r.engine] !== false} onChange={(e) => setVisible((v) => ({ ...v, [r.engine]: e.target.checked }))} />
                <span aria-hidden="true" style={{ width: 12, height: 12, background: engineColor(tokens, i), display: 'inline-block', borderRadius: 2 }} />
                {r.engine}
              </label>
            ))}
          </div>
          <div className="glass min-w-0 p-2" style={{ overflow: "hidden", maxWidth: "100%" }}>
            <FanOverlay results={shown} />
          </div>

          <div className="glass min-w-0 max-w-full overflow-x-auto p-3">
            <table className="w-full text-sm" data-testid="tail-table">
              <caption className="mb-1 text-left text-xs" style={{ color: 'var(--text-dim)' }}>
                VaR/CVaR are loss fractions of S0 at the horizon (positive = loss). Max drawdown is the median across paths. Vol is realised on the displayed paths.
              </caption>
              <thead>
                <tr className="text-left" style={{ color: 'var(--text-dim)' }}>
                  <th className="p-1">Engine</th><th className="p-1">VaR95</th><th className="p-1">CVaR95</th><th className="p-1">P(up)</th>
                  <th className="p-1">Max DD (median)</th><th className="p-1">Terminal p01</th><th className="p-1">Terminal p99</th><th className="p-1" title={"Realised annualised vol from the displayed paths only ("+DISPLAY_PATHS+" display paths per engine), not all simulated paths"}>Ann. vol (from {DISPLAY_PATHS} display paths)</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r) => {
                  const m = engineMetrics(r)
                  return (
                    <tr key={r.engine} data-testid="tail-row" style={{ borderTop: '1px solid var(--panel-border)' }}>
                      <td className="p-1 font-semibold">{m.engine}</td>
                      <td className="p-1">{pct(m.var95)}</td>
                      <td className="p-1">{pct(m.cvar95)}</td>
                      <td className="p-1">{pct(m.pUp)}</td>
                      <td className="p-1">{pct(m.maxDdMedian)}</td>
                      <td className="p-1">{px(m.p01)}</td>
                      <td className="p-1">{px(m.p99)}</td>
                      <td className="p-1">{pct(m.annVol)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <WarningList warnings={allWarnings} />
        </>
      )}

      <div className="glass grid min-w-0 max-w-full gap-3 p-3" aria-label="Calibration on history">
        <h3 className="font-semibold">Calibration on history</h3>
        <p className="text-sm" style={{ color: 'var(--text-dim)' }}>
          Scores the selected engines (as <code>mc:&lt;engine&gt;</code>) against a random walk on a rolling holdout, using the default holdout and horizon.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="glass cursor-pointer px-3 py-1 text-sm" style={{ color: 'var(--accent)' }} disabled={!countOk || !sym || busy} onClick={calibrate}>
            Run calibration
          </button>
        </div>
        {busy && <ProgressBar pct={job.status === 'running' ? job.progress.pct : null} stage={job.progress.stage || 'Calibrating'} onCancel={job.cancel} cancelling={job.status === 'cancelling'} />}
        {job.status === 'cancelled' && <p role="status">Cancelled</p>}
        {job.status === 'error' && job.error && <ErrorState title="Calibration failed" detail={job.error.message} onRetry={calibrate} />}
        {job.status === 'done' && job.result && (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <MetricCard label="Origins (lowest-CRPS model)" value={bestByCrps(job.result)?.n_origins} />
              <MetricCard label="Holdout start" value={job.result.holdout_start} />
            </div>
            <Leaderboard fc={job.result} />
            <WarningList warnings={job.result.warnings} />
          </>
        )}
      </div>
    </section>
  )
}
