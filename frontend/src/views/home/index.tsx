import { useQuery } from '@tanstack/react-query'
import { ArrowRight, ChartColumn, Clock, FlaskConical, Gauge, GitCompare, TrendingDown, TrendingUp, Waypoints } from 'lucide-react'
import { api, isRunStatusBody, type RunSummary, type SimResult } from '../../api/client'
import {
  Badge, ButtonLink, Card, EmptyState, ErrorState, Icon, KIND_ICON, PageHeader, SampleBadge, Skeleton, Stagger, StatGrid, StatCard, STATUS_ICON,
  type Tone,
} from '../../components'
import { fmtPct, fmtPrice, fmtProb } from '../../lib/format'
import { engineName, fmtDate, modelName, plainWords, runKindName, runStatusName } from '../../lib/words'
import type { ViewId } from '../meta'
import { methodLabel as historyMethodLabel } from '../history/summary'

/** The latest finished simulation: the newest run in the list with kind simulate and status done, and its stored result. */
function useLastRun(runs: RunSummary[] | undefined) {
  const id = runs?.find((r) => r.kind === 'simulate' && r.status === 'done')?.run_id
  return useQuery({
    queryKey: ['home', 'last-simulation', id],
    enabled: !!id,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const res = await api.run<SimResult>(id as string, signal)
      return isRunStatusBody(res) ? null : (res as SimResult)
    },
  })
}

function PendingStats() {
  const sk = <Skeleton lines={1} height={26} label="Loading value" />
  return (
    <StatGrid cols={3}>
      <StatCard testId="home-stat-pending" icon={Gauge} label="Middle price" value={sk} />
      <StatCard testId="home-stat-pending" icon={ChartColumn} label="Likely range" value={sk} />
      <StatCard testId="home-stat-pending" icon={TrendingUp} label="Chance of a gain" value={sk} />
    </StatGrid>
  )
}

/** Three numbers from the last simulation, straight from its stored result. */
function StatStrip({ r }: { r: SimResult }) {
  const last = r.quantiles.p50.length - 1
  const med = r.quantiles.p50[last]
  const lo = r.quantiles.p05?.[last]
  const hi = r.quantiles.p95?.[last]
  return (
    <div className="grid gap-3">
      <p className="m-0 flex flex-wrap items-center gap-2 text-xs text-muted">
        <span>{r.data.symbol}, {engineName(r.engine)}, data to {fmtDate(r.data.last)}</span>
        {r.data.is_sample && <SampleBadge />}
      </p>
      <StatGrid cols={3}>
        <StatCard
          testId="home-stat"
          icon={Gauge}
          label="Middle price"
          value={med}
          format={(v) => fmtPrice(v)}
          countUp
          hint={
            <>
              <span className="block text-sm text-ink-2">Half of the paths end above this.</span>
              <span className="block">{`Start ${fmtPrice(r.S0)} (${fmtPct(med / r.S0 - 1, { sign: 'always' })})`}</span>
            </>
          }
          help={`Half of the simulated paths end above this price after ${r.horizon_days} trading days and half below. It is the middle of the range, not a prediction.`}
        />
        <StatCard
          testId="home-stat"
          icon={ChartColumn}
          label="Likely range"
          value={lo != null && hi != null ? `${fmtPrice(lo)} to ${fmtPrice(hi)}` : null}
          hint={<span className="block text-sm text-ink-2">Nine in ten paths end inside it.</span>}
          help="Nine in ten simulated paths end between the 5th and 95th percentile of the end prices; one in ten falls outside it."
        />
        <StatCard
          testId="home-stat"
          icon={r.stats.p_up >= 0.5 ? TrendingUp : TrendingDown}
          label="Chance of a gain"
          value={r.stats.p_up}
          format={(v) => fmtProb(v, { exact: true })}
          countUp
          tone={r.stats.p_up >= 0.5 ? 'gain' : 'loss'}
          hint={<span className="block text-sm text-ink-2">Paths that finish above the start.</span>}
          help="The share of simulated paths that finish above the starting price. It reflects the model's assumptions, so treat it as a scenario, not a forecast."
        />
      </StatGrid>
    </div>
  )
}

function LastRun({ runs }: { runs: ReturnType<typeof useRunList> }) {
  const last = useLastRun(runs.data)
  const go = () => {
    window.location.hash = '#/simulate?run=1'
  }
  if (runs.isPending || (last.isPending && last.fetchStatus !== 'idle')) return <PendingStats />
  if (runs.isError || last.isError) {
    return <ErrorState title="Could not load the last simulation" detail="The backend may be offline." onRetry={() => void runs.refetch()} />
  }
  if (last.data) return <StatStrip r={last.data} />
  return <EmptyState title="No simulation yet" icon={Waypoints} testId="home-empty" actions={[{ label: 'Run a simulation', onClick: go, icon: Waypoints }]} />
}

