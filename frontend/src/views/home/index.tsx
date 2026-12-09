import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, FlaskConical, GitCompare, History, Layers, TrendingUp, Waypoints } from 'lucide-react'
import type { DataSeries, RunSummary, SimResult } from '../../api/client'
import { asHist, OutcomeHistogram, percentilePrice, SimChart } from '../../charts/sim'
import { AdviceChip } from '../../components/Badge'
import { ButtonLink, CountUp, Icon, SampleBadge, Segmented, SkeletonFan, Stagger, StaggerItem, useIsMobile } from '../../components'
import { fmtInt, fmtPct, fmtPrice } from '../../lib/format'
import { engineName, fmtDate, modelName, plainWords, runKindName } from '../../lib/words'
import { methodLabel as historyMethodLabel } from '../history/summary'
import { verdictText } from '../simulate/verdict'
import { freshness, maxDrawdown, realisedVol, rollingVol, sparkPaths, summariseVol, trailingReturn, type VolSummary } from './metrics'
import {
  HORIZONS, useAssetData, useEngineCatalogue, useHealth, useHeroSim, useModelCatalogue, useRunList, useStrategies, WATCHLIST, type HorizonValue,
} from './queries'
import { Dot, EYEBROW, Panel, PanelError, PanelSkeleton, Triplet, type DotTone } from './ui'

/** The saved run's method in full words: an engine, a list of models, a backtest mode or a search method. */
function methodLabel(kind: RunSummary['kind'], method: string): string {
  if (kind === 'simulate') return engineName(method)
  if (kind === 'forecast') return method.split(',').map((m) => modelName(m.trim())).join(', ')
  return historyMethodLabel(method)
}

