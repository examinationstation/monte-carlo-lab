import { useQuery } from '@tanstack/react-query'
import { ArrowRight, ChartColumn, Clock, FlaskConical, Gauge, GitCompare, Images, Mountain, Pause, Play, Sparkles, Table2, TrendingDown, TrendingUp, Waypoints } from 'lucide-react'
import { useRef } from 'react'
import { api, type RunSummary } from '../../api/client'
import { terrainSummary } from '../../charts/terrain/terrain'
import { TerrainChart } from '../../charts/terrain/TerrainChart'
import { useAutoOrbit } from '../../charts/terrain/useOrbit'
import {
  AdviceChip, Badge, ButtonLink, ChartCard, ErrorState, GroupArt, Icon, IconButton, KIND_ICON, Plate, RevealGroup, Section, Skeleton, StatGrid, StatTile, STATUS_ICON,
  Tilt, type Tone,
} from '../../components'
import { useGalleryItems, type GalleryItem } from '../../gallery/store'
import { engineName, fmtDate, methodName, minus, modeName, modelName, plainWords, runKindName, runStatusName, sourceName } from '../../lib/words'
import { VIEW_BY_ID, type ViewGroup, type ViewId } from '../meta'
import { HeroShot } from './HeroShot'
import { HERO_REQUEST, HERO_START_STEP, useTerrain, type HeroState } from './useTerrain'

