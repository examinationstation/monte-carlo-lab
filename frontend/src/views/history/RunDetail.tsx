import { Braces, Clock, Download, X } from 'lucide-react'
import type { RunKind, RunStatusBody, RunSummary } from '../../api/client'
import { Button, Card, ErrorState, Icon, KIND_ICON, SampleBadge, Skeleton } from '../../components'
import { fmtInt } from '../../lib/format'
import { plainWords } from '../../lib/words'
import { StatusBadge } from './RunTable'
import { fmtDate, fmtRuntime, methodLabel, summariseRun, KIND_LABEL, STATUS_LABEL } from './summary'


/** What the detail panel shows for the opened run. */
export type RunDetailState =
  | { id: string; state: 'loading' }
  | { id: string; state: 'status'; body: RunStatusBody }
  | { id: string; state: 'result'; result: Record<string, unknown> }
  | { id: string; state: 'error'; message: string }

/** Raw JSON is shown capped so a large result cannot freeze the page. */
export const JSON_PREVIEW_CHARS = 50_000

export function jsonPreview(result: unknown): { text: string; truncated: boolean } {
  const full = JSON.stringify(result, null, 2) ?? 'null'
  return full.length > JSON_PREVIEW_CHARS
    ? { text: full.slice(0, JSON_PREVIEW_CHARS), truncated: true }
    : { text: full, truncated: false }
}

/** Save text as a file in the browser (the user clicked Download JSON). */
export function downloadJson(text: string, filename: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export function RunDetail({ run, detail, onClose }: { run: RunSummary | undefined; detail: RunDetailState; onClose: () => void }) {
  return (
    <Card title="Run detail" level={3} ariaLabel="Run detail" testId="run-detail" className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="flex items-center gap-2 text-base font-semibold">
            {run && (
              <span className="text-accent">
                <Icon icon={KIND_ICON[run.kind]} />
              </span>
            )}
            <span style={{ overflowWrap: 'anywhere' }}>
              {run ? `${KIND_LABEL[run.kind]} · ${run.symbol} · ${methodLabel(run.method)}` : 'Run'}
            </span>
          </h4>
          {run && (
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
              <span className="inline-flex items-center gap-1">
                <Icon icon={Clock} size={12} />
                {fmtDate(run.created_at)}
              </span>
              <span className="num">{fmtRuntime(run.runtime_ms)}</span>
              <span className="font-mono" style={{ overflowWrap: 'anywhere' }}>{run.run_id}</span>
            </p>
          )}
        </div>
        <Button size="sm" variant="ghost" icon={X} onClick={onClose}>
          Close
        </Button>
      </div>
      {detail.state === 'loading' && <Skeleton lines={3} label="Loading run" />}
      {detail.state === 'error' && <ErrorState title="Could not open this run" detail={detail.message} />}
      {detail.state === 'status' && (
        <div className="grid gap-2 text-sm" data-testid="run-status-body">
          <div className="flex items-center gap-2">
            <span className="text-muted">Status</span>
            <StatusBadge status={detail.body.status} />
          </div>
          <p>
            {detail.body.status === 'cancelled'
              ? 'Cancelled. This run was stopped before it finished.'
              : plainWords(detail.body.message, false) || `This run is ${STATUS_LABEL[detail.body.status].toLowerCase()}; no result is stored yet.`}
          </p>
        </div>
      )}
      {detail.state === 'result' && <ResultBody kind={run?.kind} id={detail.id} result={detail.result} />}
    </Card>
  )
}

/** True when the stored result says its data is SAMPLE (synthetic), per data.is_sample. */
export function isSampleResult(result: Record<string, unknown>): boolean {
  const data = result.data
  return !!data && typeof data === 'object' && (data as Record<string, unknown>).is_sample === true
}

function ResultBody({ kind, id, result }: { kind: RunKind | undefined; id: string; result: Record<string, unknown> }) {
  const fields = kind ? summariseRun(kind, result) : []
  const { text, truncated } = jsonPreview(result)
  const filename = `${kind ?? 'run'}-${id}.json`
  return (
    <div className="grid min-w-0 gap-3">
      {isSampleResult(result) && (
        <p className="flex flex-wrap items-center gap-2">
          <span data-testid="sample-badge" className="inline-flex">
            <SampleBadge />
          </span>
          <span className="text-xs text-muted">Synthetic sample data, not market prices.</span>
        </p>
      )}
      {fields.length > 0 && (
        <dl
          className="grid min-w-0 gap-2 text-sm"
          style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 200px), 1fr))' }}
          data-testid="run-summary"
        >
          {fields.map((f) => (
            <div key={f.label} className="min-w-0 rounded-md border border-line bg-surface-2 px-3 py-2">
              <dt className="text-xs text-muted">{f.label}</dt>
              <dd className="num mt-1 font-semibold text-ink" style={{ overflowWrap: 'anywhere' }}>{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div>
        <Button size="sm" variant="secondary" icon={Download} onClick={() => downloadJson(JSON.stringify(result, null, 2), filename)}>
          Download JSON
        </Button>
      </div>
      <details className="min-w-0 rounded-md border border-line p-3">
        <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium">
          <Icon icon={Braces} size={16} />
          Raw JSON
        </summary>
        {truncated && (
          <p className="mt-2 text-xs text-muted">
            Showing the first {fmtInt(JSON_PREVIEW_CHARS)} characters. Download the file for everything.
          </p>
        )}
        <pre
          className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap rounded-md bg-surface-2 p-3 font-mono text-xs"
          data-testid="raw-json"
          aria-label="Raw JSON"
        >
          {text}
        </pre>
      </details>
    </div>
  )
}
