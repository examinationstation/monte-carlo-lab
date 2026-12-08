import { useQuery } from '@tanstack/react-query'
import { ArrowRight, ChartColumn, Clock, FlaskConical, Gauge, GitCompare, Images, Mountain, Pause, Play, Table2, TrendingDown, TrendingUp, Waypoints } from 'lucide-react'
import { useRef } from 'react'
import { useMediaQuery } from '../../components/hooks'
import { Tilt } from '../../components/motion'
import { api, type RunSummary } from '../../api/client'
import { terrainSummary } from '../../charts/terrain/terrain'
import { TerrainChart } from '../../charts/terrain/TerrainChart'
import { useAutoOrbit } from '../../charts/terrain/useOrbit'
import {
  AdviceChip, Badge, ButtonLink, ChartCard, ErrorState, GroupArt, Icon, IconButton, KIND_ICON, Plate, RevealGroup, Section, Skeleton, StatGrid, StatTile, STATUS_ICON,
  type Tone,
} from '../../components'
import { useGalleryItems, type GalleryItem } from '../../gallery/store'
import { engineName, fmtDate, methodName, minus, modeName, modelName, plainWords, runKindName, runStatusName, sourceName } from '../../lib/words'
import { VIEW_BY_ID, type ViewGroup, type ViewId } from '../meta'
import { HeroShot } from './HeroShot'
import { HERO_REQUEST, HERO_START_STEP, useTerrain, type HeroState } from './useTerrain'

