import type { RunDiff as RunDiffBody } from '../../api/client'
import { fmtNum } from './summary'

/** Marker for a changed row. The symbol carries the meaning, so colour is not the only cue. */
const NOT_EQUAL = '≠'

/** Request values are shown as written (10000 stays 10000); metrics are fixed-point, and null is '—'. */
function formatCell(v: unknown, kind: 'request' | 'metric'): string {
  if (v === null || v === undefined) return '—'
  if (typeof v === 'number') return kind === 'metric' ? fmtNum(v) : String(v)
  if (typeof v === 'string') return v
  return JSON.stringify(v)
}

export function RunDiffView({ diff }: { diff: RunDiffBody }) {
  const reqRows = Object.entries(diff.request_changes)
  const metRows = Object.entries(diff.metric_changes)
  const none = reqRows.length === 0 && metRows.length === 0
  return (
    <section aria-label="Run diff" className="glass grid gap-3 p-4" data-testid="run-diff">
      <h3 className="text-base font-semibold">Diff</h3>
      <p className="text-xs" style={{ color: 'var(--text-dim)' }}>
        A: <span className="font-mono">{diff.a}</span> · B: <span className="font-mono">{diff.b}</span>
      </p>
      {none && <p className="text-sm">No differences in request or metrics.</p>}
      {reqRows.length > 0 && (
        <DiffTable title="Request changes" rows={reqRows.map(([k, [a, b]]) => [k, formatCell(a, 'request'), formatCell(b, 'request')])} />
      )}
      {metRows.length > 0 && (
        <DiffTable title="Metric changes" rows={metRows.map(([k, [a, b]]) => [k, formatCell(a, 'metric'), formatCell(b, 'metric')])} />
      )}
    </section>
  )
}

function DiffTable({ title, rows }: { title: string; rows: [string, string, string][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] text-left text-sm" data-testid="diff-table">
        <caption className="mb-1 text-left text-sm font-semibold">{title}</caption>
        <thead>
          <tr style={{ color: 'var(--text-dim)' }}>
            <th scope="col" className="p-2">Field</th>
            <th scope="col" className="p-2">A</th>
            <th scope="col" className="p-2">B</th>
            <th scope="col" className="p-2">Differs</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([key, a, b]) => {
            const differs = a !== b
            return (
              <tr key={key} className="border-t" style={{ borderColor: 'var(--panel-border)' }}>
                <td className="p-2 font-mono" style={{ overflowWrap: 'anywhere' }}>{key}</td>
                <td className="p-2 font-mono" style={{ overflowWrap: 'anywhere' }}>{a}</td>
                <td className="p-2 font-mono" style={{ overflowWrap: 'anywhere' }}>{b}</td>
                <td className="p-2 font-bold" style={{ color: differs ? 'var(--c6)' : 'var(--text-dim)' }}>
                  {differs ? (
                    <span aria-label="differs">{NOT_EQUAL} differs</span>
                  ) : (
                    <span aria-label="same">= same</span>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
