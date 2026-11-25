import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Activity, BadgeCheck, CircleAlert, CircleCheck, CircleDashed, CircleSlash, Gauge, GitCompare, History, LoaderCircle, Play, Scale, SlidersHorizontal, Sparkles, Target,
} from 'lucide-react'
import {
  Advanced, Button, ChartCard, ControlCard, EmptyState, ErrorState, FormSection, Icon, InfoTip, JobProgress, NumberField, Notice, PageHeader, SampleBadge, Section,
  Skeleton, StatGrid, StatTile, TextField, WarningList, CheckField, type ChartMode,
} from '../../components'
import { ApiError, api, type EngineInfo, type Forecast, type ForecastRequest, type SimRequest, type SimResult } from '../../api/client'
import { useJob } from '../../api/useJob'
import { FanOverlay, engineColor } from '../../charts/compare/FanOverlay'
import { VERDICT_TEXT, coverageSE, dmVerdict, engineMetrics } from '../../charts/compare/metrics'
import { CalibrationMap } from '../../charts/compare/CalibrationMap'
import { calibrationPoints, calibrationSummary, familyColor, has3d, modelFamily } from '../../charts/compare/calibrationPoints'
import { detectWebGL } from '../../charts/usePlotly'
import { useThemeTokens, type ThemeTokens } from '../../charts/plotTheme'

const MIN_ENGINES = 2
const MAX_ENGINES = 5
const DISPLAY_PATHS = 200

type RunState = 'pending' | 'running' | 'done' | 'error' | 'cancelled'