const money = (v: number) => minus(`$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
const pctText = (v: number) => minus(`${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`)

/** "Good morning", "Good afternoon" or "Good evening" for an hour 0 to 23. No name, ever. */
export function greetingFor(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Good morning'
  if (hour >= 12 && hour < 18) return 'Good afternoon'
  return 'Good evening'
}

/** Source line under the hero chart: every fact comes from the API response. */
export function sourceLine(r: HeroState['result']): string | null {
  if (!r) return null
  return `Source: ${sourceName(r.data.source)}. ${r.data.symbol}. Data through ${fmtDate(r.data.last)}. Geometric Brownian Motion. Density of ${r.display_paths.length.toLocaleString('en-US')} display paths from ${r.n_paths.toLocaleString('en-US')} simulated. ${r.horizon_days} trading days. Seed ${r.request.seed ?? HERO_REQUEST.seed}.`
}

function HeroFacts({ hero }: { hero: HeroState }) {
  const r = hero.result
  if (!r) {
    // Show the three tiles at once (revealed with the page, value = a skeleton) so nothing waits on the simulation;
    // the real tiles take their place when the data arrives and the numbers count up.
    if (hero.status === 'error') return null
    const sk = <Skeleton lines={1} height={26} label="Loading value" />
    return (
      <StatGrid min={230}>
        <StatTile testId="home-stat-pending" icon={Gauge} label={`Middle price after ${HERO_REQUEST.horizon_days} trading days`} value={sk} tone="accent" />
        <StatTile testId="home-stat-pending" icon={ChartColumn} label="Nine in ten paths end between" value={sk} tone="info" />
        <StatTile testId="home-stat-pending" icon={TrendingUp} label="Chance of a gain" value={sk} tone="neutral" />
      </StatGrid>
    )
  }
  const last = r.quantiles.p50.length - 1
  const med = r.quantiles.p50[last]
  const lo = r.quantiles.p05?.[last]
  const hi = r.quantiles.p95?.[last]
  return (
    <StatGrid min={230}>
      <StatTile
        testId="home-stat"
        icon={Gauge}
        label={`Middle price after ${r.horizon_days} trading days`}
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
        label="Nine in ten paths end between"
        value={lo != null && hi != null ? `${money(lo)} to ${money(hi)}` : null}
        tone="info"
        help="The 5th and 95th percentile of the simulated end prices. Nine paths in ten finish inside this range; one in ten falls outside it."
      />
      <StatTile
        testId="home-stat"
        icon={r.stats.p_up >= 0.5 ? TrendingUp : TrendingDown}
        label="Chance of a gain"
        value={r.stats.p_up}
        format={(v) => `${(v * 100).toFixed(1)}%`}
        countUp
        tone={r.stats.p_up >= 0.5 ? 'up' : 'down'}
        hint="Share of simulated paths that end above today, not a forecast"
        help="The fraction of the simulated paths that finish above the starting price. It reflects the model's assumptions (Geometric Brownian Motion fitted to history), so treat it as a scenario, not a promise."
      />
    </StatGrid>
  )
}

/** Honest hero copy: the surface is a real SPY simulation, and the date of the data it used is shown when it is known. */
export function heroNote(r: HeroState['result']): string {
  const lead = 'Thousands of simulated paths, honest statistics, and no promises.'
  if (!r) return `${lead} The surface beside this is a real SPY simulation, being prepared now.`
  return `${lead} The surface beside this is a real SPY simulation. It may come from a recent saved run or from earlier in this visit, and the card beside it shows the date of the data it used, ${fmtDate(r.data.last)}.`
}

/** The welcome plate: a time of day greeting, what the lab does, two buttons and the product shot. */
function Welcome({ hero }: { hero: HeroState }) {
  const hello = greetingFor(new Date().getHours())
  return (
    <Plate as="div" testId="hero-plate" tone="accent" bodyClassName="!gap-0 !p-5 sm:!p-7" className="min-w-0" reveal={false}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge tone="accent" icon={Sparkles}>Live example</Badge>
        <AdviceChip />
      </div>
      <p data-testid="greeting" className="m-0 text-sm font-bold uppercase tracking-[0.18em] text-accent">{hello}</p>
      <h1 className="mt-1 font-display text-4xl font-bold leading-[1.05] tracking-tight sm:text-5xl">
        See the <span className="grad-text">range of futures</span> a price could take.
      </h1>
      <p className="mt-4 max-w-xl text-base font-medium text-ink/90 sm:text-lg">
        {heroNote(hero.result)}
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <ButtonLink href="#/simulate" variant="primary" icon={Waypoints}>
          Open Path Fan
          <Icon icon={ArrowRight} size={16} />
        </ButtonLink>
        <ButtonLink href="#/forecast" icon={TrendingUp}>
          Explore Forecast Lab
        </ButtonLink>
      </div>
      <div className="relative mt-6 h-52 w-full overflow-hidden sm:h-60" data-testid="hero-art" style={{ maskImage: 'radial-gradient(ellipse 75% 85% at 50% 55%, #000 62%, transparent 100%)', WebkitMaskImage: 'radial-gradient(ellipse 75% 85% at 50% 55%, #000 62%, transparent 100%)' }}>
        <HeroShot />
      </div>
    </Plate>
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
    <section aria-label="Live probability terrain" className="relative grid min-w-0 gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-stretch">
      {/* decorative glow, not data */}
      <div aria-hidden="true" className="pointer-events-none absolute -left-24 -top-24 -z-10 size-96 rounded-full opacity-60 blur-3xl" style={{ background: 'radial-gradient(closest-side, var(--mesh-b), transparent)', animation: 'omega-caustic 12s ease-in-out infinite' }} />
      <Welcome hero={hero} />
      <ChartCard
        testId="home-terrain"
        title={`${HERO_REQUEST.data.symbol} probability terrain`}
        icon={Mountain}
        subtitle={sourceLine(r) ?? 'Running a quick Geometric Brownian Motion simulation of SPY through the API...'}
        info="Height is the probability density of the price on each day: tall ridges are where paths are most likely to be. The bright line is the median path; the dotted floor lines are the 5th and 95th percentiles; the floor contours are the same density seen from above. It turns slowly on its own: hover or drag to take over, scroll to zoom."
        isSample={sample}
        cameraRef={cameraRef}
        cameraPresets
        collect={false}
        height={400}
        summary={hero.terrain ? terrainSummary(hero.terrain, `${HERO_REQUEST.data.symbol} probability terrain`) : undefined}
        toolbar={
          hero.terrain ? (
            <IconButton
              icon={orbitOn ? Pause : Play}
              size="sm"
              label={orbitOn ? 'Pause automatic rotation' : 'Play automatic rotation'}
              aria-pressed={!orbitOn}
              disabled={orbit.reduced}
              tip={orbit.reduced ? 'Automatic rotation is off for reduced motion' : undefined}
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
            <div style={{ minHeight: height }} className="grid content-center gap-3 p-4">
              <Skeleton lines={1} height={height - 60} label="Running a quick simulation of SPY" />
              <p className="text-center text-xs text-muted">Running a quick Geometric Brownian Motion simulation of SPY...</p>
            </div>
          )
        }
      </ChartCard>
    </section>
  )
}

const JOURNEYS: { id: ViewId; group: ViewGroup; icon: typeof TrendingUp; title: string; body: string; cta: string }[] = [
  {
    id: 'forecast', group: 'Predict', icon: TrendingUp, title: 'Explore a forecast',
    body: 'Race forecasting models against a plain random walk, scored only on prices they never saw.', cta: 'Open Forecast Lab',
  },
  {
    id: 'backtest', group: 'Strategy', icon: FlaskConical, title: 'Test a strategy',
    body: 'Try a trading rule, then measure how much of the result could be luck or overfitting.', cta: 'Open Backtest Studio',
  },
  {
    id: 'compare', group: 'Simulate', icon: GitCompare, title: 'Compare models',
    body: 'Run several simulation engines side by side and see where their view of the risk differs.', cta: 'Open Engine Compare',
  },
]

/** Three tall illustrated "Start here" cards. */
function Journeys() {
  return (
    <RevealGroup role="list" itemRole="listitem" stagger={0.08} className="grid gap-5 md:grid-cols-3">
      {JOURNEYS.map((j) => (
        <Tilt key={j.id} className="min-w-0">
          <a
            href={`#/${j.id}`}
            data-testid="journey-card"
            className="glass lift group relative flex min-h-[22rem] min-w-0 flex-col overflow-hidden text-ink no-underline"
            style={{ borderRadius: '30px 10px 30px 10px' }}
          >
            <div className="relative h-44 shrink-0 overflow-hidden" aria-hidden="true">
              <GroupArt group={j.group} seed={j.id} className="absolute inset-0 size-full" />
              <div className="absolute inset-x-0 bottom-0 h-16" style={{ background: 'linear-gradient(180deg, transparent, var(--glass))' }} />
              <span className="coin absolute left-5 top-5 !size-12">
                <Icon icon={j.icon} size={22} />
              </span>
            </div>
            <div className="flex flex-1 flex-col gap-2 p-5 pt-3">
              <p className="m-0 text-xs font-bold uppercase tracking-[0.16em] text-accent">{VIEW_BY_ID[j.id].group}</p>
              <h3 className="m-0 text-xl font-bold">{j.title}</h3>
              <p className="m-0 text-sm leading-relaxed text-muted">{j.body}</p>
              <span className="mt-auto inline-flex items-center gap-1.5 pt-3 text-sm font-semibold text-accent">
                {j.cta}
                <Icon icon={ArrowRight} size={15} className="transition-transform group-hover:translate-x-1" />
              </span>
            </div>
          </a>
        </Tilt>
      ))}
    </RevealGroup>
  )
}

