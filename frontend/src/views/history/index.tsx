import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError, isRunStatusBody, type RunDiff as RunDiffBody, type RunKind, type RunSummary } from '../../api/client'
import { EmptyState, ErrorState, Skeleton } from '../../components'
import { RunDetail, type RunDetailState } from './RunDetail'
import { RunDiffView } from './RunDiff'
import { RunTable } from './RunTable'
import { isActive, KIND_LABEL, matchesSymbol } from './summary'

/** Poll the list this often while any run is queued or running. */
export const POLL_MS = 5000
export const MAX_DIFF = 2
const LIST_LIMIT = 100

const KINDS: RunKind[] = ['simulate', 'forecast', 'backtest', 'optimise']

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

export default function HistoryView() {
  const [kind, setKind] = useState<RunKind | 'all'>('all')
  const [query, setQuery] = useState('')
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
      setActionError(e instanceof ApiError ? e.message : messageOf(e))
    } finally {
      setCancellingId(null)
    }
  }

  const visible = rows?.filter((r) => matchesSymbol(r.symbol, query)) ?? []

  return (
    <section aria-label="Run history" className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Run History</h2>
          <p className="text-sm" style={{ color: 'var(--text-dim)' }}>
            Saved runs. Pick two with the checkboxes to compare them. Shortcut help: press ? anywhere.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-sm">
            <span style={{ color: 'var(--text-dim)' }}>Kind</span>
            <select
              className="glass px-2 py-1"
              value={kind}
              onChange={(e) => setKind(e.target.value as RunKind | 'all')}
            >
              <option value="all">All kinds</option>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            <span style={{ color: 'var(--text-dim)' }}>Search symbol</span>
            <input
              className="glass px-2 py-1"
              type="search"
              placeholder="e.g. SPY"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        </div>
      </div>

      {rows === null && listError === null && <Skeleton lines={4} label="Loading runs" />}

      {listError !== null && <ErrorState title="Could not load runs" detail={listError} onRetry={() => void load()} />}

      {rows !== null && listError === null && rows.length === 0 && (
        <EmptyState
          title="No saved runs yet"
          hint="Run a simulation, forecast, backtest or optimisation. Each finished run is saved here."
        />
      )}

      {rows !== null && rows.length > 0 && visible.length === 0 && (
        <EmptyState title="No runs match this filter" hint="Clear the symbol search or choose All kinds." />
      )}

      {visible.length > 0 && (
        <>
          <RunTable
            rows={visible}
            selectedId={detail?.id ?? null}
            checked={checked}
            onOpen={(id) => void openRun(id)}
            onToggle={toggle}
            onCancel={(id) => void cancel(id)}
            cancellingId={cancellingId}
          />
          {actionError !== null && <ErrorState title="Cancel failed" detail={actionError} />}
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span data-testid="diff-count" style={{ color: 'var(--text-dim)' }}>
              {checked.length} of {MAX_DIFF} selected for diff
            </span>
            <button
              type="button"
              className="glass cursor-pointer px-3 py-1"
              disabled={checked.length !== MAX_DIFF || diffBusy}
              onClick={() => void compare()}
            >
              {diffBusy ? 'Comparing…' : 'Compare selected'}
            </button>
          </div>
        </>
      )}

      {diffError !== null && <ErrorState title="Diff failed" detail={diffError} />}
      {diff !== null && <RunDiffView diff={diff} />}

      {detail !== null && (
        <RunDetail
          run={rows?.find((r) => r.run_id === detail.id)}
          detail={detail}
          onClose={() => setDetail(null)}
        />
      )}
    </section>
  )
}