const pct = (v: number | null | undefined, d = 1) => (v == null || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(d)}%`)
const px = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '—' : v.toLocaleString(undefined, { maximumFractionDigits: 2 }))
const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'

/** Plain-English explanations of every metric on this page. */
const HELP = {
  crps: 'Continuous Ranked Probability Score. It grades the whole forecast distribution against what really happened, so a forecast that is both sharp and honest scores best. Lower is better; 0 would be perfect.',
  coverage: 'The share of real outcomes that landed inside the model’s 90% range. A well-calibrated model scores about 90%. Much lower means it is overconfident; much higher means its range is wider than it needs to be.',
  se: 'Standard error: how much the coverage number could wobble by pure chance, √(p(1−p)/n). Rolling origins overlap, so the true wobble is larger than this.',
  pit: 'Probability Integral Transform histogram. Each bar counts how often the real outcome fell in that tenth of the model’s forecast distribution. Flat bars mean honest forecasts; a hump in the middle means ranges too wide; tall edges mean too narrow or biased.',
  dm: 'Diebold-Mariano test: is the gap in CRPS to the random walk bigger than luck? Below 0.05 means the gap is unlikely to be chance.',
  verdict: 'Better than random walk only when the DM p-value is below 0.05 AND the CRPS is lower. Anything else is reported as not significantly different.',
  var95: 'Value at Risk: the loss (as a share of today’s price) that 95 of 100 simulated paths stay above at the horizon. Positive means a loss.',
  cvar95: 'Conditional VaR: the average loss in the worst 5 of 100 paths. It says how bad the bad cases are, not just where they start.',
  pup: 'The share of simulated paths that end above today’s price.',
  maxdd: 'Max drawdown: the biggest peak-to-trough fall along a path. This is the median of that number across paths.',
  p01: 'The price that only 1 in 100 simulated paths ends below, at the horizon.',
  p99: 'The price that only 1 in 100 simulated paths ends above, at the horizon.',
  vol: `Annualised volatility measured on the ${DISPLAY_PATHS} display paths only, not on every simulated path.`,
}

function Th({ children, help }: { children: ReactNode; help?: string }) {
  return (
    <th className="whitespace-nowrap p-2 text-left text-xs font-semibold text-muted">
      <span className="inline-flex items-center gap-1">
        {children}
        {help && <InfoTip text={help} />}
      </span>
    </th>
  )
}

function PitBars({ hist }: { hist: number[] }) {
  const max = Math.max(1, ...hist)
  return (
    <div role="img" aria-label={`PIT histogram, ${hist.length} bins: ${hist.join(', ')}`} className="flex items-end gap-px" style={{ height: 28, width: 70 }}>
      {hist.map((c, i) => (
        <div key={i} style={{ flex: 1, height: `${Math.max(4, (c / max) * 100)}%`, background: 'var(--grad)', borderRadius: 2, opacity: 0.9 }} />
      ))}
    </div>
  )
}

function bestByCrps(fc: Forecast) {
  const ok = fc.scores.filter((s) => s.crps != null && Number.isFinite(s.crps))
  return ok.length ? ok.reduce((a, b) => ((b.crps as number) < (a.crps as number) ? b : a)) : undefined
}

function Leaderboard({ fc, tokens }: { fc: Forecast; tokens: ThemeTokens }) {
  const rows = [...fc.scores]
  return (
    <div className="grid min-w-0 gap-2" data-testid="leaderboard">
      <div className="max-w-full overflow-x-auto">
        <table className="num w-full text-sm">
          <thead>
            <tr className="border-b border-line">
              <Th>Model</Th>
              <Th help={HELP.crps}>CRPS</Th>
              <Th help={`${HELP.coverage} ${HELP.se}`}>cov90 ± SE</Th>
              <Th help={HELP.pit}>PIT</Th>
              <Th help={HELP.dm}>DM p vs random walk</Th>
              <Th help={HELP.verdict}>Verdict</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const v = dmVerdict(s)
              const se = coverageSE(s.coverage90, s.n_origins)
              return (
                <tr key={s.model} data-testid="lb-row" data-verdict={v} className="border-t border-line" style={{ background: v === 'better' ? 'color-mix(in srgb, var(--up) 12%, transparent)' : undefined }}>
                  <td className="p-2 font-semibold">
                    <span className="inline-flex items-center gap-2">
                      <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: familyColor(modelFamily(s.model), tokens) }} />
                      {s.model}
                    </span>
                  </td>
                  <td className="p-2">{s.crps == null ? '—' : s.crps.toFixed(4)}</td>
                  <td className="p-2">
                    {s.coverage90 == null ? '—' : `${(s.coverage90 * 100).toFixed(0)}%`}
                    {se != null && ` ± ${(se * 100).toFixed(0)}%`} <span className="text-xs text-muted">(n={s.n_origins})</span>
                  </td>
                  <td className="p-2">{s.pit_hist.length > 0 ? <PitBars hist={s.pit_hist} /> : '—'}</td>
                  <td className="p-2">{s.dm_pvalue == null ? '—' : s.dm_pvalue.toFixed(3)}</td>
                  <td className="p-2">
                    {v === 'better' ? (
                      <strong className="inline-flex items-center gap-1 text-up">
                        <Icon icon={BadgeCheck} size={14} />
                        {VERDICT_TEXT[v]}
                      </strong>
                    ) : (
                      VERDICT_TEXT[v]
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="flex items-center gap-1 text-xs text-muted">
        cov90 = share of outcomes inside the 90% interval (target 90%). ± is the binomial SE.
        <InfoTip text="Rolling origins overlap, so the true uncertainty is larger than the SE shown. A model is marked better than random walk only when the Diebold-Mariano p-value is below 0.05 and its CRPS is lower." />
      </p>
    </div>
  )
}

const STATE_ICON = { pending: CircleDashed, running: LoaderCircle, done: CircleCheck, error: CircleAlert, cancelled: CircleSlash } as const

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
  const [calMode, setCalMode] = useState<ChartMode>('2d')
  const ctl = useRef<AbortController | null>(null)
  const cancelled = useRef(false)
  const calCamera = useRef<HTMLDivElement | null>(null)
  const tokens = useThemeTokens()
  const webgl = useMemo(() => detectWebGL(), [])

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
  const doneCount = Object.values(states).filter((s) => s === 'done' || s === 'error' || s === 'cancelled').length
  const total = Object.keys(states).length
  const allWarnings = results.flatMap((r) => r.warnings.map((w) => `${r.engine}: ${w}`))
  const sampleData = results.some((r) => r.data.is_sample)
  const metrics = results.map(engineMetrics)
  const varList = metrics.map((m) => m.var95).filter((v) => Number.isFinite(v))
  const varMin = varList.length ? Math.min(...varList) : null
  const varMax = varList.length ? Math.max(...varList) : null

  const fc = job.status === 'done' ? job.result : undefined
  const calPoints = useMemo(() => (fc ? calibrationPoints(fc) : []), [fc])
  const disable3d = !webgl ? 'Needs WebGL' : !has3d(calPoints) ? 'Needs the band series from the API' : false

  return (
    <section aria-label="Engine compare" className="grid min-w-0 max-w-full gap-5" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <PageHeader view="compare" chips={sampleData ? <SampleBadge /> : undefined} />

      <Section id="compare-setup" title="Setup" reveal={false} className="grid min-w-0 gap-5">
      <ControlCard
        title="Compare engines"
        icon={SlidersHorizontal}
        description="Same data and seed for every engine."
        onSubmit={() => void run()}
        actions={
          <>
            <Button type="submit" variant="primary" icon={Play} disabled={!inputsOk || !countOk || running} loading={running}>
              Run comparison
            </Button>
            <span className="text-xs text-muted">Engines run in turn.</span>
          </>
        }
      >
        <FormSection title="Data and simulation" icon={Activity} help="Every engine gets exactly these settings, so any difference in the results comes from the model, not the inputs.">
          <TextField label="Symbol" value={symbol} onChange={(e) => setSymbol(e.target.value)} help="The ticker to simulate, for example SPY or BTC/USD." />
          <NumberField label="Horizon (trading days)" value={horizon} onChange={setHorizon} min={1} max={2520} step={1} help="How many trading days ahead each engine simulates. 63 is about three months." />
          <NumberField label="Paths per engine" value={nPaths} onChange={setNPaths} min={1} max={100000} step="any" help="How many random futures each engine draws. More paths means smoother tail estimates but a longer wait." />
        </FormSection>

        <FormSection title={`Engines (${MIN_ENGINES} to ${MAX_ENGINES}, single-asset only)`} icon={GitCompare} help="Pick two to five models. Multi-asset engines such as the copula are not offered here." min={150}>
          {enginesErr ? (
            <ErrorState title="Could not load engines" detail={enginesErr} />
          ) : engines == null ? (
            <Skeleton lines={2} label="Loading engines" />
          ) : engines.length === 0 ? (
            <EmptyState title="No engines available" hint="The backend reported no single-asset engines." icon={CircleSlash} />
          ) : (
            engines.map((e) => {
              const on = selected.includes(e.name)
              return (
                <div key={e.name} className="glass lift flex min-w-0 items-center gap-2 overflow-hidden rounded-control px-2.5 py-2 [&>div:last-child]:min-w-0 [&_label]:truncate" style={{ background: on ? 'var(--hover)' : undefined }}>
                  <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: familyColor(modelFamily(e.name), tokens) }} />
                  <CheckField label={e.name} checked={on} disabled={!on && selected.length >= MAX_ENGINES} onChange={() => toggle(e.name)} title={e.description} />
                </div>
              )
            })
          )}
          {!countOk && engines != null && engines.length > 0 && (
            <span role="alert" className="text-xs text-down">Select between {MIN_ENGINES} and {MAX_ENGINES} engines.</span>
          )}
        </FormSection>
        <Advanced persistKey="compare-form" hint="Seed">
          <div className="grid min-w-0 gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))' }}>
            <NumberField label="Seed" value={seed} onChange={setSeed} min={0} step={1} help="The random-number starting point. The same seed gives the same result every time." />
          </div>
        </Advanced>
      </ControlCard>
      </Section>

      <Section id="compare-results" title="Engine results" reveal={false} className="grid min-w-0 gap-5">
      {running && (
        <div data-testid="run-progress">
          <JobProgress label="Comparison" pct={total > 0 ? (doneCount / total) * 100 : null} stage={`Engine ${Math.min(doneCount + 1, total)} of ${total}`} onCancel={cancel} />
        </div>
      )}
      {total > 0 && (
        <ul className="flex flex-wrap gap-2 text-sm" data-testid="engine-status" aria-label="Per-engine progress">
          {Object.entries(states).map(([e, s]) => (
            <li key={e} className="glass inline-flex items-center gap-2 px-3 py-1.5" data-state={s}>
              <Icon icon={STATE_ICON[s]} size={14} className={s === 'running' ? 'animate-spin text-accent' : s === 'done' ? 'text-up' : s === 'error' ? 'text-down' : 'text-muted'} />
              {e}: {s === 'running' ? 'running…' : s === 'cancelled' ? 'Cancelled' : s === 'error' ? 'failed' : s}
            </li>
          ))}
        </ul>
      )}
      {Object.entries(errors).map(([e, m]) => (
        <ErrorState key={e} title={`${e} failed`} detail={m} />
      ))}

      {results.length === 0 && !running && total === 0 && (
        <EmptyState
          icon={GitCompare}
          title="Nothing to compare yet"
          hint="Pick two to five engines and run."
        />
      )}

      {results.length > 0 && (
        <>
          <StatGrid>
            <StatTile label="Engines compared" value={results.length} icon={GitCompare} tone="accent" help="How many engines finished a simulation on the same data and seed." />
            <StatTile
              label="VaR 95% range"
              value={varMin == null || varMax == null ? null : `${pct(varMin)} to ${pct(varMax)}`}
              icon={Gauge}
              tone="warn"
              help={HELP.var95}
            />
            <StatTile
              label="Engine disagreement on VaR 95%"
              value={varMin == null || varMax == null ? null : (varMax - varMin) * 100}
              format={(n) => `${n.toFixed(1)} pts`}
              icon={Scale}
              tone={varMin != null && varMax != null && varMax - varMin > 0.05 ? 'down' : 'up'}
              help="The gap between the most and least pessimistic engine, in percentage points of the starting price. A small gap means the models agree about the tail risk."
            />
          </StatGrid>

          <ChartCard
            title="Median and 5%-95% band by engine"
            subtitle="Median line; shaded band holds 90% of paths."
            info="Where the lines and bands separate, the engines disagree. Click a legend entry or untick an engine to hide it. The solid line is the median path; the shaded band holds 90 of 100 simulated paths."
            icon={Activity}
            isSample={sampleData}
            summary={`Fan overlay of ${shown.length} engines: ${shown.map((r) => r.engine).join(', ')}.`}
            testId="fan-card"
          >
            {({ height }) => (
              <div className="grid min-w-0 gap-2">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1" role="group" aria-label="Show engines">
                  {results.map((r, i) => (
                    <div key={r.engine} className="flex items-center gap-1.5">
                      <span aria-hidden="true" className="size-3 rounded" style={{ background: engineColor(tokens, i) }} />
                      <CheckField label={r.engine} checked={visible[r.engine] !== false} onChange={(v) => setVisible((s) => ({ ...s, [r.engine]: v }))} />
                    </div>
                  ))}
                </div>
                <div className="min-w-0 overflow-hidden">
                  <FanOverlay results={shown} height={height - 40} />
                </div>
              </div>
            )}
          </ChartCard>

          <ChartCard
            title="Tail risk by engine"
            subtitle="Loss as a share of the starting price (positive = loss)."
            info="Compare rows to see which engine is most worried about the bad cases."
            icon={Target}
            fullscreenable={false}
            isSample={sampleData}
          >
            <div className="max-w-full overflow-x-auto">
              <table className="num w-full text-sm" data-testid="tail-table">
                <caption className="sr-only">
                  VaR/CVaR are loss fractions of S0 at the horizon (positive = loss). Max drawdown is the median across paths. Vol is realised on the displayed paths.
                </caption>
                <thead>
                  <tr className="border-b border-line">
                    <Th>Engine</Th>
                    <Th help={HELP.var95}>VaR95</Th>
                    <Th help={HELP.cvar95}>CVaR95</Th>
                    <Th help={HELP.pup}>P(up)</Th>
                    <Th help={HELP.maxdd}>Max DD (median)</Th>
                    <Th help={HELP.p01}>Terminal p01</Th>
                    <Th help={HELP.p99}>Terminal p99</Th>
                    <Th help={HELP.vol}>Ann. vol (from {DISPLAY_PATHS} display paths)</Th>
                  </tr>
                </thead>
                <tbody>
                  {metrics.map((m, i) => (
                    <tr key={m.engine} data-testid="tail-row" className="border-t border-line">
                      <td className="p-2 font-semibold">
                        <span className="inline-flex items-center gap-2">
                          <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: engineColor(tokens, i) }} />
                          {m.engine}
                        </span>
                      </td>
                      <td className="p-2">{pct(m.var95)}</td>
                      <td className="p-2">{pct(m.cvar95)}</td>
                      <td className="p-2">{pct(m.pUp)}</td>
                      <td className="p-2">{pct(m.maxDdMedian)}</td>
                      <td className="p-2">{px(m.p01)}</td>
                      <td className="p-2">{px(m.p99)}</td>
                      <td className="p-2">{pct(m.annVol)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ChartCard>
          <WarningList warnings={allWarnings} />
        </>
      )}
      </Section>

      <Section id="compare-calibration" title="Calibration" reveal={false} className="grid min-w-0 gap-5">
      <ControlCard
        title="Calibration on history"
        icon={History}
        ariaLabel="Calibration on history"
        description="Selected engines against a random walk on a rolling holdout."
        onSubmit={calibrate}
        actions={
          <Button type="submit" variant="primary" icon={Sparkles} disabled={!countOk || !sym || busy} loading={busy}>
            Run calibration
          </Button>
        }
      >
        <p className="flex items-center gap-1 text-sm text-muted">
          Does a model&apos;s 90% range hold about 90% of the time? Lower CRPS is better.
          <InfoTip text="Engines are scored as mc:<engine> against a random walk, using the default holdout and horizon. When a model says 90% of outcomes will land in a range, calibration checks whether that really happens about 90% of the time." />
        </p>
      </ControlCard>

      {busy && <JobProgress label="Calibration" pct={job.status === 'running' ? job.progress.pct : null} stage={job.progress.stage || 'Calibrating'} onCancel={job.cancel} cancelling={job.status === 'cancelling'} />}
      {job.status === 'cancelled' && <Notice icon={CircleSlash}>Cancelled</Notice>}
      {job.status === 'error' && job.error && <ErrorState title="Calibration failed" detail={job.error.message} onRetry={calibrate} />}
      {fc && (
        <>
          <StatGrid>
            <StatTile label="Origins (lowest-CRPS model)" value={bestByCrps(fc)?.n_origins} icon={History} tone="accent" countUp help="How many rolling forecast start dates were scored for the best model. More origins make every score steadier." />
            <StatTile label="Holdout start" value={fc.holdout_start} icon={Target} help="The first date the models were tested on. Everything they predict after this date was hidden from them when they were fitted." />
            <StatTile label="Best model by CRPS" value={bestByCrps(fc)?.model} icon={BadgeCheck} tone="up" help={HELP.crps} />
            <StatTile label="Models scored" value={fc.scores.length} icon={Scale} countUp help="Models scored on the same holdout, including the random-walk baseline." />
          </StatGrid>

          <ChartCard
            title="Calibration map"
            subtitle="One point per model; nearer the origin is better."
            info="Left is a sharper forecast (lower CRPS). Down is better calibration (the 90% range really holds about 90% of outcomes). In 3D the height is how wide the model's 90% band is, as a share of its forecast. Colour is the engine family."
            icon={Scale}
            mode={calMode}
            onModeChange={setCalMode}
            modeLabels={{ '2d': '2D map', '3d': '3D scatter' }}
            disable3d={disable3d}
            cameraRef={calCamera}
            cameraPresets
            isSample={fc.data.is_sample}
            summary={calibrationSummary(calPoints)}
            testId="calibration-card"
          >
            {({ height }) => <CalibrationMap key={calMode} points={calPoints} mode={calMode} height={height} cameraRef={calCamera} />}
          </ChartCard>

          <ChartCard
            title="Leaderboard"
            subtitle={`Models scored on a rolling holdout from ${fc.holdout_start}.`}
            info="CRPS is the main score (lower is better). The verdict only says better when the difference to a random walk is statistically significant."
            icon={BadgeCheck}
            fullscreenable={false}
            isSample={fc.data.is_sample}
          >
            <Leaderboard fc={fc} tokens={tokens} />
          </ChartCard>
          <WarningList warnings={fc.warnings} />
        </>
      )}
      </Section>
    </section>
  )
}
