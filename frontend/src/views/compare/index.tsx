import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Activity, BadgeCheck, CircleAlert, CircleCheck, CircleDashed, CircleSlash, Gauge, GitCompare, History, LoaderCircle, Play, Scale, SlidersHorizontal, Sparkles, Target,
} from 'lucide-react'
import {
  Advanced, Button, ChartCard, ControlCard, EmptyState, ErrorState, FormSection, Icon, InfoTip, JobProgress, NumberField, Notice, PageHeader, SampleBadge, Section,
  Skeleton, StatGrid, StatTile, TableCard, TextField, WarningList, CheckField, type ChartMode,
} from '../../components'
import { ApiError, api, isRunStatusBody, type EngineInfo, type Forecast, type ForecastRequest, type SimRequest, type SimResult } from '../../api/client'
import { useJob } from '../../api/useJob'
import { FanOverlay, engineColor } from '../../charts/compare/FanOverlay'
import { VERDICT_TEXT, coverageSE, dmVerdict, engineMetrics } from '../../charts/compare/metrics'
import { CalibrationMap } from '../../charts/compare/CalibrationMap'
import { calibrationPoints, calibrationSummary, familyColor, has3d, modelFamily } from '../../charts/compare/calibrationPoints'
import { detectWebGL } from '../../charts/usePlotly'
import { useThemeTokens, type ThemeTokens } from '../../charts/plotTheme'
import { MISSING, engineName, fmtDate, minus, modelName, plainWords } from '../../lib/words'
import { friendlyError } from '../simulate/friendlyError'
import { estimateSimulate, SYNC_MAX_SECONDS } from '../useSimulate'

const MIN_ENGINES = 2
const MAX_ENGINES = 5
const DISPLAY_PATHS = 200

type RunState = 'pending' | 'running' | 'done' | 'error' | 'cancelled'

const pct = (v: number | null | undefined, d = 1) => (v == null || !Number.isFinite(v) ? MISSING : minus(`${(v * 100).toFixed(d)}%`))
const px = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? MISSING : minus(v.toLocaleString('en-US', { maximumFractionDigits: 2 })))
const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'
const wantsBackground = (e: unknown) => e instanceof ApiError && e.status === 422 && /background/i.test(e.message)
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')) }, { once: true })
  })

/** Background run polled once a second until it ends. Cancel (abort) also cancels the job on the server. */
export async function pollBackground(req: SimRequest, signal: AbortSignal | undefined, pollMs = 1000): Promise<SimResult> {
  const acc = await api.simulateBackground(req, signal)
  try {
    for (;;) {
      await sleep(pollMs, signal)
      const r = await api.run<SimResult>(acc.run_id)
      if (!isRunStatusBody(r)) return r as SimResult
      if (r.status === 'done') return (await api.run<SimResult>(acc.run_id)) as SimResult
      if (r.status === 'error') throw new ApiError(500, r.message || 'Run failed.')
      if (r.status === 'cancelled') throw new DOMException('Cancelled', 'AbortError')
    }
  } catch (e) {
    if (isAbort(e)) void api.cancelRun(acc.run_id).catch(() => {})
    throw e
  }
}

/** Gallery origin of the engine runs, read from the results themselves; the form values only fill in before any result. */
export function runOriginOf(results: SimResult[], form: { symbol: string; nPaths: number; horizon: number }) {
  const first = results[0]
  return {
    symbol: first?.data.symbol ?? form.symbol,
    runLabel: `${results.map((r) => engineName(r.engine)).join(', ')}, ${(first?.n_paths ?? form.nPaths).toLocaleString('en-US')} paths, ${first?.horizon_days ?? form.horizon} days`,
  }
}

/** Gallery origin of the calibration, read from the forecast that was run. */
export function calOriginOf(fc: Forecast | undefined, form: { symbol: string; engines: string[] }) {
  const engines = (fc?.request as { engines?: string[] } | undefined)?.engines ?? form.engines
  return { symbol: fc?.data.symbol ?? form.symbol, runLabel: `Calibration of ${engines.map((e) => engineName(e)).join(', ')} against the random walk` }
}

