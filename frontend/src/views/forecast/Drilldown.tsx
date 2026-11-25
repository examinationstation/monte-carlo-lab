import { useEffect, useState } from 'react'
import { api } from '../../api/client'
import { ErrorState, Skeleton } from '../../components'
import { OriginLossChart } from '../../charts/forecast/ForecastCharts'
import { ExportTable } from '../../charts/forecast/ExportTable'
import { ORIGIN_HEADERS, originTableRows, originsCsv, parseOrigins, type OriginsPage } from '../../charts/forecast/helpers'

export const ORIGINS_PAGE = 25

type State = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ok'; page: OriginsPage }

/** Pick a model, fetch GET /runs/{id}/origins one page at a time, show losses as a table and chart. */
export function Drilldown({ runId, models }: { runId: string; models: string[] }) {
  const [model, setModel] = useState(models[0] ?? '')
  const [offset, setOffset] = useState(0)
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!model) return
    let live = true
    setState({ kind: 'loading' })
    api.origins(runId, { model, offset, limit: ORIGINS_PAGE }).then(
      (raw) => {
        if (!live) return
        const page = parseOrigins(raw, model)
        setState(page ? { kind: 'ok', page } : { kind: 'error', message: `Unexpected /origins response for ${model}.` })
      },
      (e: unknown) => live && setState({ kind: 'error', message: e instanceof Error ? e.message : String(e) }),
    )
    return () => {
      live = false
    }
  }, [runId, model, offset, tick])

  const page = state.kind === 'ok' ? state.page : null
  const total = page?.total ?? 0
  const from = page && page.rows.length > 0 ? offset + 1 : 0
  const to = offset + (page?.rows.length ?? 0)

  return (
    <div className="grid gap-3" style={{ gridTemplateColumns: "minmax(0, 1fr)", minWidth: 0 }}>
      <label className="flex items-center gap-2 text-sm">
        <span style={{ color: 'var(--text-dim)' }}>Drill-down model</span>
        <select
          className="glass px-2 py-1 text-sm" style={{ color: 'var(--text)' }} value={model}
          onChange={(e) => {
            setModel(e.target.value)
            setOffset(0)
          }}
        >
          {models.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      </label>
      {state.kind === 'loading' && <Skeleton lines={4} label="Loading origins" />}
      {state.kind === 'error' && <ErrorState title="Could not load origins" detail={state.message} onRetry={() => setTick((t) => t + 1)} />}
      {page && page.rows.length === 0 && <p className="text-sm" style={{ color: 'var(--text-dim)' }}>No origin records for {model}.</p>}
      {page && page.rows.length > 0 && (
        <>
          <OriginLossChart losses={page.losses} model={model} />
          <ExportTable
            testId="origins-table" name={`origins-${model}`} headers={ORIGIN_HEADERS} rows={originTableRows(page.rows)}
            csv={() => originsCsv(page.rows)} caption="Errors are on cumulative log returns over the horizon."
          />
          <div className="flex items-center gap-3 text-sm">
            <button type="button" className="glass cursor-pointer px-3 py-1" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - ORIGINS_PAGE))}>Previous</button>
            <span data-testid="origins-range" style={{ color: 'var(--text-dim)' }}>{`Origins ${from}–${to} of ${total}`}</span>
            <button type="button" className="glass cursor-pointer px-3 py-1" disabled={to >= total} onClick={() => setOffset(offset + ORIGINS_PAGE)}>Next</button>
          </div>
        </>
      )}
    </div>
  )
}