function GalleryTile({ item }: { item: GalleryItem }) {
  const thumb = item.kind === 'chart' ? item.thumbnail : undefined
  return (
    <a
      href="#/gallery"
      data-testid="gallery-strip-item"
      className="glass lift group flex min-w-0 flex-col overflow-hidden text-ink no-underline"
      style={{ borderRadius: '22px 7px 22px 7px' }}
    >
      <div className="relative grid h-28 place-items-center overflow-hidden bg-hover" aria-hidden="true">
        {thumb ? (
          <img src={thumb} alt="" className="size-full object-cover" />
        ) : (
          <GroupArt group={item.kind === 'table' ? 'Strategy' : 'Simulate'} seed={item.id} className="absolute inset-0 size-full opacity-80" />
        )}
        <span className="coin absolute bottom-2 right-2 !size-8">
          <Icon icon={item.kind === 'table' ? Table2 : ChartColumn} size={15} />
        </span>
      </div>
      <div className="grid gap-0.5 p-3">
        <span className="truncate text-sm font-semibold">{plainWords(item.title)}</span>
        <span className="truncate text-xs text-muted">
          {VIEW_BY_ID[item.origin.view]?.label ?? plainWords(item.origin.view)}, {fmtDate(item.createdAt, 'short')}
        </span>
      </div>
    </a>
  )
}

