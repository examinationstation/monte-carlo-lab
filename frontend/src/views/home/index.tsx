import { useQuery } from '@tanstack/react-query'
import { ArrowRight, ArrowUpRight, ChartColumn, Clock, Dices, Gauge, Mountain, ShieldCheck, Sparkles, TrendingDown, TrendingUp, Waypoints } from 'lucide-react'
import { useRef } from 'react'
import { api, type RunSummary } from '../../api/client'
import { terrainSummary } from '../../charts/terrain/terrain'
import { TerrainChart } from '../../charts/terrain/TerrainChart'
import { AdviceChip, Badge, ChartCard, ErrorState, Icon, KIND_ICON, Skeleton, StatGrid, StatTile, STATUS_ICON, type Tone } from '../../components'
import { VIEWS } from '../meta'
import { HERO_REQUEST, HERO_START_STEP, useTerrain, type HeroState } from './useTerrain'

const money = (v: number) => `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const pctText = (v: number) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`

/** Source line under the hero chart: every fact comes from the API response. */
export function sourceLine(r: HeroState['result']): string | null {
  if (!r) return null
  return `Source: ${r.data.source} · ${r.data.symbol} · data through ${r.data.last} · GBM · density of ${r.display_paths.length.toLocaleString('en-US')} display paths from ${r.n_paths.toLocaleString('en-US')} simulated · ${r.horizon_days} trading days · seed ${r.request.seed ?? HERO_REQUEST.seed}`
}

function HeroFacts({ hero }: { hero: HeroState }) {
  const r = hero.result
  if (!r) return null
  const last = r.quantiles.p50.length - 1
  const med = r.quantiles.p50[last]
  const lo = r.quantiles.p05?.[last]
  const hi = r.quantiles.p95?.[last]
  return (
    <StatGrid min={200}>
      <StatTile
        testId="home-stat"
        icon={Gauge}
        label={`Median after ${r.horizon_days} days`}
        value={med}
        format={money}
        countUp
        tone="accent"
        hint={`Start: ${money(r.S0)} (${pctText(med / r.S0 - 1)})`}
        help="Half of the simulated paths end above this price and half below. It is the middle of the range, not a prediction."
      />
      <StatTile
        testId="home-stat"
        icon={ChartColumn}
        label="90% of paths end between"
        value={lo != null && hi != null ? `${money(lo)} – ${money(hi)}` : null}
        tone="info"
        help="The 5th and 95th percentile of the simulated end prices. Nine paths in ten finish inside this range; one in ten falls outside it."
      />
      <StatTile
        testId="home-stat"
        icon={r.stats.p_up >= 0.5 ? TrendingUp : TrendingDown}
        label="Paths ending above today"
        value={r.stats.p_up}
        format={(v) => `${(v * 100).toFixed(1)}%`}
        countUp
        tone={r.stats.p_up >= 0.5 ? 'up' : 'down'}
        hint="Share of simulated paths, not a forecast"
        help="The fraction of the simulated paths that finish above the starting price. It reflects the model's assumptions (GBM fitted to history), so treat it as a scenario, not a promise."
      />
    </StatGrid>
  )
}

