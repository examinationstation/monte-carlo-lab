import { useMemo, useState } from 'react'
import { downloadText } from '../../charts/common'
import { ApiError } from '../../api/client'
import { fetchTrialMatrixCsv, normaliseTrials, paramKeys, trialsCsv } from './trials'

const PAGE = 20
const btn = 'glass cursor-pointer px-3 py-1 text-sm'

const show = (v: unknown) => (typeof v === 'number' ? String(+v.toPrecision(6)) : String(v))

export function TrialsTable({ trials, runId }: { trials: unknown; runId: string }) {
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
    <th key={col} scope="col" className="px-2 py-1 text-left" aria-sort={sort.col === col ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="cursor-pointer font-semibold" onClick={() => toggle(col)}>
        {text}
        {sort.col === col ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
      </button>
    </th>
  )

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
    <section className="glass grid gap-2 p-3" aria-label="Trials" data-testid="trials-table">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Trials ({rows.length})</h3>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btn} onClick={() => downloadText(trialsCsv(sorted), `trials-${runId}.csv`)}>
            Trials CSV
          </button>
          <button type="button" className={btn} disabled={dl.busy} onClick={() => void download()}>
            {dl.busy ? `Downloading ${dl.done}/${dl.total || '?'}` : 'Download trial matrix'}
          </button>
        </div>
      </div>
      {dl.error && (
        <p role="alert" className="text-sm" style={{ color: 'var(--c6)' }}>
          Trial matrix download failed: {dl.error}
        </p>
      )}
      {rows.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--text-dim)' }}>No trials returned.</p>
      ) : (
        <>
          <div style={{ overflowX: 'auto' }}>
            <table className="w-full text-sm">
              <thead>
                <tr>
                  {keys.map((k) => th(k, k))}
                  {th('value', 'value')}
                </tr>
              </thead>
              <tbody>
                {slice.map((r, i) => (
                  <tr key={cur * PAGE + i} data-testid="trial-row">
                    {keys.map((k) => (
                      <td key={k} className="px-2 py-1">
                        {r.params[k] === undefined ? '—' : show(r.params[k])}
                      </td>
                    ))}
                    <td className="px-2 py-1" title={r.value == null ? 'undefined' : undefined}>
                      {r.value == null ? '—' : show(r.value)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between text-sm">
            <button type="button" className={btn} disabled={cur === 0} onClick={() => setPage(cur - 1)}>
              Previous
            </button>
            <span data-testid="trials-page">
              Page {cur + 1} of {pages}
            </span>
            <button type="button" className={btn} disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>
              Next
            </button>
          </div>
        </>
      )}
    </section>
  )
}