/** "Your gallery": the six latest charts and tables, or a friendly invitation. */
function GalleryStrip() {
  const { items } = useGalleryItems()
  const latest = items.slice(0, 6)
  return (
    <div className="grid min-w-0 gap-4" data-testid="gallery-strip">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 max-w-xl text-sm text-muted">Every chart and prediction table you make is kept here, in this browser only.</p>
        <a href="#/gallery" className="inline-flex items-center gap-1 text-sm font-semibold text-accent no-underline hover:underline">
          Open the gallery <Icon icon={ArrowRight} size={14} />
        </a>
      </div>
      {latest.length === 0 ? (
        <div className="glass flex flex-wrap items-center gap-4 p-5" style={{ borderRadius: '24px 8px 24px 8px' }}>
          <span className="coin !size-12" aria-hidden="true">
            <Icon icon={Images} size={22} />
          </span>
          <p className="m-0 min-w-0 flex-1 text-sm">Nothing here yet. Run a simulation and your charts and tables will appear on their own. Try Apple over one year.</p>
          <ButtonLink href="#/simulate" variant="primary" size="sm" icon={Waypoints}>
            Make the first one
          </ButtonLink>
        </div>
      ) : (
        <RevealGroup className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 190px), 1fr))' }}>
          {latest.map((it) => (
            <GalleryTile key={it.id} item={it} />
          ))}
        </RevealGroup>
      )}
    </div>
  )
}

/** The saved run's method in full words: an engine, a list of models, a backtest mode or a search method. */
export function methodLabel(kind: RunSummary['kind'], method: string): string {
  if (kind === 'simulate') return engineName(method)
  if (kind === 'forecast') return method.split(',').map((m) => modelName(m.trim())).join(', ')
  if (kind === 'backtest') return modeName(method)
  return methodName(method)
}

const STATUS_TONE: Record<RunSummary['status'], Tone> = { queued: 'neutral', running: 'info', done: 'up', error: 'down', cancelled: 'warn' }

function ago(iso: string): string {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return plainWords(iso)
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
        <p className="m-0 text-sm text-muted">Every run you make is saved, so you can reopen it later.</p>
        <a href="#/history" className="inline-flex items-center gap-1 text-sm font-semibold text-accent no-underline hover:underline">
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
                <a
                  href="#/history"
                  title={`${r.symbol}, ${runKindName(r.kind)}, ${methodLabel(r.kind, r.method)}`}
                  data-testid="recent-run"
                  className="flex min-w-0 items-center gap-3 rounded-[14px_5px_14px_5px] px-3 py-2.5 text-sm text-ink no-underline hover:bg-hover"
                >
                  <Icon icon={KIND_ICON[r.kind]} size={18} className="shrink-0 text-accent" />
                  <span className="num w-20 shrink-0 truncate font-semibold">{r.symbol}</span>
                  <span className="min-w-0 flex-1 truncate text-muted">
                    {runKindName(r.kind)} · {methodLabel(r.kind, r.method)}
                  </span>
                  <span className="hidden shrink-0 items-center gap-1 text-xs text-muted sm:inline-flex">
                    <Icon icon={Clock} size={12} />
                    {ago(r.created_at)}
                  </span>
                  <Badge tone={STATUS_TONE[r.status]} icon={STATUS_ICON[r.status]}>
                    {runStatusName(r.status)}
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

/**
 * Home (#/home): a time of day greeting, the product shot, a live 3D probability terrain from a real SPY simulation,
 * three live numbers, three "Start here" journeys, the latest gallery items and recent runs.
 */
export default function HomeView() {
  const hero = useTerrain()
  return (
    <div className="grid min-w-0 gap-10" data-testid="home-root" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <Section id="welcome" title="Welcome" reveal={false} tab={false}>
        <Hero hero={hero} />
      </Section>
      <Section id="numbers" title="Live numbers" icon={Gauge}>
        <HeroFacts hero={hero} />
      </Section>
      <Section id="start" title="Start here" icon={Sparkles}>
        <Journeys />
      </Section>
      <Section id="gallery" title="Your gallery" icon={Images}>
        <GalleryStrip />
      </Section>
      <Section id="recent" title="Recent runs" icon={Clock}>
        <RecentRuns />
      </Section>
    </div>
  )
}