const money = (v: number) => minus(`$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
const pctText = (v: number) => minus(`${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`)

/** The short source line under the terrain title (small, muted): every fact comes from the API response. */
export function sourceLine(r: HeroState['result']): string | null {
  if (!r) return null
  return `${sourceName(r.data.source)}, ${r.data.symbol}, data to ${fmtDate(r.data.last)}`
}

/** The detail that used to be a paragraph: it lives in the terrain card's info tooltip. Honest about where the surface comes from. */
export function terrainInfo(r: HeroState['result']): string {
  const how = 'Height is the probability density of the price on each day: tall ridges are where paths are most likely to be. The bright line is the median path; the dotted floor lines are the 5th and 95th percentiles. It turns slowly on its own: hover or drag to take over, scroll to zoom.'
  if (!r) return `${how} The surface is a real SPY simulation, being prepared now.`
  return `${how} The surface is a real SPY simulation. It may come from a recent saved run or from earlier in this visit, using data through ${fmtDate(r.data.last)}. Geometric Brownian Motion, ${r.horizon_days} trading days, density of ${r.display_paths.length.toLocaleString('en-US')} display paths from ${r.n_paths.toLocaleString('en-US')} simulated, seed ${r.request.seed ?? HERO_REQUEST.seed}. Days 1 to ${HERO_START_STEP - 1} are left out, because every path still starts near the start price. Density is computed in your browser.`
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
        <StatTile testId="home-stat-pending" icon={Gauge} label="Middle price" value={sk} tone="accent" help={`The median simulated price after ${HERO_REQUEST.horizon_days} trading days.`} />
        <StatTile testId="home-stat-pending" icon={ChartColumn} label="Likely range" value={sk} tone="info" />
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
        label="Middle price"
        value={med}
        format={money}
        countUp
        tone="accent"
        hint={`Start ${money(r.S0)} (${pctText(med / r.S0 - 1)})`}
        help={`Half of the simulated paths end above this price after ${r.horizon_days} trading days and half below. It is the middle of the range, not a prediction.`}
      />
      <StatTile
        testId="home-stat"
        icon={ChartColumn}
        label="Likely range"
        value={lo != null && hi != null ? `${money(lo)} to ${money(hi)}` : null}
        tone="info"
        help="Nine in ten simulated paths end between the 5th and 95th percentile of the end prices; one in ten falls outside it."
      />
      <StatTile
        testId="home-stat"
        icon={r.stats.p_up >= 0.5 ? TrendingUp : TrendingDown}
        label="Chance of a gain"
        value={r.stats.p_up}
        format={(v) => `${(v * 100).toFixed(1)}%`}
        countUp
        tone={r.stats.p_up >= 0.5 ? 'up' : 'down'}
        help="The share of simulated paths that finish above the starting price. It reflects the model's assumptions (Geometric Brownian Motion fitted to history), so treat it as a scenario, not a forecast."
      />
    </StatGrid>
  )
}

/** The welcome plate: a short headline, one line of what the lab does, one button, a quiet tour link and the product shot. */
function Welcome() {
  return (
    <Plate as="div" testId="hero-plate" tone="accent" bodyClassName="!gap-0 !p-5 sm:!p-6" className="min-w-0" reveal={false}>
      <h1 className="m-0 font-display text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl">
        See the <span className="grad-text">range of futures</span>.
      </h1>
      <p data-testid="tagline" className="mb-0 mt-3 text-base text-muted">Simulate prices and test ideas.</p>
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
        <ButtonLink href="#/simulate" variant="primary" icon={Waypoints}>
          Open Path Fan
          <Icon icon={ArrowRight} size={16} />
        </ButtonLink>
        <a href="#/intro" data-testid="tour-link" className="text-sm text-muted underline-offset-4 hover:text-accent hover:underline">
          New here? Take the tour
        </a>
      </div>
      <div className="mt-3">
        <AdviceChip />
      </div>
      <div className="relative mt-4 h-28 w-full overflow-hidden sm:mt-5 sm:h-52 lg:h-72" data-testid="hero-art" style={{ maskImage: 'radial-gradient(ellipse 75% 85% at 50% 55%, #000 62%, transparent 100%)', WebkitMaskImage: 'radial-gradient(ellipse 75% 85% at 50% 55%, #000 62%, transparent 100%)' }}>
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
  const small = useMediaQuery('(max-width: 639px)')
  return (
    <section aria-label="Live probability terrain" className="relative grid min-w-0 gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center">
      {/* the one decorative glow of the app, not data */}
      <div aria-hidden="true" className="pointer-events-none absolute -left-24 -top-24 -z-10 size-96 rounded-full opacity-50 blur-3xl" style={{ background: 'radial-gradient(closest-side, var(--mesh-b), transparent)' }} />
      <Welcome />
      <ChartCard
        testId="home-terrain"
        title={`${HERO_REQUEST.data.symbol} probability terrain`}
        icon={Mountain}
        subtitle={sourceLine(r) ?? `Simulating ${HERO_REQUEST.data.symbol}...`}
        info={terrainInfo(r)}
        isSample={sample}
        cameraRef={cameraRef}
        cameraPresets
        collect={false}
        height={small ? 260 : 400}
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
        footer={r && sample ? 'Synthetic SAMPLE data, not market prices.' : undefined}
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
            </div>
          )
        }
      </ChartCard>
    </section>
  )
}

const JOURNEYS: { id: ViewId; group: ViewGroup; icon: typeof TrendingUp; title: string; line: string }[] = [
  { id: 'forecast', group: 'Predict', icon: TrendingUp, title: 'Explore forecasts', line: 'Likely ranges' },
  { id: 'backtest', group: 'Strategy', icon: FlaskConical, title: 'Test strategies', line: 'Past results' },
  { id: 'compare', group: 'Simulate', icon: GitCompare, title: 'Compare models', line: 'Side by side' },
]

/** Three "Start here" cards: an icon, a two word label and a short line. They lift on hover, press on click and tilt a little. */
function Journeys() {
  return (
    <RevealGroup role="list" itemRole="listitem" stagger={0.05} className="grid gap-3 md:grid-cols-3 md:gap-4">
      {JOURNEYS.map((j) => (
        <Tilt key={j.id} className="min-w-0">
          <a
            href={`#/${j.id}`}
            data-testid="journey-card"
            className="glass lift press group relative flex min-w-0 items-center gap-3.5 overflow-hidden p-4 text-ink no-underline"
          >
            <GroupArt group={j.group} seed={j.id} className="pointer-events-none absolute inset-0 -z-10" />
            <span className="coin !size-11" aria-hidden="true">
              <Icon icon={j.icon} size={20} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-medium">{j.title}</span>
              <span data-testid="journey-line" className="block text-sm text-muted">{j.line}</span>
            </span>
            <Icon icon={ArrowRight} size={16} className="shrink-0 text-accent transition-transform group-hover:translate-x-1" />
          </a>
        </Tilt>
      ))}
    </RevealGroup>
  )
}