function ago(iso: string): string {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return plainWords(iso)
  const s = Math.max(0, (Date.now() - t) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return `${Math.floor(s / 86400)} d ago`
}

const signTone = (v: number | null) => (v == null || v === 0 ? 'text-ink' : v > 0 ? 'text-gain' : 'text-loss')
const FRESH: Record<NonNullable<ReturnType<typeof freshness>>, { tone: DotTone; text: string }> = {
  ok: { tone: 'ok', text: 'Data is current' },
  stale: { tone: 'warn', text: 'Data is a few days old' },
  old: { tone: 'warn', text: 'Data is old' },
  sample: { tone: 'warn', text: 'Sample data' },
}

/** Numbers computed from one asset's closes, all in one place so every panel agrees. */
function assetMetrics(d: DataSeries | undefined) {
  if (!d) return null
  const ppy = d.info.periods_per_year
  const c = d.close
  const roll = rollingVol(c, 21, ppy)
  return {
    last: c.length ? c[c.length - 1] : null,
    vol1y: realisedVol(c, ppy, ppy),
    dd: maxDrawdown(c.slice(-(ppy + 1))),
    ret1y: trailingReturn(c, ppy),
    roll,
    summary: summariseVol(roll, ppy),
  }
}

/** Latest run and model status. Inside the headline on desktop; its own panel lower down on phones so the chart comes first. */
function LabStatus({ inPanel = false }: { inPanel?: boolean }) {
  const health = useHealth()
  const runs = useRunList()
  const engines = useEngineCatalogue()
  const models = useModelCatalogue()
  const latest = runs.data?.[0]
  const apiOk = health.data?.status === 'ok'
  const modelCount = Array.isArray(models.data) ? models.data.filter((m) => m.available !== false).length : null
  return (
      <div className={`grid grid-cols-[minmax(0,1fr)] gap-3 ${inPanel ? '' : 'border-t border-line pt-3'}`} data-testid="dash-status">
        <div>
          <p className={EYEBROW}>Latest run</p>
          {runs.isPending ? (
            <PanelSkeleton lines={1} label="Loading latest run" />
          ) : runs.isError ? (
            <p className="m-0 mt-1 text-sm text-muted">Could not load runs.</p>
          ) : latest ? (
            <a
              href="#/history"
              data-testid="latest-run"
              className="mt-1 flex min-w-0 items-center gap-2 text-sm text-ink no-underline hover:text-accent"
            >
              <span className="num font-medium">{latest.symbol}</span>
              <span className="min-w-0 flex-1 truncate text-muted">{runKindName(latest.kind)} · {methodLabel(latest.kind, latest.method)}</span>
              <span className="shrink-0 text-xs text-muted">{ago(latest.created_at)}</span>
            </a>
          ) : (
            <p className="m-0 mt-1 text-sm text-muted">No runs yet.</p>
          )}
        </div>
        <div>
          <p className={EYEBROW}>Model status</p>
          <ul className="m-0 mt-1 grid grid-cols-[minmax(0,1fr)] list-none gap-1 p-0 text-sm">
            <li className="flex items-center justify-between gap-2"><span className="text-ink-2">Simulation engines</span><span className="num" data-testid="count-engines">{engines.data ? fmtInt(engines.data.length) : engines.isError ? 'n/a' : '...'}</span></li>
            <li className="flex items-center justify-between gap-2"><span className="text-ink-2">Forecast models</span><span className="num" data-testid="count-models">{modelCount != null ? fmtInt(modelCount) : models.isError ? 'n/a' : '...'}</span></li>
            <li className="flex items-center justify-between gap-2"><span className="text-ink-2">API</span><span className="inline-flex items-center gap-1.5">{health.isPending ? 'Checking' : apiOk ? 'Online' : 'Offline'}</span></li>
          </ul>
        </div>
      </div>
  )
}

function Headline({ symbol, horizon, stacked }: { symbol: string; horizon: number; stacked: boolean }) {
  const health = useHealth()
  const data = useAssetData(symbol)
  const apiOk = health.data?.status === 'ok'
  const info = data.data?.info
  return (
    <Panel label="Overview" testId="dash-headline" className="gap-4">
      <p className={`${EYEBROW} flex items-center gap-2`}>
        {health.isPending ? <Dot tone="idle" label="Checking API" /> : <Dot tone={apiOk ? 'ok' : 'bad'} label={apiOk ? 'API online' : 'API offline'} />}
        {health.isPending ? 'Checking' : apiOk ? 'Live data' : 'Offline'}
      </p>
      <h1 className="type-display m-0 text-ink">
        {symbol} Path <span className="dim">Fan</span>
      </h1>
      <div className="flex flex-wrap gap-2" data-testid="dash-chips">
        {info ? (
          <>
            <span className="chip-outline">Daily bars</span>
            <span className="chip-outline">Source {plainWords(info.source)}</span>
            {info.is_sample && <SampleBadge />}
          </>
        ) : null}
        <AdviceChip />
      </div>
      <p className="m-0 text-sm text-ink-2">Thousands of simulated price paths from the last ten years of data. A scenario, not a forecast.</p>
      <div className="flex flex-wrap items-center gap-3">
        <ButtonLink href={`#/simulate?s=${encodeURIComponent(symbol)}&h=${horizon}&run=1`} variant="primary" icon={Waypoints}>Run simulation</ButtonLink>
        <a href="#/intro" data-testid="tour-link" className="inline-flex min-h-8 items-center rounded-md px-2 text-sm text-ink-2 hover:text-accent">New here? Take the tour</a>
      </div>
      {!stacked && <LabStatus />}
    </Panel>
  )
}

function Metrics({ symbol }: { symbol: string }) {
  const q = useAssetData(symbol)
  const m = useMemo(() => assetMetrics(q.data), [q.data])
  return (
    <Panel title={`${symbol} at a glance`} testId="dash-metrics" label="Asset metrics" className="justify-between">
      {q.isPending ? <PanelSkeleton lines={2} label="Loading metrics" /> : q.isError || !m ? <PanelError title={`Could not load ${symbol}`} onRetry={() => void q.refetch()} /> : (
        <>
          <Triplet
            testId="dash-triplet"
            items={[
              { label: 'Last close', testId: 'm-last', value: m.last == null ? fmtPrice(null) : <CountUp value={m.last} format={(v) => fmtPrice(v)} /> },
              { label: '1y volatility', testId: 'm-vol', value: <CountUp value={m.vol1y} format={(v) => fmtPct(v, { dp: 1 })} /> },
              { label: 'Max drawdown', testId: 'm-dd', tone: signTone(m.dd), value: <CountUp value={m.dd} format={(v) => fmtPct(v, { dp: 1 })} /> },
            ]}
          />
          <p className="m-0 flex flex-wrap items-center gap-2 text-xs text-muted">
            <span>Data to {fmtDate(q.data!.info.last)}, from the last year of closes.</span>
            {q.data!.info.is_sample && <SampleBadge />}
          </p>
        </>
      )}
    </Panel>
  )
}

function Hero({ symbol, onSymbol, horizon, onHorizon }: { symbol: string; onSymbol: (s: string) => void; horizon: number; onHorizon: (h: number) => void }) {
  const sim = useHeroSim(symbol, horizon)
  const mobile = useIsMobile()
  const r = sim.data
  const fan = useMemo(
    () =>
      r
        ? {
            futureDates: r.future_dates,
            quantiles: r.quantiles,
            paths: r.display_paths,
            S0: r.S0,
            historyDates: r.history_dates ?? [],
            historyClose: r.history_close ?? [],
            target: null,
            stop: null,
          }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [r?.run_id],
  )
  const [fill, setFill] = useState(440)
  const slot = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = slot.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setFill(Math.round(el.clientHeight)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [mobile])
  // Desktop: the chart fills the panel height the grid row gives it (the slot has no content height of its own); mobile is fixed.
  const height = mobile ? 280 : Math.max(320, fill)
  return (
    <Panel
      title="Simulated paths"
      testId="dash-hero"
      action={
        <div role="group" aria-label="Asset" className="flex items-center gap-1">
          {WATCHLIST.map((s) => (
            <button
              key={s}
              type="button"
              aria-label={`Show ${s}`}
              aria-pressed={s === symbol}
              onClick={() => onSymbol(s)}
              className="grid min-h-8 min-w-8 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <span aria-hidden="true" className={`block rounded-full ${s === symbol ? 'size-2.5 bg-accent' : 'size-2 bg-line-strong'}`} />
            </button>
          ))}
        </div>
      }
    >
      <div className="flex flex-col gap-2" data-testid="hero-try">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted">Look ahead</span>
          <Segmented<HorizonValue>
            size="sm"
            label="Look ahead"
            options={[...HORIZONS]}
            value={String(horizon) as HorizonValue}
            onChange={(v) => onHorizon(Number(v))}
          />
        </div>
        <p className="m-0 min-h-12 max-w-[70ch] text-base text-ink" data-testid="hero-verdict" aria-live="polite">
          {r && !sim.isPending && !sim.isError ? verdictText(r) : sim.isError ? '' : `Simulating ${symbol}...`}
        </p>
      </div>
      <div ref={slot} className={`relative min-w-0 ${mobile ? '' : 'min-h-80 flex-1'}`}>
        <div className={mobile ? '' : 'absolute inset-0'}>
          {sim.isPending ? (
            <SkeletonFan height={height} label={`Simulating ${symbol}`} />
          ) : sim.isError || !r || !fan ? (
            <PanelError title={`Could not simulate ${symbol}`} onRetry={() => void sim.refetch()} />
          ) : (
            <SimChart {...fan} runId={r.run_id} mode="fan" height={height} compact={mobile} />
          )}
        </div>
      </div>
      {r && fan && !sim.isPending && !sim.isError && (
        <p className="m-0 flex flex-wrap items-center gap-2 text-xs text-muted" data-testid="hero-caption">
          <span>{r.data.symbol}, {engineName(r.engine)}, {fmtInt(r.n_paths)} paths, {fmtInt(r.horizon_days)} days, seed {r.seed}, data to {fmtDate(r.data.last)}</span>
          {r.data.is_sample && <SampleBadge />}
        </p>
      )}
    </Panel>
  )
}

function WatchRow({ symbol, active, onPick }: { symbol: string; active: boolean; onPick: (s: string) => void }) {
  const q = useAssetData(symbol)
  const m = useMemo(() => assetMetrics(q.data), [q.data])
  const [now] = useState(() => Date.now())
  const f = q.data ? freshness(q.data.info.last, now, q.data.info.is_sample) : null
  const dot = f ? FRESH[f] : null
  return (
    <li className="flex min-h-14 min-w-0 flex-1">
      <button
        type="button"
        data-testid="watch-row"
        aria-label={`Show ${symbol}`}
        aria-pressed={active}
        onClick={() => onPick(symbol)}
        className={`grid w-full min-w-0 grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 border-0 bg-transparent px-1 py-2 text-left text-ink ${active ? 'bg-surface-2' : 'hover:bg-surface-2'}`}
      >
        <span aria-hidden="true" className="grid size-8 place-items-center rounded-md bg-surface-2 text-xs font-semibold text-accent">{symbol.slice(0, 3)}</span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">{symbol}</span>
          <span className="block truncate text-xs text-muted">
            {q.isPending ? 'Loading' : q.isError ? 'No data' : m?.ret1y == null ? '1y return n/a' : (
              <>1y <span className={signTone(m.ret1y)}>{fmtPct(m.ret1y, { sign: 'always', dp: 1 })}</span></>
            )}
          </span>
        </span>
        <span className="flex items-center gap-2">
          <span className="num text-sm">{q.isPending ? '...' : m?.last == null ? fmtPrice(null) : fmtPrice(m.last)}</span>
          {dot ? <Dot tone={dot.tone} label={dot.text} /> : <Dot tone={q.isError ? 'bad' : 'idle'} label={q.isError ? 'No data' : 'Loading'} />}
        </span>
      </button>
    </li>
  )
}

function Watchlist({ symbol, onPick }: { symbol: string; onPick: (s: string) => void }) {
  return (
    <Panel
      title="Assets"
      testId="dash-watchlist"
      action={<a href="#/simulate" className="inline-flex min-h-8 items-center gap-1 text-xs font-medium">Open lab <Icon icon={ArrowRight} size={12} /></a>}
    >
      <ul className="m-0 flex min-h-0 flex-1 list-none flex-col gap-0 divide-y divide-line p-0">
        {WATCHLIST.map((s) => <WatchRow key={s} symbol={s} active={s === symbol} onPick={onPick} />)}
      </ul>
    </Panel>
  )
}

function Featured() {
  return (
    <Panel title="Featured study" testId="dash-featured">
      <h3 className="m-0 text-xl font-light tracking-tight">Does a model beat a <span className="dim-word">naive guess?</span></h3>
      <p className="m-0 text-sm text-ink-2">Forecast Lab scores each model against a naive baseline on data it has not seen. Run it on any asset to find out.</p>
      <div className="mt-auto flex flex-wrap gap-3 text-sm">
        <a href="#/forecast" className="inline-flex min-h-8 items-center gap-1 font-medium">Forecast Lab <Icon icon={ArrowRight} size={14} /></a>
        <a href="#/backtest" className="inline-flex min-h-8 items-center gap-1 font-medium">Backtest Studio <Icon icon={ArrowRight} size={14} /></a>
      </div>
    </Panel>
  )
}

function Distribution({ symbol, horizon }: { symbol: string; horizon: number }) {
  const sim = useHeroSim(symbol, horizon)
  const mobile = useIsMobile()
  const r: SimResult | undefined = sim.data
  const hist = r ? asHist(r.terminal_hist) : null
  return (
    <Panel title="Distribution of outcomes" testId="dash-distribution">
      {sim.isPending ? <PanelSkeleton lines={4} label="Loading distribution" /> : sim.isError || !r ? <PanelError title="No distribution yet" /> : (
        <>
          <OutcomeHistogram
            hist={hist}
            S0={Number.isFinite(r.S0) ? r.S0 : null}
            target={null}
            percentile={50}
            percentileValue={percentilePrice(r.quantiles, hist, 50)}
            height={mobile ? 200 : 220}
            variant="compact"
            testId="dash-histogram"
          />
          <p className="m-0 text-xs text-muted">Final prices of {fmtInt(r.n_paths)} {symbol} paths after {fmtInt(r.horizon_days)} days.</p>
        </>
      )}
    </Panel>
  )
}

function countLabel(n: number | null, failed: boolean, cap?: number): string {
  if (n == null) return failed ? 'n/a' : '...'
  return cap != null && n >= cap ? `${fmtInt(cap)}+` : fmtInt(n)
}

function Explore() {
  const engines = useEngineCatalogue()
  const models = useModelCatalogue()
  const strategies = useStrategies()
  const runs = useRunList()
  const items = [
    { href: '#/compare', icon: GitCompare, name: 'Engines', note: 'Compare models', n: countLabel(engines.data?.length ?? null, engines.isError) },
    { href: '#/forecast', icon: TrendingUp, name: 'Forecast models', note: 'Against a baseline', n: countLabel(Array.isArray(models.data) ? models.data.length : null, models.isError) },
    { href: '#/backtest', icon: FlaskConical, name: 'Strategies', note: 'Test a rule', n: countLabel(Array.isArray(strategies.data) ? strategies.data.length : null, strategies.isError) },
    { href: '#/history', icon: History, name: 'Saved runs', note: 'Reopen and compare', n: countLabel(runs.data?.length ?? null, runs.isError, 200) },
    { href: '#/convergence', icon: Layers, name: 'Convergence', note: 'Enough paths?', n: '' },
  ]
  return (
    <Panel title="Explore" testId="dash-explore">
      <ul className="m-0 grid list-none gap-0 divide-y divide-line p-0">
        {items.map((it) => (
          <li key={it.name} className="min-w-0">
            <a href={it.href} data-testid="explore-row" className="grid min-h-11 grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 px-1 py-2 text-ink no-underline hover:bg-surface-2">
              <span aria-hidden="true" className="grid size-8 place-items-center rounded-md bg-surface-2 text-accent"><Icon icon={it.icon} size={16} /></span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{it.name}</span>
                <span className="block truncate text-xs text-muted">{it.note}</span>
              </span>
              <span className="num text-sm text-ink-2" data-testid="explore-count">{it.n}</span>
            </a>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

function Spark({ roll, summary }: { roll: number[]; summary: VolSummary }) {
  const w = 480
  const h = 120
  const sp = sparkPaths(roll.slice(-252), w, h)
  if (!sp) return <p className="m-0 text-sm text-muted">Not enough history for a rolling line.</p>
  const peakInView = summary.peakIndex >= roll.length - 252
  return (
    <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Rolling 21 day volatility, last year" data-testid="vol-spark" className="h-28 w-full" preserveAspectRatio="none">
      <defs>
        <linearGradient id="vol-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--accent)" stopOpacity="0.35" />
          <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={sp.area} fill="url(#vol-fill)" />
      <path d={sp.line} fill="none" stroke="var(--accent)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      {peakInView && <circle cx={sp.peak.x} cy={sp.peak.y} r="3.5" fill="var(--bg)" stroke="var(--accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
    </svg>
  )
}

function Telemetry({ symbol }: { symbol: string }) {
  const q = useAssetData(symbol)
  const m = useMemo(() => assetMetrics(q.data), [q.data])
  return (
    <Panel title="Volatility telemetry" testId="dash-telemetry">
      {q.isPending ? <PanelSkeleton lines={3} label="Loading volatility" /> : q.isError || !m ? <PanelError title={`Could not load ${symbol}`} onRetry={() => void q.refetch()} /> : !m.summary ? (
        <p className="m-0 text-sm text-muted">Not enough history to measure 21 day volatility.</p>
      ) : (
        <>
          <Triplet
            items={[
              { label: 'Now', testId: 'v-now', value: <CountUp value={m.summary.current} format={(v) => fmtPct(v, { dp: 1 })} /> },
              { label: '1y average', testId: 'v-avg', value: <CountUp value={m.summary.average} format={(v) => fmtPct(v, { dp: 1 })} /> },
              { label: 'Peak', testId: 'v-peak', value: <CountUp value={m.summary.peak} format={(v) => fmtPct(v, { dp: 1 })} /> },
            ]}
          />
          <Spark roll={m.roll} summary={m.summary} />
          <p className="m-0 text-xs text-muted">{symbol} rolling 21 day volatility, annualised, from daily closes.{q.data!.info.is_sample ? ' ' : ''}{q.data!.info.is_sample && <SampleBadge />}</p>
        </>
      )}
    </Panel>
  )
}

/** Dashboard (#/home): the lab at a glance. Every number comes from an API response or a pure function over one (metrics.ts). */
export default function HomeView() {
  const [symbol, setSymbol] = useState<string>(WATCHLIST[0])
  const [horizon, setHorizon] = useState(252)
  const stacked = useIsMobile()
  // Mobile order is source order: headline, hero, metrics, watchlist, then the rest (lab status moves below the watchlist on phones). lg places panels on the 3 column grid.
  return (
    <Stagger testId="home-root" className="panel-grid min-w-0 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)_minmax(0,21rem)]">
      <StaggerItem className="lg:col-start-1 lg:row-start-1"><Headline symbol={symbol} horizon={horizon} stacked={stacked} /></StaggerItem>
      <StaggerItem className="lg:col-start-2 lg:row-span-2 lg:row-start-1"><Hero symbol={symbol} onSymbol={setSymbol} horizon={horizon} onHorizon={setHorizon} /></StaggerItem>
      <StaggerItem className="lg:col-start-1 lg:row-start-2"><Metrics symbol={symbol} /></StaggerItem>
      <StaggerItem className="lg:col-start-3 lg:row-start-1"><Watchlist symbol={symbol} onPick={setSymbol} /></StaggerItem>
      {stacked && <StaggerItem><Panel title="Lab status" testId="dash-lab-status"><LabStatus inPanel /></Panel></StaggerItem>}
      <StaggerItem className="lg:col-start-3 lg:row-start-2"><Featured /></StaggerItem>
      <StaggerItem className="lg:col-start-1 lg:row-start-3"><Explore /></StaggerItem>
      <StaggerItem className="lg:col-start-2 lg:row-start-3"><Distribution symbol={symbol} horizon={horizon} /></StaggerItem>
      <StaggerItem className="lg:col-start-3 lg:row-start-3"><Telemetry symbol={symbol} /></StaggerItem>
    </Stagger>
  )
}
