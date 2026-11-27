import { ArrowRight, Equal, GitCompareArrows } from 'lucide-react'
import type { RunDiff as RunDiffBody } from '../../api/client'
import { Badge, Icon, Plate } from '../../components'
import { MISSING, metricName, paramName, plainWords } from '../../lib/words'
import { fmtNum } from './summary'

/** Marker for a changed row. The symbol carries the meaning, so colour is not the only cue. */
const NOT_EQUAL = '≠'

/** Request values are shown as written (10000 stays 10000); metrics are fixed point, and null reads "Not available". */
function formatCell(v: unknown, kind: 'request' | 'metric'): string {
  if (v === null || v === undefined) return MISSING
  if (typeof v === 'number') return kind === 'metric' ? fmtNum(v) : String(v)
  if (typeof v === 'string') return plainWords(v, false)
  return plainWords(JSON.stringify(v), false)
}

/** A dotted key such as data.start or max_drawdown_quantiles.p05 reads as words, part by part. */
const dotted = (k: string, name: (id: string) => string): string => k.split('.').map((p) => (/^p\d+$/.test(p) ? p : name(p))).join(' ')

export function RunDiffView({ diff }: { diff: RunDiffBody }) {
  const reqRows = Object.entries(diff.request_changes)
  const metRows = Object.entries(diff.metric_changes)
  const none = reqRows.length === 0 && metRows.length === 0
  return (
    <Plate label="Run diff" icon={GitCompareArrows} level={3} ariaLabel="Run diff" testId="run-diff" bodyClassName="grid min-w-0 gap-3 !p-4 !pt-8 sm:!p-5 sm:!pt-9">
      <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <Badge tone="accent">A</Badge>
        <span className="font-mono" style={{ overflowWrap: 'anywhere' }}>{diff.a}</span>
        <Icon icon={ArrowRight} size={14} />
        <Badge tone="info">B</Badge>
        <span className="font-mono" style={{ overflowWrap: 'anywhere' }}>{diff.b}</span>
      </p>
      {none && <p className="text-sm">No differences in request or metrics.</p>}
      {reqRows.length > 0 && (
        <DiffTable title="Request changes" rows={reqRows.map(([k, [a, b]]) => [dotted(k, paramName), formatCell(a, 'request'), formatCell(b, 'request')])} />
      )}
      {metRows.length > 0 && (
        <DiffTable title="Metric changes" rows={metRows.map(([k, [a, b]]) => [dotted(k, metricName), formatCell(a, 'metric'), formatCell(b, 'metric')])} />
      )}
    </Plate>
  )
}

function DiffTable({ title, rows }: { title: string; rows: [string, string, string][] }) {
  return (
    <div className="ledger-wrap" style={{ maxHeight: 420 }}>
      <table className="ledger" data-testid="diff-table" style={{ minWidth: 420 }}>
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Field</th>
            <th scope="col">Run A</th>
            <th scope="col">Run B</th>
            <th scope="col">Differs</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([key, a, b]) => {
            const differs = a !== b
            const mark = differs ? { background: 'color-mix(in srgb, var(--warn) 9%, transparent)' } : undefined
            return (
              <tr key={key}>
                <td style={{ ...mark, overflowWrap: 'anywhere', boxShadow: differs ? 'inset 3px 0 0 var(--warn)' : undefined }}>{key}</td>
                <td className="num-cell" style={{ ...mark, overflowWrap: 'anywhere' }}>
                  <span className={differs ? 'rounded bg-down/15 px-1.5 py-0.5 text-down' : ''}>{a}</span>
                </td>
                <td className="num-cell" style={{ ...mark, overflowWrap: 'anywhere' }}>
                  <span className={differs ? 'rounded bg-up/15 px-1.5 py-0.5 text-up' : ''}>{b}</span>
                </td>
                <td className={`font-bold ${differs ? 'text-warn' : 'text-muted'}`} style={mark}>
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
