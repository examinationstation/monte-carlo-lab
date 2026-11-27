import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Download, FileSpreadsheet, ListOrdered } from 'lucide-react'
import { useMemo, useState } from 'react'
import { downloadText } from '../../charts/common'
import { ApiError } from '../../api/client'
import { Button, Icon, TableCard } from '../../components'
import type { TableColumn } from '../../gallery/types'
import { MISSING, minus } from '../../lib/words'
import { paramLabel } from '../backtest/catalog'
import { fetchTrialMatrixCsv, normaliseTrials, paramKeys, trialsCsv } from './trials'

const PAGE = 20
/** The gallery keeps the best trials, not every one of thousands. */
const GALLERY_ROWS = 50
const show = (v: unknown) => (typeof v === 'number' ? minus(String(+v.toPrecision(6))) : String(v))

export function TrialsTable({
  trials, runId, isSample, origin,
}: { trials: unknown; runId: string; isSample?: boolean; origin?: { symbol?: string; runLabel?: string } }) {
  const rows = useMemo(() => normaliseTrials(trials), [trials])
  const keys = useMemo(() => paramKeys(rows), [rows])
  const [sort, setSort] = useState<{ col: string; dir: 1 | -1 }>({ col: 'value', dir: -1 })
  const [page, setPage] = useState(0)
  const [dl, setDl] = useState<{ busy: boolean; done: number; total: number; error: string | null }>({ busy: false, done: 0, total: 0, error: null })

  const sorted = useMemo(() => {
    const get = (r: (typeof rows)[number]) => (sort.col === 'value' ? r.value : (r.params[sort.col] as unknown))
    return [...rows].sort((a, b) => {
      const x = get(a)
      const y = get(b)
      // nulls always last
      if (x == null && y == null) return 0
      if (x == null) return 1
      if (y == null) return -1
      if (typeof x === 'number' && typeof y === 'number') return (x - y) * sort.dir
      return String(x).localeCompare(String(y)) * sort.dir
    })
  }, [rows, sort])

  const pages = Math.max(1, Math.ceil(sorted.length / PAGE))
  const cur = Math.min(page, pages - 1)
  const slice = sorted.slice(cur * PAGE, cur * PAGE + PAGE)
  const toggle = (col: string) => {
    setSort((s) => (s.col === col ? { col, dir: (s.dir * -1) as 1 | -1 } : { col, dir: col === 'value' ? -1 : 1 }))
    setPage(0)
  }
  const th = (col: string, text: string) => (
    <th key={col} scope="col" aria-sort={sort.col === col ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 font-[inherit] text-[inherit] uppercase tracking-[inherit] hover:text-accent" onClick={() => toggle(col)}>
        {text}
        {sort.col === col && <Icon icon={sort.dir === 1 ? ArrowUp : ArrowDown} size={12} />}
      </button>
    </th>
  )

  // What the gallery keeps: the best trials by value, formatted exactly as the ledger shows them.
  const columns: TableColumn[] = useMemo(
    () => [
      { key: 'rank', label: 'Rank', align: 'right' },
      ...keys.map((k) => ({ key: `p_${k}`, label: paramLabel(k), align: 'right' as const })),
      { key: 'value', label: 'Objective value', align: 'right' },
    ],
    [keys],
  )
  const galleryRows = useMemo(() => {
    const best = [...rows].sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity)).slice(0, GALLERY_ROWS)
    return best.map((r, i) => ({
      rank: String(i + 1),
      ...Object.fromEntries(keys.map((k) => [`p_${k}`, r.params[k] === undefined ? MISSING : show(r.params[k])])),
      value: r.value == null ? MISSING : show(r.value),
    }))
  }, [rows, keys])

  const download = async () => {
    setDl({ busy: true, done: 0, total: 0, error: null })
    try {
      const csv = await fetchTrialMatrixCsv(runId, { onProgress: (done, total) => setDl((d) => ({ ...d, done, total })) })
      downloadText(csv, `trial-matrix-${runId}.csv`)
      setDl((d) => ({ ...d, busy: false }))
    } catch (e) {
      setDl({ busy: false, done: 0, total: 0, error: e instanceof ApiError ? e.message : e instanceof Error ? e.message : String(e) })
    }
  }

  return (
    <TableCard
      title={`Top trials (${rows.length})`}
      ariaLabel="Trials"
      icon={ListOrdered}
      subtitle="Every configuration tried in this run, best first. Each one counts toward the Deflated Sharpe Ratio."
      info="Trying many settings makes a lucky winner more likely, so the app counts every trial. Download the full trial matrix to run your own overfitting checks."
      testId="trials-table"
      columns={columns}
      rows={galleryRows}
      isSample={isSample}
      galleryOrigin={origin}
    >
      <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" icon={FileSpreadsheet} onClick={() => downloadText(trialsCsv(sorted), `trials-${runId}.csv`)}>
            Trials CSV
          </Button>
          <Button size="sm" icon={Download} disabled={dl.busy} onClick={() => void download()}>
            {dl.busy ? `Downloading ${dl.done} of ${dl.total || 'many'}` : 'Download trial matrix'}
          </Button>
        </div>
      {dl.error && (
        <p role="alert" className="mb-2 text-sm text-down">
          Trial matrix download failed: {dl.error}
        </p>
      )}
      {rows.length === 0 ? (
        <p className="text-sm text-muted">No trials returned.</p>
      ) : (
        <>
          <div className="ledger-wrap min-w-0">
            <table className="ledger">
              <thead>
                <tr>
                  {keys.map((k) => th(k, paramLabel(k)))}
                  {th('value', 'Objective value')}
                </tr>
              </thead>
              <tbody>
                {slice.map((r, i) => (
                  <tr key={cur * PAGE + i} data-testid="trial-row">
                    {keys.map((k) => (
                      <td key={k} className="num-cell">
                        {r.params[k] === undefined ? MISSING : show(r.params[k])}
                      </td>
                    ))}
                    <td className="num-cell font-semibold" title={r.value == null ? 'undefined' : undefined}>
                      {r.value == null ? MISSING : show(r.value)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex items-center justify-between gap-2 text-sm">
            <Button size="sm" icon={ChevronLeft} disabled={cur === 0} onClick={() => setPage(cur - 1)}>
              Previous
            </Button>
            <span data-testid="trials-page" className="num text-muted">
              Page {cur + 1} of {pages}
            </span>
            <Button size="sm" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>
              Next
              <Icon icon={ChevronRight} size={16} />
            </Button>
          </div>
        </>
      )}
    </TableCard>
  )
}