function GalleryTile({ item }: { item: GalleryItem }) {
  const thumb = item.kind === 'chart' ? item.thumbnail : undefined
  return (
    <a href="#/gallery" data-testid="gallery-strip-item" className="glass lift group flex min-w-0 flex-col overflow-hidden text-ink no-underline">
      <div className="relative grid h-24 place-items-center overflow-hidden bg-hover" aria-hidden="true">
        {thumb ? (
          <img src={thumb} alt="" className="size-full object-cover" />
        ) : (
          <GroupArt group={item.kind === 'table' ? 'Strategy' : 'Simulate'} seed={item.id} className="absolute inset-0 size-full" />
        )}
        <span className="coin absolute bottom-2 right-2 !size-7 !rounded-lg">
          <Icon icon={item.kind === 'table' ? Table2 : ChartColumn} size={14} />
        </span>
      </div>
      <div className="grid gap-0.5 p-3">
        <span className="truncate text-sm font-medium">{plainWords(item.title)}</span>
        <span className="truncate text-xs text-muted">
          {VIEW_BY_ID[item.origin.view]?.label ?? plainWords(item.origin.view)}, {fmtDate(item.createdAt, 'short')}
        </span>
      </div>
    </a>
  )
}

/** The six latest charts and tables, or one short line and a button. */
function GalleryStrip() {
  const { items } = useGalleryItems()
  const latest = items.slice(0, 6)
  return (
    <div className="relative grid min-w-0 gap-3" data-testid="gallery-strip">
      <div className="absolute -top-10 right-0 flex justify-end">
        <a href="#/gallery" aria-label="Open the gallery" className="inline-flex items-center gap-1 text-sm font-medium text-accent no-underline hover:underline">
          See all <Icon icon={ArrowRight} size={14} />
        </a>
      </div>
      {latest.length === 0 ? (
        <div className="glass flex flex-wrap items-center gap-4 p-4">
          <span className="coin" aria-hidden="true">
            <Icon icon={Images} size={18} />
          </span>
          <p className="m-0 min-w-0 flex-1 text-sm text-muted">Nothing here yet.</p>
          <ButtonLink href="#/simulate" variant="primary" size="sm" icon={Waypoints}>
            Run a simulation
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
    <section aria-label="Recent runs" className="relative grid min-w-0 gap-3">
      <div className="absolute -top-10 right-0 flex justify-end">
        <a href="#/history" aria-label="Open Run History" className="inline-flex items-center gap-1 text-sm font-medium text-accent no-underline hover:underline">
          See all <Icon icon={ArrowRight} size={14} />
        </a>
      </div>
      <div className="glass min-w-0 p-2">
        {q.isPending && (
          <div className="p-3">
            <Skeleton lines={3} height={36} label="Loading recent runs" />
          </div>
        )}
        {q.isError && <p className="p-4 text-sm text-muted">Could not load recent runs. The backend may be offline.</p>}
        {q.data && q.data.length === 0 && <p className="p-4 text-sm text-muted">No runs yet.</p>}
        {q.data && q.data.length > 0 && (
          <ul className="m-0 grid list-none gap-0.5 p-0" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
            {q.data.slice(0, 3).map((r) => (
              <li key={r.run_id} className="min-w-0">
                <a
                  href="#/history"
                  title={`${r.symbol}, ${runKindName(r.kind)}, ${methodLabel(r.kind, r.method)}`}
                  data-testid="recent-run"
                  className="flex min-w-0 items-center gap-3 rounded-xl px-3 py-2 text-sm text-ink no-underline hover:bg-hover"
                >
                  <Icon icon={KIND_ICON[r.kind]} size={18} className="shrink-0 text-accent" />
                  <span className="num w-20 shrink-0 truncate font-medium">{r.symbol}</span>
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
 * Home (#/home), Wave 11: a greeting with a short headline, the live 3D probability terrain from a real SPY simulation,
 * three live numbers, three "Start here" journeys, the latest gallery items and the latest runs. No paragraphs.
 */
export default function HomeView() {
  const hero = useTerrain()
  return (
    <div className="grid min-w-0 gap-8" data-testid="home-root" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <Section id="welcome" title="Welcome" reveal={false} tab={false}>
        <Hero hero={hero} />
      </Section>
      <Section id="numbers" title="Numbers" icon={Gauge} tab={false}>
        <HeroFacts hero={hero} />
      </Section>
      <Section id="start" title="Start here" icon={Waypoints}>
        <Journeys />
      </Section>
      <Section id="gallery" title="Gallery" icon={Images}>
        <GalleryStrip />
      </Section>
      <Section id="recent" title="Recent runs" icon={Clock}>
        <RecentRuns />
      </Section>
    </div>
  )
}
