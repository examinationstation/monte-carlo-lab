import type { RunKind, RunStatusBody, RunSummary } from '../../api/client'
import { ErrorState, Skeleton } from '../../components'
import { StatusBadge } from './RunTable'
import { summariseRun, KIND_LABEL, STATUS_LABEL } from './summary'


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
    <section aria-label="Run detail" className="glass grid gap-3 p-4" data-testid="run-detail">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold">
          {run ? `${KIND_LABEL[run.kind]} · ${run.symbol} · ${run.method}` : 'Run'}
        </h3>
        <button type="button" className="glass cursor-pointer px-3 py-1 text-sm" onClick={onClose}>
          Close
        </button>
      </div>
      {detail.state === 'loading' && <Skeleton lines={3} label="Loading run" />}
      {detail.state === 'error' && <ErrorState title="Could not open this run" detail={detail.message} />}
      {detail.state === 'status' && (
        <div className="grid gap-2 text-sm" data-testid="run-status-body">
          <div className="flex items-center gap-2">
            <span style={{ color: 'var(--text-dim)' }}>Status</span>
            <StatusBadge status={detail.body.status} />
          </div>
          <p>
            {detail.body.status === 'cancelled'
              ? 'Cancelled. This run was stopped before it finished.'
              : detail.body.message || `This run is ${STATUS_LABEL[detail.body.status].toLowerCase()}; no result is stored yet.`}
          </p>
        </div>
      )}
      {detail.state === 'result' && <ResultBody kind={run?.kind} id={detail.id} result={detail.result} />}
    </section>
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
    <div className="grid gap-3">
      {isSampleResult(result) && (
        <p>
          <span
            data-testid="sample-badge"
            className="inline-block rounded px-2 py-0.5 text-xs font-bold"
            style={{ border: '1px solid var(--c1)', color: 'var(--c1)' }}
          >
            SAMPLE
          </span>{' '}
          <span className="text-xs" style={{ color: 'var(--text-dim)' }}>
            Synthetic sample data, not market prices.
          </span>
        </p>
      )}
      {fields.length > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm" data-testid="run-summary">
          {fields.map((f) => (
            <div key={f.label} className="contents">
              <dt style={{ color: 'var(--text-dim)' }}>{f.label}</dt>
              <dd className="font-mono" style={{ overflowWrap: 'anywhere' }}>{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div>
        <button
          type="button"
          className="glass cursor-pointer px-3 py-1 text-sm"
          onClick={() => downloadJson(JSON.stringify(result, null, 2), filename)}
        >
          Download JSON
        </button>
      </div>
      <details className="glass p-2">
        <summary className="cursor-pointer text-sm font-semibold">Raw JSON</summary>
        {truncated && (
          <p className="mt-2 text-xs" style={{ color: 'var(--text-dim)' }}>
            Showing the first {JSON_PREVIEW_CHARS.toLocaleString()} characters. Download the file for everything.
          </p>
        )}
        <pre
          className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap text-xs"
          data-testid="raw-json"
          aria-label="Raw JSON"
        >
          {text}
        </pre>
      </details>
    </div>
  )
}
