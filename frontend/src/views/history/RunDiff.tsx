import { ArrowRight, Equal } from 'lucide-react'
import type { RunDiff as RunDiffBody } from '../../api/client'
import { Badge, Card, Icon } from '../../components'
import { fmtNumber } from '../../lib/format'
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
    <Card title="Run diff" level={3} ariaLabel="Run diff" testId="run-diff" className="grid min-w-0 gap-4">
      <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <Badge tone="accent">A</Badge>
        <span className="font-mono" style={{ overflowWrap: 'anywhere' }}>{diff.a}</span>
        <Icon icon={ArrowRight} size={14} />
        <Badge tone="neutral">B</Badge>
        <span className="font-mono" style={{ overflowWrap: 'anywhere' }}>{diff.b}</span>
      </p>
      {none && <p className="text-sm">No differences in request or metrics.</p>}
      {reqRows.length > 0 && (
        <DiffTable title="Request changes" rows={reqRows.map(([k, [a, b]]) => [dotted(k, paramName), formatCell(a, 'request'), formatCell(b, 'request'), null])} />
      )}
      {metRows.length > 0 && (
        <DiffTable title="Metric changes" rows={metRows.map(([k, [a, b]]) => [dotted(k, metricName), formatCell(a, 'metric'), formatCell(b, 'metric'), changeOf(a, b)])} />
      )}
    </Card>
  )
}

/** Signed change from run A to run B for two numbers; null when either is missing or they are equal. */
function changeOf(a: unknown, b: unknown): number | null {
  if (typeof a !== 'number' || typeof b !== 'number' || !Number.isFinite(a) || !Number.isFinite(b) || a === b) return null
  return b - a
}

function DiffTable({ title, rows }: { title: string; rows: [string, string, string, number | null][] }) {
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
          {rows.map(([key, a, b, change]) => {
            const differs = a !== b
            const cue = differs ? 'bg-warning-soft' : ''
            return (
              <tr key={key}>
                <td className={cue} style={{ overflowWrap: 'anywhere' }}>{key}</td>
                <td className={`num-cell ${cue}`} style={{ overflowWrap: 'anywhere' }}>{a}</td>
                <td className={`num-cell ${cue}`} style={{ overflowWrap: 'anywhere' }}>
                  {b}
                  {change !== null && (
                    <span data-testid="diff-change" className={`ml-2 text-xs font-medium ${change > 0 ? 'text-gain' : 'text-loss'}`}>
                      {fmtNumber(change, { dp: 4, sign: 'always' })}
                    </span>
                  )}
                </td>
                <td className={`font-medium ${cue} ${differs ? 'text-warning' : 'text-muted'}`}>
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
