import { useQuery } from '@tanstack/react-query'
import { ArrowRight, ArrowUpRight, ChartColumn, Clock, Dices, Gauge, Mountain, Pause, Play, ShieldCheck, Sparkles, TrendingDown, TrendingUp, Waypoints } from 'lucide-react'
import { useRef } from 'react'
import { api, type RunSummary } from '../../api/client'
import { terrainSummary } from '../../charts/terrain/terrain'
import { TerrainChart } from '../../charts/terrain/TerrainChart'
import { useAutoOrbit } from '../../charts/terrain/useOrbit'
import {
  AdviceChip, Badge, ButtonLink, ChartCard, ErrorState, Icon, IconButton, InfoTip, KIND_ICON, RevealGroup, Section, Skeleton, StatGrid, StatTile, STATUS_ICON,
  Tilt, type Tone,
} from '../../components'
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
  if (!r) {
    // Show the three tiles at once (revealed with the page, value = a skeleton) so nothing waits on the simulation;
    // the real tiles take their place when the data arrives and the numbers count up.
    if (hero.status === 'error') return null
    const sk = <Skeleton lines={1} height={26} label="Loading value" />
    return (
      <StatGrid min={200}>
        <StatTile testId="home-stat-pending" icon={Gauge} label={`Median after ${HERO_REQUEST.horizon_days} days`} value={sk} tone="accent" />
        <StatTile testId="home-stat-pending" icon={ChartColumn} label="90% of paths end between" value={sk} tone="info" />
        <StatTile testId="home-stat-pending" icon={TrendingUp} label="Paths ending above today" value={sk} tone="neutral" />
      </StatGrid>
    )
  }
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
  // Slow auto-orbit of the terrain camera (<= 10 fps, through the guarded setSceneCamera path; no extra WebGL context).
  const orbit = useAutoOrbit(cameraRef, !!hero.terrain)
  const orbitOn = orbit.playing && !orbit.reduced
  return (
    <section aria-label="Live probability terrain" className="relative grid min-w-0 gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center">
      {/* decorative glow, not data */}
      <div aria-hidden="true" className="pointer-events-none absolute -left-24 -top-24 -z-10 size-96 rounded-full opacity-60 blur-3xl" style={{ background: 'radial-gradient(closest-side, var(--mesh-b), transparent)' }} />
      {/* Glass plate: the headline block sits on the brightest part of the aurora, so it gets its own AA-tested surface. */}
      <div className="glass min-w-0 p-5 sm:p-7" data-testid="hero-plate">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Badge tone="accent" icon={Sparkles}>Live example</Badge>
          <AdviceChip />
        </div>
        <h1 className="font-display text-4xl font-bold leading-[1.05] tracking-tight sm:text-5xl">
          See the <span className="grad-text">range of futures</span> a price could take.
        </h1>
        <p className="mt-4 max-w-xl text-base font-medium text-ink/90 sm:text-lg">Thousands of simulated paths, honest statistics. The surface is a real SPY simulation.</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <ButtonLink href="#/simulate" variant="primary" icon={Waypoints}>
            Open Path Fan
            <Icon icon={ArrowRight} size={16} />
          </ButtonLink>
          <ButtonLink href="#/forecast" icon={TrendingUp}>
            Explore Forecast Lab
          </ButtonLink>
        </div>
      </div>

      <ChartCard
        testId="home-terrain"
        title={`${HERO_REQUEST.data.symbol} probability terrain`}
        icon={Mountain}
        subtitle={sourceLine(r) ?? 'Running a quick GBM simulation of SPY through the API...'}
        info="Height is the probability density of the price on each day: tall ridges are where paths are most likely to be. The bright line is the median path; the dotted floor lines are the 5th and 95th percentiles; the floor contours are the same density seen from above. It turns slowly on its own: hover or drag to take over, scroll to zoom."
        isSample={sample}
        cameraRef={cameraRef}
        cameraPresets
        height={400}
        summary={hero.terrain ? terrainSummary(hero.terrain, `${HERO_REQUEST.data.symbol} probability terrain`) : undefined}
        toolbar={
          hero.terrain ? (
            <IconButton
              icon={orbitOn ? Pause : Play}
              size="sm"
              label={orbitOn ? 'Pause auto-rotate' : 'Play auto-rotate'}
              aria-pressed={!orbitOn}
              disabled={orbit.reduced}
              tip={orbit.reduced ? 'Auto-rotate is off (reduced motion)' : undefined}
              onClick={orbit.toggle}
            />
          ) : undefined
        }
        footer={
          r ? (
            <>
              Days 1 to {HERO_START_STEP - 1} are left out (every path still starts near the start price). Density is computed in your browser.
              {sample && ' Synthetic SAMPLE data, not market prices.'}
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
            <div {...orbit.handlers}>
              <TerrainChart terrain={hero.terrain} height={height} showScale={false} cameraRef={cameraRef} testId="terrain-chart" />
            </div>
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
  { icon: Dices, title: 'Pick a ticker and a question', body: 'Choose a symbol in the top bar, then open a view. Each page opens with the question it answers.' },
  { icon: Gauge, title: 'Simulate or model it', body: 'Monte Carlo engines draw thousands of price paths. Forecast models are scored on data they never saw, against a naive baseline.' },
  { icon: ShieldCheck, title: 'Test it honestly', body: 'Backtests report how much of a result could be luck: deflated Sharpe, probability of overfitting and trial counts are shown, not hidden.' },
] as const

/** The three-step explainer, kept as a tooltip next to "Where to start" so Home stays short. */
function HowItWorks() {
  return (
    <InfoTip
      label="How it works"
      text={
        <ol className="m-0 grid list-none gap-1.5 p-0">
          {STEPS.map((s, i) => (
            <li key={s.title}>
              <strong>
                {i + 1}. {s.title}.
              </strong>{' '}
              {s.body}
            </li>
          ))}
        </ol>
      }
    />
  )
}

function QuickStart() {
  const views = VIEWS.filter((v) => v.id !== 'home')
  return (
    <section aria-label="Quick start" className="grid min-w-0 gap-4">
      <h2 className="flex items-center gap-2 text-xl font-semibold">
        Where to start
        <HowItWorks />
      </h2>
      <RevealGroup role="list" itemRole="listitem" stagger={0.05} className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 200px), 1fr))' }}>
        {views.map((v) => (
          <Tilt key={v.id} className="glass lift group min-w-0">
            <a href={`#/${v.id}`} data-testid="quick-card" className="flex h-full min-w-0 flex-col gap-3 rounded-[inherit] p-4 text-ink no-underline">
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
          </Tilt>
        ))}
      </RevealGroup>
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
        {q.data && q.data.length === 0 && <p className="p-4 text-sm text-muted">No runs yet. Every run you make is saved here.</p>}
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

/** Home (#/home): a live 3D probability terrain from a real SPY simulation, 3 key numbers, quick-start cards, recent runs. */
export default function HomeView() {
  const hero = useTerrain()
  return (
    <div className="grid min-w-0 gap-10" data-testid="home-root" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <Section id="terrain" title="Terrain" reveal={false}>
        <Hero hero={hero} />
      </Section>
      <Section id="numbers" title="Key numbers" reveal={false}>
        <HeroFacts hero={hero} />
      </Section>
      <Section id="start" title="Where to start" reveal={false}>
        <QuickStart />
      </Section>
      <Section id="recent" title="Recent runs">
        <RecentRuns />
      </Section>
    </div>
  )
}