/** Same sync or background choice as the Path Fan: estimate first, and a 422 "use background" switches over. */
export async function simulateAuto(req: SimRequest, signal?: AbortSignal): Promise<SimResult> {
  const est = await estimateSimulate(req, signal)
  if (est.est_seconds > SYNC_MAX_SECONDS) return pollBackground(req, signal)
  try {
    return await api.simulate(req, signal)
  } catch (e) {
    if (wantsBackground(e)) return pollBackground(req, signal)
    throw e
  }
}

/** Plain-English explanations of every metric on this page. */
const HELP = {
  crps: 'Continuous Ranked Probability Score. It grades the whole forecast distribution against what really happened, so a forecast that is both sharp and honest scores best. Lower is better; 0 would be perfect.',
  coverage: 'The share of real outcomes that landed inside the model’s 90% range. A well calibrated model scores about 90%. Much lower means it is overconfident; much higher means its range is wider than it needs to be.',
  se: 'Standard error: how much the coverage number could wobble by pure chance, the square root of p times (1 minus p), divided by n. Rolling origins overlap, so the true wobble is larger than this.',
  pit: 'Probability Integral Transform histogram. Each bar counts how often the real outcome fell in that tenth of the model’s forecast distribution. Flat bars mean honest forecasts; a hump in the middle means ranges too wide; tall edges mean too narrow or biased.',
  dm: 'Diebold Mariano test: is the gap in the score to the random walk bigger than luck? Below 0.05 means the gap is unlikely to be chance.',
  verdict: 'Better than random walk only when the Diebold Mariano p value is below 0.05 AND the score is lower. Anything else is reported as not significantly different.',
  var95: 'Value at Risk: the loss (as a share of today’s price) that 95 of 100 simulated paths stay above at the horizon. Positive means a loss.',
  cvar95: 'Expected Shortfall: the average loss in the worst 5 of 100 paths. It says how bad the bad cases are, not just where they start.',
  pup: 'The share of simulated paths that end above today’s price.',
  maxdd: 'Maximum drawdown: the biggest fall from a peak to a later low along a path. This is the median of that number across paths.',
  p01: 'The price that only 1 in 100 simulated paths ends below, at the horizon.',
  p99: 'The price that only 1 in 100 simulated paths ends above, at the horizon.',
  vol: `Annual volatility measured on the ${DISPLAY_PATHS} display paths only, not on every simulated path.`,
}

