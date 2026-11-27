import { useEffect, useState } from 'react'
import { api } from '../../api/client'
import { ChevronLeft, ChevronRight, ListTree } from 'lucide-react'
import { Button, ErrorState, Skeleton } from '../../components'
import { modelName } from '../../lib/words'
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
        setState(page ? { kind: 'ok', page } : { kind: 'error', message: `Unexpected origins response for ${modelName(model)}.` })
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
    <div className="grid gap-3" style={{ gridTemplateColumns: 'minmax(0, 1fr)', minWidth: 0 }}>
      <label className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Drill down model</span>
        <select
          className="field !w-auto" value={model}
          onChange={(e) => {
            setModel(e.target.value)
            setOffset(0)
          }}
        >
          {models.map((m) => <option key={m} value={m}>{modelName(m)}</option>)}
        </select>
      </label>
      {state.kind === 'loading' && <Skeleton lines={4} label="Loading origins" />}
      {state.kind === 'error' && <ErrorState title="Could not load origins" detail={state.message} onRetry={() => setTick((t) => t + 1)} />}
      {page && page.rows.length === 0 && <p className="text-sm text-muted">No origin records for {modelName(model)}.</p>}
      {page && page.rows.length > 0 && (
        <>
          <OriginLossChart losses={page.losses} model={model} />
          <ExportTable
            testId="origins-table" title={`Origins of ${modelName(model)}`} icon={ListTree} name={`origins-${model}`} headers={ORIGIN_HEADERS} rows={originTableRows(page.rows)}
            csv={() => originsCsv(page.rows)} caption="Errors are on cumulative log returns over the horizon." collect={false}
          />
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <Button size="sm" variant="secondary" icon={ChevronLeft} disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - ORIGINS_PAGE))}>Previous</Button>
            <span data-testid="origins-range" className="num text-muted">{`Origins ${from} to ${to} of ${total}`}</span>
            <Button size="sm" variant="secondary" icon={ChevronRight} disabled={to >= total} onClick={() => setOffset(offset + ORIGINS_PAGE)}>Next</Button>
          </div>
        </>
      )}
    </div>
  )
}