const JOURNEYS: { id: ViewId; icon: typeof TrendingUp; title: string; line: string }[] = [
  { id: 'forecast', icon: TrendingUp, title: 'Explore forecasts', line: 'Likely ranges' },
  { id: 'backtest', icon: FlaskConical, title: 'Test strategies', line: 'Past results' },
  { id: 'compare', icon: GitCompare, title: 'Compare models', line: 'Side by side' },
]

/** Three "Start here" cards: an icon, a two word label and a short line. They lift one pixel on hover (`.card-interactive`). */
function Journeys() {
  return (
    <div role="list" className="grid gap-4 md:grid-cols-3">
      {JOURNEYS.map((j) => (
        <div key={j.id} role="listitem" className="min-w-0">
          <a
            href={`#/${j.id}`}
            data-testid="journey-card"
            className="card card-interactive flex min-w-0 items-center gap-3 text-ink no-underline"
          >
            <Icon icon={j.icon} size={20} className="shrink-0 text-accent" />
            <span className="min-w-0 flex-1">
              <span className="block text-base font-medium">{j.title}</span>
              <span data-testid="journey-line" className="block text-sm text-muted">{j.line}</span>
            </span>
            <Icon icon={ArrowRight} size={16} className="shrink-0 text-muted" />
          </a>
        </div>
      ))}
    </div>
  )
}

/** The saved run's method in full words: an engine, a list of models, a backtest mode or a search method. */
export function methodLabel(kind: RunSummary['kind'], method: string): string {
  if (kind === 'simulate') return engineName(method)
  if (kind === 'forecast') return method.split(',').map((m) => modelName(m.trim())).join(', ')
  // Backtests and searches store compound ids ("mc_signal/walk_forward"): History's label function names each part.
  return historyMethodLabel(method)
}

const STATUS_TONE: Record<RunSummary['status'], Tone> = { queued: 'neutral', running: 'accent', done: 'gain', error: 'loss', cancelled: 'warning' }

function ago(iso: string): string {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return plainWords(iso)
  const s = Math.max(0, (Date.now() - t) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return `${Math.floor(s / 86400)} d ago`
}

function RecentRuns({ runs }: { runs: ReturnType<typeof useRunList> }) {
  return (
    <Card
      title="Recent runs"
      testId="home-recent"
      actions={
        <a href="#/history" aria-label="Open Run History" className="inline-flex min-h-8 items-center gap-1 text-sm font-medium">
          See all <Icon icon={ArrowRight} size={14} />
        </a>
      }
    >
      {runs.isPending && <Skeleton lines={3} height={36} label="Loading recent runs" />}
      {runs.isError && <p className="m-0 text-sm text-muted">Could not load recent runs. The backend may be offline.</p>}
      {runs.data && runs.data.length === 0 && <p className="m-0 text-sm text-muted">No runs yet.</p>}
      {runs.data && runs.data.length > 0 && (
        <ul className="m-0 grid list-none gap-0 divide-y divide-line p-0">
          {runs.data.slice(0, 5).map((r) => (
            <li key={r.run_id} className="min-w-0">
              <a
                href="#/history"
                title={`${r.symbol}, ${runKindName(r.kind)}, ${methodLabel(r.kind, r.method)}`}
                data-testid="recent-run"
                className="flex min-w-0 items-center gap-3 px-1 py-2 text-sm text-ink no-underline hover:bg-surface-2"
              >
                <Icon icon={KIND_ICON[r.kind]} size={16} className="shrink-0 text-muted" />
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
    </Card>
  )
}

function useRunList() {
  return useQuery({ queryKey: ['runs', 'recent'], queryFn: ({ signal }) => api.runs({ limit: 20 }, signal), staleTime: 15_000 })
}

/** Home (#/home): page title, the numbers of the last simulation, three Start here cards and the latest runs. */
export default function HomeView() {
  const runs = useRunList()
  return (
    <Stagger testId="home-root" className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        view="home"
        actions={
          <>
            <ButtonLink href="#/simulate?run=1" variant="primary" icon={Waypoints}>Run a simulation</ButtonLink>
            <a href="#/intro" data-testid="tour-link" className="inline-flex min-h-8 items-center rounded-md px-2 text-sm text-ink-2 hover:text-accent">New here? Take the tour</a>
          </>
        }
      />
      <section aria-label="Last simulation" className="grid min-w-0 gap-3">
        <h2 className="m-0 text-base font-semibold">Last simulation</h2>
        <LastRun runs={runs} />
      </section>
      <section aria-label="Start here" className="grid min-w-0 gap-3">
        <h2 className="m-0 text-base font-semibold">Start here</h2>
        <Journeys />
      </section>
      <RecentRuns runs={runs} />
    </Stagger>
  )
}
