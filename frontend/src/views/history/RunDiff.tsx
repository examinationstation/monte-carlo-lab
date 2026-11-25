import { ArrowRight, Equal, GitCompareArrows } from 'lucide-react'
import type { RunDiff as RunDiffBody } from '../../api/client'
import { Badge, Icon } from '../../components'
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
    <section aria-label="Run diff" className="glass view-enter grid min-w-0 gap-3 p-4" data-testid="run-diff">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-accent"><Icon icon={GitCompareArrows} /></span>
        <h3 className="font-display text-base font-semibold">Diff</h3>
      </div>
      <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <Badge tone="accent">A</Badge>
        <span className="font-mono" style={{ overflowWrap: 'anywhere' }}>{diff.a}</span>
        <Icon icon={ArrowRight} size={14} />
        <Badge tone="info">B</Badge>
        <span className="font-mono" style={{ overflowWrap: 'anywhere' }}>{diff.b}</span>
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
    <div className="min-w-0 max-w-full overflow-x-auto">
      <table className="w-full min-w-[420px] text-left text-sm" data-testid="diff-table">
        <caption className="mb-1 text-left text-sm font-semibold">{title}</caption>
        <thead>
          <tr className="text-xs uppercase tracking-wide text-muted">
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
              <tr
                key={key}
                className="border-t border-line"
                style={differs ? { background: 'color-mix(in srgb, var(--warn) 9%, transparent)', boxShadow: 'inset 3px 0 0 var(--warn)' } : undefined}
              >
                <td className="p-2 font-mono" style={{ overflowWrap: 'anywhere' }}>{key}</td>
                <td className="num p-2" style={{ overflowWrap: 'anywhere' }}>
                  <span className={differs ? 'rounded bg-down/15 px-1.5 py-0.5 text-down' : ''}>{a}</span>
                </td>
                <td className="num p-2" style={{ overflowWrap: 'anywhere' }}>
                  <span className={differs ? 'rounded bg-up/15 px-1.5 py-0.5 text-up' : ''}>{b}</span>
                </td>
                <td className={`p-2 font-bold ${differs ? 'text-warn' : 'text-muted'}`}>
                  {differs ? (
                    <span aria-label="differs" className="inline-flex items-center gap-1">{NOT_EQUAL} differs</span>
                  ) : (
                    <span aria-label="same" className="inline-flex items-center gap-1"><Icon icon={Equal} size={14} /> same</span>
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