function Hero({ hero }: { hero: HeroState }) {
  const cameraRef = useRef<HTMLDivElement | null>(null)
  const r = hero.result
  const sample = !!r?.data.is_sample
  return (
    <section aria-label="Live probability terrain" className="relative grid min-w-0 gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center">
      {/* decorative glow, not data */}
      <div aria-hidden="true" className="pointer-events-none absolute -left-24 -top-24 -z-10 size-96 rounded-full opacity-60 blur-3xl" style={{ background: 'radial-gradient(closest-side, var(--mesh-b), transparent)' }} />
      <div className="min-w-0">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Badge tone="accent" icon={Sparkles}>Live example</Badge>
          <AdviceChip />
        </div>
        <h1 className="font-display text-4xl font-bold leading-[1.05] tracking-tight sm:text-5xl">
          See the <span className="grad-text">range of futures</span> a price could take.
        </h1>
        <p className="mt-4 max-w-xl text-base text-muted sm:text-lg">
          Omega runs thousands of Monte Carlo simulations, compares forecasting models and tests strategies with overfitting-aware statistics. The 3D surface is a real simulation of SPY, drawn as a probability terrain.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <a href="#/simulate" className="btn btn-primary no-underline">
            <Icon icon={Waypoints} size={16} />
            Open Path Fan
            <Icon icon={ArrowRight} size={16} />
          </a>
          <a href="#/forecast" className="btn no-underline">
            <Icon icon={TrendingUp} size={16} />
            Explore Forecast Lab
          </a>
        </div>
      </div>

      <ChartCard
        testId="home-terrain"
        title={`${HERO_REQUEST.data.symbol} probability terrain`}
        icon={Mountain}
        subtitle={sourceLine(r) ?? 'Running a quick GBM simulation of SPY through the API...'}
        info="Height is the probability density of the price on each day: tall ridges are where paths are most likely to be. The bright line is the median path; the dotted floor lines are the 5th and 95th percentiles. Drag to rotate, scroll to zoom."
        isSample={sample}
        cameraRef={cameraRef}
        cameraPresets
        height={400}
        summary={hero.terrain ? terrainSummary(hero.terrain, `${HERO_REQUEST.data.symbol} probability terrain`) : undefined}
        footer={
          r ? (
            <>
              Days 1 to {HERO_START_STEP - 1} are left out: every path still sits near the start price, which would make a needle. Density is computed from the returned paths in your browser.
              {sample && ' This is synthetic SAMPLE data, not market prices.'}
            </>
          ) : undefined
        }
      >
        {({ height }) =>
          hero.status === 'error' ? (
            <div style={{ minHeight: height }} className="grid place-items-center">
              <ErrorState title="Could not load the live terrain" detail={hero.error ?? 'Unknown error'} onRetry={hero.retry} />
            </div>
          ) : hero.terrain ? (
            <TerrainChart terrain={hero.terrain} height={height} showScale={false} cameraRef={cameraRef} testId="terrain-chart" />
          ) : hero.status === 'ready' ? (
            <div style={{ minHeight: height }} className="grid place-items-center text-sm text-muted">
              The simulation returned too few paths to draw a terrain.
            </div>
          ) : (
            <div style={{ minHeight: height }} className="grid content-center gap-3">
              <Skeleton lines={1} height={height - 60} label="Running a quick simulation of SPY" />
              <p className="text-center text-xs text-muted">Running a quick GBM simulation of SPY...</p>
            </div>
          )
        }
      </ChartCard>
    </section>
  )
}

const STEPS = [
  { icon: Dices, title: 'Pick a ticker and a question', body: 'Choose a symbol in the top bar, then open a view. Each page opens with the plain-English question it answers.' },
  { icon: Gauge, title: 'Simulate or model it', body: 'Monte Carlo engines draw thousands of price paths. Forecast models are scored on data they never saw, against a naive baseline.' },
  { icon: ShieldCheck, title: 'Test it honestly', body: 'Backtests report how much of a result could be luck: deflated Sharpe, probability of overfitting and trial counts are shown, not hidden.' },
] as const