function Th({ children, help }: { children: ReactNode; help?: string }) {
  return (
    <th scope="col" className="whitespace-nowrap text-left">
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
    <div role="img" aria-label={`Probability Integral Transform histogram, ${hist.length} bins: ${hist.join(', ')}`} className="flex items-end gap-px" style={{ height: 28, width: 70 }}>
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

const coverageText = (s: Forecast['scores'][number]) => {
  const se = coverageSE(s.coverage90, s.n_origins)
  return s.coverage90 == null ? MISSING : `${(s.coverage90 * 100).toFixed(0)}%${se != null ? ` ± ${(se * 100).toFixed(0)}%` : ''}`
}

function Leaderboard({ fc, tokens, origin }: { fc: Forecast; tokens: ThemeTokens; origin: { symbol?: string; runLabel?: string } }) {
  const rows = [...fc.scores]
  const columns = [
    { key: 'model', label: 'Model' },
    { key: 'crps', label: 'Continuous Ranked Probability Score', align: 'right' as const },
    { key: 'coverage', label: 'Coverage of the 90% range, with standard error', align: 'right' as const },
    { key: 'pit', label: 'Probability Integral Transform bins' },
    { key: 'dm', label: 'Diebold Mariano p value against the random walk', align: 'right' as const },
    { key: 'verdict', label: 'Verdict' },
  ]
  const ledger = rows.map((s) => ({
    model: modelName(s.model),
    crps: s.crps == null ? MISSING : s.crps.toFixed(4),
    coverage: `${coverageText(s)} (${s.n_origins} forecast origins)`,
    pit: s.pit_hist.length > 0 ? s.pit_hist.join(', ') : MISSING,
    dm: s.dm_pvalue == null ? MISSING : s.dm_pvalue.toFixed(3),
    verdict: VERDICT_TEXT[dmVerdict(s)],
  }))
  return (
    <TableCard
      title="Leaderboard"
      subtitle={`Models scored on a rolling holdout from ${fmtDate(fc.holdout_start)}.`}
      info="The continuous ranked probability score is the main score (lower is better). The verdict only says better when the difference to a random walk is statistically significant."
      icon={BadgeCheck}
      columns={columns}
      rows={ledger}
      isSample={fc.data.is_sample}
      galleryOrigin={origin}
      note="Coverage is the share of outcomes inside the 90% interval (the target is 90%). The plus or minus figure is the binomial standard error."
    >
      <div className="grid min-w-0 gap-2" data-testid="leaderboard">
        <div className="ledger-wrap" style={{ maxHeight: 480 }}>
          <table className="ledger num" aria-label="Leaderboard">
            <thead>
              <tr>
                <Th>Model</Th>
                <Th help={HELP.crps}>Score</Th>
                <Th help={`${HELP.coverage} ${HELP.se}`}>Coverage of the 90% range</Th>
                <Th help={HELP.pit}>Probability Integral Transform</Th>
                <Th help={HELP.dm}>Diebold Mariano p value</Th>
                <Th help={HELP.verdict}>Verdict</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => {
                const v = dmVerdict(s)
                return (
                  <tr key={s.model} data-testid="lb-row" data-verdict={v} style={{ background: v === 'better' ? 'color-mix(in srgb, var(--up) 12%, transparent)' : undefined }}>
                    <th scope="row" className="text-left font-semibold">
                      <span className="inline-flex items-center gap-2">
                        <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: familyColor(modelFamily(s.model), tokens) }} />
                        {modelName(s.model)}
                      </span>
                    </th>
                    <td className="num-cell">{s.crps == null ? MISSING : s.crps.toFixed(4)}</td>
                    <td className="num-cell">
                      {coverageText(s)} <span className="text-xs text-muted">({s.n_origins} forecast origins)</span>
                    </td>
                    <td>{s.pit_hist.length > 0 ? <PitBars hist={s.pit_hist} /> : MISSING}</td>
                    <td className="num-cell">{s.dm_pvalue == null ? MISSING : s.dm_pvalue.toFixed(3)}</td>
                    <td>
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
          Rolling origins overlap, so the true uncertainty is larger than the standard error shown.
          <InfoTip text="A model is marked better than random walk only when the Diebold Mariano p value is below 0.05 and its score is lower." />
        </p>
      </div>
    </TableCard>
  )
}

const STATE_ICON = { pending: CircleDashed, running: LoaderCircle, done: CircleCheck, error: CircleAlert, cancelled: CircleSlash } as const
const STATE_TEXT: Record<RunState, string> = { pending: 'pending', running: 'running', done: 'done', error: 'failed', cancelled: 'Cancelled' }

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
        const r = await simulateAuto(req, ctl.current.signal)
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
  const allWarnings = results.flatMap((r) => r.warnings.map((w) => `${engineName(r.engine)}: ${plainWords(w)}`))
  const sampleData = results.some((r) => r.data.is_sample)
  const metrics = results.map(engineMetrics)
  const varList = metrics.map((m) => m.var95).filter((v) => Number.isFinite(v))
  const varMin = varList.length ? Math.min(...varList) : null
  const varMax = varList.length ? Math.max(...varList) : null
  // Captions come from the runs that produced the results, not from the live form.
  const runOrigin = runOriginOf(results, { symbol: sym, nPaths: nPaths ?? 0, horizon: horizon ?? 0 })

  const fc = job.status === 'done' ? job.result : undefined
  const calPoints = useMemo(() => (fc ? calibrationPoints(fc) : []), [fc])
  const disable3d = !webgl ? 'Needs WebGL' : !has3d(calPoints) ? 'Needs the band series from the API' : false
  const calOrigin = calOriginOf(fc, { symbol: sym, engines: selected })

  const tailColumns = [
    { key: 'engine', label: 'Engine' },
    { key: 'var95', label: 'Value at Risk 95%', align: 'right' as const },
    { key: 'cvar95', label: 'Expected Shortfall 95%', align: 'right' as const },
    { key: 'pup', label: 'Chance of a gain', align: 'right' as const },
    { key: 'maxdd', label: 'Median maximum drawdown', align: 'right' as const },
    { key: 'p01', label: 'End price at the 1st percentile', align: 'right' as const },
    { key: 'p99', label: 'End price at the 99th percentile', align: 'right' as const },
    { key: 'vol', label: `Annual volatility (from ${DISPLAY_PATHS} display paths)`, align: 'right' as const },
  ]
  const tailRows = metrics.map((m) => ({
    engine: engineName(m.engine), var95: pct(m.var95), cvar95: pct(m.cvar95), pup: pct(m.pUp), maxdd: pct(m.maxDdMedian), p01: px(m.p01), p99: px(m.p99), vol: pct(m.annVol),
  }))

  return (
    <section aria-label="Engine compare" className="grid min-w-0 max-w-full gap-5" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <PageHeader view="compare" chips={sampleData ? <SampleBadge /> : undefined} />

      <Section id="compare-setup" title="Setup" icon={SlidersHorizontal} reveal={false} className="grid min-w-0 gap-5">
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
          <TextField label="Symbol" value={symbol} onChange={(e) => setSymbol(e.target.value)} help="The ticker to simulate, for example SPY, Apple or Bitcoin." />
          <NumberField label="Horizon (trading days)" value={horizon} onChange={setHorizon} min={1} max={2520} step={1} help="How many trading days ahead each engine simulates. 63 is about three months." />
          <NumberField label="Paths per engine" value={nPaths} onChange={setNPaths} min={1} max={100000} step="any" help="How many random futures each engine draws. More paths means smoother tail estimates but a longer wait." />
        </FormSection>

        <FormSection title={`Engines (${MIN_ENGINES} to ${MAX_ENGINES}, one asset only)`} icon={GitCompare} help="Pick two to five models. Engines for several assets, such as the copula, are not offered here." min={150}>
          {enginesErr ? (
            <ErrorState title="Could not load engines" detail={friendlyError(enginesErr)} />
          ) : engines == null ? (
            <Skeleton lines={2} label="Loading engines" />
          ) : engines.length === 0 ? (
            <EmptyState title="No engines available" hint="The backend reported no engines for a single asset." icon={CircleSlash} />
          ) : (
            engines.map((e) => {
              const on = selected.includes(e.name)
              return (
                <div key={e.name} className="glass lift flex min-w-0 items-center gap-2 overflow-hidden px-2.5 py-2 [&>div:last-child]:min-w-0 [&_label]:truncate" style={{ background: on ? 'var(--hover)' : undefined }}>
                  <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: familyColor(modelFamily(e.name), tokens) }} />
                  <CheckField label={engineName(e.name)} checked={on} disabled={!on && selected.length >= MAX_ENGINES} onChange={() => toggle(e.name)} title={e.description ? plainWords(e.description) : undefined} />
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
            <NumberField label="Seed" value={seed} onChange={setSeed} min={0} step={1} help="The random number starting point. The same seed gives the same result every time." />
          </div>
        </Advanced>
      </ControlCard>
      </Section>

      <Section id="compare-results" title="Engine results" icon={Scale} reveal={false} className="grid min-w-0 gap-5">
      {running && (
        <div data-testid="run-progress">
          <JobProgress label="Comparison" pct={total > 0 ? (doneCount / total) * 100 : null} stage={`Engine ${Math.min(doneCount + 1, total)} of ${total}`} onCancel={cancel} />
        </div>
      )}
      {total > 0 && (
        <ul className="flex flex-wrap gap-2 text-sm" data-testid="engine-status" aria-label="Progress for each engine">
          {Object.entries(states).map(([e, s]) => (
            <li key={e} className="glass lozenge inline-flex items-center gap-2 px-3 py-1.5" data-state={s}>
              <Icon icon={STATE_ICON[s]} size={14} className={s === 'running' ? 'animate-spin text-accent' : s === 'done' ? 'text-up' : s === 'error' ? 'text-down' : 'text-muted'} />
              {engineName(e)}: {STATE_TEXT[s]}
            </li>
          ))}
        </ul>
      )}
      {Object.entries(errors).map(([e, m]) => (
        <ErrorState key={e} title={`${engineName(e)} failed`} detail={friendlyError(m)} />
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
              label="Value at Risk 95% range"
              value={varMin == null || varMax == null ? null : `${pct(varMin)} to ${pct(varMax)}`}
              icon={Gauge}
              tone="warn"
              help={HELP.var95}
            />
            <StatTile
              label="Engine disagreement on Value at Risk 95%"
              value={varMin == null || varMax == null ? null : (varMax - varMin) * 100}
              format={(n) => `${n.toFixed(1)} points`}
              icon={Scale}
              tone={varMin != null && varMax != null && varMax - varMin > 0.05 ? 'down' : 'up'}
              help="The gap between the most and least pessimistic engine, in percentage points of the starting price. A small gap means the models agree about the tail risk."
            />
          </StatGrid>

          <ChartCard
            title="Median and 90% band by engine"
            subtitle="Median line; shaded band holds 90% of paths."
            info="Where the lines and bands separate, the engines disagree. Click a legend entry or untick an engine to hide it. The solid line is the median path; the shaded band holds 90 of 100 simulated paths."
            icon={Activity}
            isSample={sampleData}
            galleryOrigin={runOrigin}
            summary={`Fan overlay of ${shown.length} engines: ${shown.map((r) => engineName(r.engine)).join(', ')}.`}
            testId="fan-card"
          >
            {({ height }) => (
              <div className="grid min-w-0 gap-2">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1" role="group" aria-label="Show engines">
                  {results.map((r, i) => (
                    <div key={r.engine} className="flex items-center gap-1.5">
                      <span aria-hidden="true" className="size-3 rounded" style={{ background: engineColor(tokens, i) }} />
                      <CheckField label={engineName(r.engine)} checked={visible[r.engine] !== false} onChange={(v) => setVisible((s) => ({ ...s, [r.engine]: v }))} />
                    </div>
                  ))}
                </div>
                <div className="min-w-0 overflow-hidden">
                  <FanOverlay results={shown} height={height - 40} />
                </div>
              </div>
            )}
          </ChartCard>

          <TableCard
            title="Tail risk by engine"
            subtitle="Loss as a share of the starting price (positive means a loss)."
            info="Compare rows to see which engine is most worried about the bad cases."
            icon={Target}
            columns={tailColumns}
            rows={tailRows}
            isSample={sampleData}
            galleryOrigin={runOrigin}
          >
            <div className="ledger-wrap" style={{ maxHeight: 420 }}>
              <table className="ledger num" data-testid="tail-table" aria-label="Tail risk by engine">
                <caption className="sr-only">
                  Value at Risk and Expected Shortfall are loss fractions of the starting price at the horizon (positive means a loss). Maximum drawdown is the median across paths. Volatility is realised on the displayed paths.
                </caption>
                <thead>
                  <tr>
                    <Th>Engine</Th>
                    <Th help={HELP.var95}>Value at Risk 95%</Th>
                    <Th help={HELP.cvar95}>Expected Shortfall 95%</Th>
                    <Th help={HELP.pup}>Chance of a gain</Th>
                    <Th help={HELP.maxdd}>Median maximum drawdown</Th>
                    <Th help={HELP.p01}>End price at the 1st percentile</Th>
                    <Th help={HELP.p99}>End price at the 99th percentile</Th>
                    <Th help={HELP.vol}>Annual volatility (from {DISPLAY_PATHS} display paths)</Th>
                  </tr>
                </thead>
                <tbody>
                  {metrics.map((m, i) => (
                    <tr key={m.engine} data-testid="tail-row">
                      <th scope="row" className="text-left font-semibold">
                        <span className="inline-flex items-center gap-2">
                          <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: engineColor(tokens, i) }} />
                          {engineName(m.engine)}
                        </span>
                      </th>
                      <td className="num-cell">{pct(m.var95)}</td>
                      <td className="num-cell">{pct(m.cvar95)}</td>
                      <td className="num-cell">{pct(m.pUp)}</td>
                      <td className="num-cell">{pct(m.maxDdMedian)}</td>
                      <td className="num-cell">{px(m.p01)}</td>
                      <td className="num-cell">{px(m.p99)}</td>
                      <td className="num-cell">{pct(m.annVol)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </TableCard>
          <WarningList warnings={allWarnings} />
        </>
      )}
      </Section>

      <Section id="compare-calibration" title="Calibration" icon={History} reveal={false} className="grid min-w-0 gap-5">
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
          Does a model&apos;s 90% range hold about 90% of the time? A lower score is better.
          <InfoTip text="Engines are scored as Monte Carlo models against a random walk, using the default holdout and horizon. When a model says 90% of outcomes will land in a range, calibration checks whether that really happens about 90% of the time." />
        </p>
      </ControlCard>

      {busy && <JobProgress label="Calibration" pct={job.status === 'running' ? job.progress.pct : null} stage={plainWords(job.progress.stage) || 'Calibrating'} onCancel={job.cancel} cancelling={job.status === 'cancelling'} />}
      {job.status === 'cancelled' && <Notice icon={CircleSlash}>Cancelled</Notice>}
      {job.status === 'error' && job.error && <ErrorState title="Calibration failed" detail={friendlyError(job.error.message)} onRetry={calibrate} />}
      {fc && (
        <>
          <StatGrid>
            <StatTile label="Forecast origins for the best model" value={bestByCrps(fc)?.n_origins} icon={History} tone="accent" countUp help="How many rolling forecast start dates were scored for the best model. More origins make every score steadier." />
            <StatTile label="Holdout start" value={fmtDate(fc.holdout_start)} icon={Target} help="The first date the models were tested on. Everything they predict after this date was hidden from them when they were fitted." />
            <StatTile label="Best model by score" value={bestByCrps(fc) ? modelName(bestByCrps(fc)!.model) : null} icon={BadgeCheck} tone="up" help={HELP.crps} />
            <StatTile label="Models scored" value={fc.scores.length} icon={Scale} countUp help="Models scored on the same holdout, including the random walk baseline." />
          </StatGrid>

          <ChartCard
            title="Calibration map"
            subtitle="One point per model; nearer the origin is better."
            info="Left is a sharper forecast (lower score). Down is better calibration (the 90% range really holds about 90% of outcomes). In 3D the height is how wide the model's 90% band is, as a share of its forecast. Colour is the engine family."
            icon={Scale}
            mode={calMode}
            onModeChange={setCalMode}
            modeLabels={{ '2d': '2D map', '3d': '3D scatter' }}
            disable3d={disable3d}
            cameraRef={calCamera}
            cameraPresets
            isSample={fc.data.is_sample}
            galleryOrigin={calOrigin}
            summary={calibrationSummary(calPoints)}
            testId="calibration-card"
          >
            {({ height }) => <CalibrationMap key={calMode} points={calPoints} mode={calMode} height={height} cameraRef={calCamera} />}
          </ChartCard>

          <Leaderboard fc={fc} tokens={tokens} origin={calOrigin} />
          <WarningList warnings={(fc.warnings ?? []).map((w) => plainWords(w))} />
        </>
      )}
      </Section>
    </section>
  )
}
