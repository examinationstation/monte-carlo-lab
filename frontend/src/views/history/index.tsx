import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError, isRunStatusBody, type RunDiff as RunDiffBody, type RunKind, type RunSummary } from '../../api/client'
import { Activity, CircleAlert, CircleCheck, Filter, GitCompareArrows, History, Layers, ListChecks, Search, SearchX, Waypoints } from 'lucide-react'
import { Button, Card, EmptyState, ErrorState, Icon, InfoTip, PageHeader, Section, Skeleton, StatCard, StatGrid } from '../../components'
import { plainWords } from '../../lib/words'
import { RunDetail, type RunDetailState } from './RunDetail'
import { RunDiffView } from './RunDiff'
import { RunTable } from './RunTable'
import { isActive, KIND_LABEL, matchesSymbol } from './summary'

/** Poll the list this often while any run is queued or running. */
export const POLL_MS = 5000
export const MAX_DIFF = 2
const LIST_LIMIT = 100
export const PAGE_SIZE = 15

const KINDS: RunKind[] = ['simulate', 'forecast', 'backtest', 'optimise']

const messageOf = (e: unknown) => plainWords(e instanceof Error ? e.message : String(e), false)

export default function HistoryView() {
  const [kind, setKind] = useState<RunKind | 'all'>('all')
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PAGE_SIZE)
  const [rows, setRows] = useState<RunSummary[] | null>(null)
  const [listError, setListError] = useState<string | null>(null)
  const [detail, setDetail] = useState<RunDetailState | null>(null)
  const [checked, setChecked] = useState<string[]>([])
  const [diff, setDiff] = useState<RunDiffBody | null>(null)
  const [diffError, setDiffError] = useState<string | null>(null)
  const [diffBusy, setDiffBusy] = useState(false)
  const [cancellingId, setCancellingId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  // Latest-request guards: a slow older response must not overwrite a newer one.
  const listSeq = useRef(0)
  const detailSeq = useRef(0)

  const load = useCallback(async () => {
    const seq = ++listSeq.current
    try {
      const r = await api.runs(kind === 'all' ? { limit: LIST_LIMIT } : { kind, limit: LIST_LIMIT })
      if (seq !== listSeq.current) return
      setRows(r)
      setListError(null)
    } catch (e) {
      if (seq !== listSeq.current) return
      setListError(messageOf(e))
    }
  }, [kind])

  useEffect(() => {
    void load()
  }, [load])

  const anyActive = rows?.some((r) => isActive(r.status)) ?? false
  useEffect(() => {
    if (!anyActive) return
    const t = setInterval(() => {
      void load()
    }, POLL_MS)
    return () => clearInterval(t)
  }, [anyActive, load])

  const openRun = useCallback(async (id: string) => {
    const seq = ++detailSeq.current
    setDetail({ id, state: 'loading' })
    try {
      const r = await api.run<Record<string, unknown>>(id)
      if (seq !== detailSeq.current) return
      setDetail(isRunStatusBody(r) ? { id, state: 'status', body: r } : { id, state: 'result', result: r })
    } catch (e) {
      if (seq !== detailSeq.current) return
      setDetail({ id, state: 'error', message: messageOf(e) })
    }
  }, [])

  // A run that was active when opened may have finished since: reopen its stored result.
  const selectedRow = rows?.find((r) => r.run_id === detail?.id)
  const selectedStatus = selectedRow?.status
  useEffect(() => {
    if (detail?.state === 'status' && selectedStatus === 'done') void openRun(detail.id)
  }, [detail, selectedStatus, openRun])

  const toggle = (id: string) => {
    setDiff(null)
    setDiffError(null)
    setChecked((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id)
      if (prev.length >= MAX_DIFF) return prev
      return [...prev, id]
    })
  }

  const compare = async () => {
    if (checked.length !== MAX_DIFF) return
    setDiffBusy(true)
    setDiffError(null)
    try {
      setDiff(await api.runDiff(checked[0], checked[1]))
    } catch (e) {
      setDiff(null)
      setDiffError(messageOf(e))
    } finally {
      setDiffBusy(false)
    }
  }

  const cancel = async (id: string) => {
    setCancellingId(id)
    setActionError(null)
    try {
      await api.cancelRun(id)
      await load()
    } catch (e) {
      setActionError(e instanceof ApiError ? plainWords(e.message, false) : messageOf(e))
    } finally {
      setCancellingId(null)
    }
  }

  const visible = rows?.filter((r) => matchesSymbol(r.symbol, query)) ?? []
  const hidden = Math.max(0, visible.length - shown)
  const visibleKey = visible.map((r) => r.run_id).join('|')
  // Hidden runs must not stay selected: keep only ticks that are still in the list.
  useEffect(() => {
    const ids = new Set(visibleKey === '' ? [] : visibleKey.split('|'))
    setChecked((prev) => (prev.every((id) => ids.has(id)) ? prev : prev.filter((id) => ids.has(id))))
    setDiff(null)
    setDiffError(null)
  }, [visibleKey])
  const count = (pred: (r: RunSummary) => boolean) => rows?.filter(pred).length ?? 0
  const failedCount = count((r) => r.status === 'error' || r.status === 'cancelled')

  return (
    <section aria-label="Run history" className="grid min-w-0 gap-6" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <PageHeader view="history" />

      <Section id="filters" title="Filters" icon={Filter} reveal={false}>
        <div className="card flex flex-wrap items-center gap-3">
          <div className="relative inline-flex items-center">
            <span className="pointer-events-none absolute left-3 text-muted"><Icon icon={Filter} size={15} /></span>
            <select
              aria-label="Kind"
              title="Kind of run"
              className="field pl-9"
              value={kind}
              onChange={(e) => { setKind(e.target.value as RunKind | 'all'); setShown(PAGE_SIZE) }}
            >
              <option value="all">All</option>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
          </div>
          <div className="relative inline-flex min-w-[10rem] flex-1 items-center sm:max-w-xs">
            <span className="pointer-events-none absolute left-3 text-muted"><Icon icon={Search} size={15} /></span>
            <input
              aria-label="Search symbol"
              title="Search by symbol, for example SPY or AAPL"
              type="search"
              placeholder="Symbol"
              className="field pl-9"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setShown(PAGE_SIZE) }}
            />
          </div>
          <InfoTip text="Look through your saved runs and tick two to compare. Press the question mark key anywhere for shortcut help." />
        </div>
      </Section>

      <Section id="overview" title="Overview" icon={Layers} reveal={false} className="grid gap-4">

      {rows === null && listError === null && <Skeleton lines={4} label="Loading runs" />}

      {listError !== null && <ErrorState title="Could not load runs" detail={listError} onRetry={() => void load()} />}

      {rows !== null && listError === null && rows.length === 0 && (
        <EmptyState
          icon={History}
          title="No saved runs yet"
          hint="Each finished run is saved here."
          actions={[{ label: 'Run a simulation', icon: Waypoints, onClick: () => { window.location.hash = '#/simulate' } }]}
        />
      )}

      {rows !== null && rows.length > 0 && (
        <StatGrid min={150}>
          <StatCard label="Total" value={rows.length} icon={Layers} help="How many runs are loaded here (the most recent ones, up to 100)." />
          <StatCard label="Done" value={count((r) => r.status === 'done')} icon={CircleCheck} help="Runs that completed and stored a result." />
          <StatCard label="Active" value={count((r) => isActive(r.status))} icon={Activity} help="Runs that are queued or still computing." />
          <StatCard label="Failed" value={failedCount} icon={CircleAlert} tone={failedCount > 0 ? 'warning' : 'neutral'} help="Runs that ended with an error or were cancelled." />
        </StatGrid>
      )}

      {rows !== null && rows.length > 0 && visible.length === 0 && (
        <EmptyState icon={SearchX} title="No runs match this filter" hint="Clear the symbol search or choose All." actions={[{ label: 'Clear filters', onClick: () => { setQuery(''); setKind('all'); setShown(PAGE_SIZE) } }]} />
      )}

      </Section>

      {visible.length > 0 && (
        <Section id="runs" title="Runs" icon={ListChecks} reveal={false} className="grid gap-4">
          <RunTable
            rows={visible.slice(0, shown)}
            selectedId={detail?.id ?? null}
            checked={checked}
            onOpen={(id) => void openRun(id)}
            onToggle={toggle}
            onCancel={(id) => void cancel(id)}
            cancellingId={cancellingId}
          />
          {hidden > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-3 text-sm text-muted">
              <span data-testid="paging-info">Showing {Math.min(shown, visible.length)} of {visible.length} runs</span>
              <Button size="sm" variant="secondary" onClick={() => setShown((n) => n + PAGE_SIZE)}>
                Show more
              </Button>
            </div>
          )}
          {actionError !== null && <ErrorState title="Cancel failed" detail={actionError} />}
          <Card title="Compare" level={3}>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span data-testid="diff-count" className="text-muted">
                {checked.length} of {MAX_DIFF} selected for diff
              </span>
              <Button
                variant="primary"
                size="sm"
                icon={GitCompareArrows}
                disabled={checked.length !== MAX_DIFF || diffBusy}
                onClick={() => void compare()}
              >
                {diffBusy ? 'Comparing…' : 'Compare selected'}
              </Button>
            </div>
          </Card>
        </Section>
      )}

      {(diffError !== null || diff !== null || detail !== null) && (
        <Section id="detail" title="Detail" icon={GitCompareArrows} reveal={false} className="grid gap-4">
          {diffError !== null && <ErrorState title="Diff failed" detail={diffError} />}
          {diff !== null && <RunDiffView diff={diff} />}

          {detail !== null && (
            <RunDetail
              run={rows?.find((r) => r.run_id === detail.id)}
              detail={detail}
              onClose={() => setDetail(null)}
            />
          )}
        </Section>
      )}
    </section>
  )
}