function HowItWorks() {
  return (
    <section aria-label="How it works" className="grid min-w-0 gap-4">
      <h2 className="text-xl font-semibold">How it works</h2>
      <ol className="m-0 grid list-none gap-3 p-0 md:grid-cols-3">
        {STEPS.map((s, i) => (
          <li key={s.title} className="glass relative flex min-w-0 gap-4 p-5">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl text-white" style={{ background: 'var(--btn-grad)' }} aria-hidden="true">
              <Icon icon={s.icon} size={20} />
            </span>
            <div className="min-w-0">
              <p className="num text-xs font-semibold text-muted">STEP {i + 1}</p>
              <h3 className="mt-0.5 text-base font-semibold">{s.title}</h3>
              <p className="mt-1 text-sm text-muted">{s.body}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

function QuickStart() {
  const views = VIEWS.filter((v) => v.id !== 'home')
  return (
    <section aria-label="Quick start" className="grid min-w-0 gap-4">
      <h2 className="text-xl font-semibold">Where to start</h2>
      <ul className="m-0 grid list-none gap-3 p-0" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 200px), 1fr))' }}>
        {views.map((v) => (
          <li key={v.id} className="min-w-0">
            <a href={`#/${v.id}`} data-testid="quick-card" className="glass lift group flex h-full min-w-0 flex-col gap-3 p-4 text-ink no-underline">
              <span className="flex items-center justify-between">
                <span className="grid size-10 place-items-center rounded-xl bg-hover text-accent transition-colors group-hover:bg-cyan/15" aria-hidden="true">
                  <Icon icon={v.icon} size={20} />
                </span>
                <Icon icon={ArrowUpRight} size={16} className="text-muted transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
              </span>
              <span>
                <span className="block text-base font-semibold">{v.label}</span>
                <span className="mt-1 block text-sm text-muted">{v.blurb}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}

const STATUS_TONE: Record<RunSummary['status'], Tone> = { queued: 'neutral', running: 'info', done: 'up', error: 'down', cancelled: 'warn' }

function ago(iso: string): string {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return iso
  const s = Math.max(0, (Date.now() - t) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return `${Math.floor(s / 86400)} d ago`
}

function RecentRuns() {
  const q = useQuery({ queryKey: ['runs', 'recent'], queryFn: ({ signal }) => api.runs({ limit: 5 }, signal), staleTime: 15_000 })
  return (
    <section aria-label="Recent runs" className="grid min-w-0 gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Recent runs</h2>
        <a href="#/history" className="inline-flex items-center gap-1 text-sm font-medium text-accent no-underline hover:underline">
          Run History <Icon icon={ArrowRight} size={14} />
        </a>
      </div>
      <div className="glass min-w-0 p-2">
        {q.isPending && (
          <div className="p-3">
            <Skeleton lines={3} height={36} label="Loading recent runs" />
          </div>
        )}
        {q.isError && <p className="p-4 text-sm text-muted">Could not load recent runs. The backend may be offline.</p>}
        {q.data && q.data.length === 0 && (
          <p className="p-4 text-sm text-muted">No runs yet. Every simulation, forecast, backtest and optimisation you run is saved here.</p>
        )}
        {q.data && q.data.length > 0 && (
          <ul className="m-0 grid list-none gap-0.5 p-0" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
            {q.data.map((r) => (
              <li key={r.run_id} className="min-w-0">
                <a href="#/history" title={`${r.symbol} · ${r.kind} · ${r.method}`} data-testid="recent-run" className="flex min-w-0 items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-ink no-underline hover:bg-hover">
                  <Icon icon={KIND_ICON[r.kind]} size={18} className="shrink-0 text-accent" />
                  <span className="num w-20 shrink-0 truncate font-semibold">{r.symbol}</span>
                  <span className="min-w-0 flex-1 truncate text-muted">
                    {r.kind} · {r.method}
                  </span>
                  <span className="hidden shrink-0 items-center gap-1 text-xs text-muted sm:inline-flex">
                    <Icon icon={Clock} size={12} />
                    {ago(r.created_at)}
                  </span>
                  <Badge tone={STATUS_TONE[r.status]} icon={STATUS_ICON[r.status]}>
                    {r.status}
                  </Badge>
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

/** Home (#/home): a live 3D probability terrain from a real SPY simulation, quick-start cards, how it works, recent runs. */
export default function HomeView() {
  const hero = useTerrain()
  return (
    <div className="grid min-w-0 gap-10" data-testid="home-root" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <Hero hero={hero} />
      <HeroFacts hero={hero} />
      <QuickStart />
      <HowItWorks />
      <RecentRuns />
    </div>
  )
}
