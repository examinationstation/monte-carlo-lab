import { ExternalLink, Table2, XCircle } from 'lucide-react'
import type { RunStatus, RunSummary } from '../../api/client'
import { Badge, Icon, IconButton, KIND_ICON, SampleBadge, STATUS_ICON, TableCard, type Tone } from '../../components'
import { MISSING, plainWords } from '../../lib/words'
import { fmtDate, fmtRelative, fmtRuntime, isActive, KIND_LABEL, methodLabel, STATUS_LABEL } from './summary'

const STATUS_TONE: Record<RunStatus, Tone> = {
  queued: 'info',
  running: 'accent',
  done: 'up',
  error: 'down',
  cancelled: 'neutral',
}

/** Status is always icon + text; the colour only reinforces it. */
export function StatusBadge({ status }: { status: RunStatus }) {
  return (
    <span data-testid="status-badge" data-status={status} className="inline-flex">
      <Badge tone={STATUS_TONE[status]} icon={STATUS_ICON[status]}>
        {STATUS_LABEL[status]}
      </Badge>
    </span>
  )
}

const COLUMNS = [
  { key: 'diff', label: 'Pick' },
  { key: 'kind', label: 'Kind' },
  { key: 'symbol', label: 'Symbol' },
  { key: 'method', label: 'Method' },
  { key: 'status', label: 'Status' },
  { key: 'created', label: 'When' },
  { key: 'runtime', label: 'Time', align: 'right' as const },
  { key: 'label', label: 'Label' },
  { key: 'actions', label: 'Actions' },
]

/** A long run description is cut for the cell; the whole text stays in the cell's tooltip. */
const LABEL_CHARS = 36
const shortLabel = (s: string) => (s.length > LABEL_CHARS ? `${s.slice(0, LABEL_CHARS).trimEnd()}…` : s)

export function RunTable({
  rows,
  selectedId,
  checked,
  onOpen,
  onToggle,
  onCancel,
  cancellingId,
}: {
  rows: RunSummary[]
  selectedId: string | null
  checked: string[]
  onOpen: (id: string) => void
  onToggle: (id: string) => void
  onCancel: (id: string) => void
  cancellingId: string | null
}) {
  const full = checked.length >= 2
  return (
    <TableCard
      title="Saved runs"
      icon={Table2}
      info="Every finished run is kept here. Tick two runs to compare them. Long labels show in full when you point at them."
      columns={COLUMNS}
      rows={[]}
      collect={false}
      maxHeight={640}
    >
      <div className="ledger-wrap" style={{ maxHeight: 640 }}>
        <table className="ledger" aria-label="Saved runs" style={{ minWidth: 820 }}>
          <thead>
            <tr>
              {COLUMNS.map((c) => (
                <th key={c.key} scope="col" className={c.align === 'right' ? 'num-cell' : undefined}>{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const isChecked = checked.includes(r.run_id)
              const label = plainWords(r.label, false)
              const name = r.label ? label : r.run_id
              const selected = r.run_id === selectedId
              const mark = selected ? { boxShadow: 'inset 3px 0 0 var(--accent-1)', background: 'color-mix(in srgb, var(--accent-1) 14%, transparent)' } : undefined
              return (
                <tr key={r.run_id} data-testid="run-row" data-selected={selected || undefined}>
                  <td style={mark}>
                    <input
                      type="checkbox"
                      className="h-4 w-4 cursor-pointer"
                      style={{ accentColor: 'var(--accent-1)' }}
                      aria-label={`Select ${name} for diff`}
                      checked={isChecked}
                      disabled={full && !isChecked}
                      onChange={() => onToggle(r.run_id)}
                    />
                  </td>
                  <td className="whitespace-nowrap" style={mark}>
                    <span className="inline-flex items-center gap-2">
                      <span className="text-accent"><Icon icon={KIND_ICON[r.kind]} size={16} /></span>
                      <span>{KIND_LABEL[r.kind]}</span>
                    </span>
                  </td>
                  <td className="font-mono font-semibold" style={mark}>{r.symbol}</td>
                  <td style={mark}>{methodLabel(r.method)}</td>
                  <td style={mark}>
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="whitespace-nowrap" style={mark} title={fmtDate(r.created_at)}>
                    {fmtRelative(r.created_at)}
                  </td>
                  <td className="num-cell whitespace-nowrap" style={mark}>{fmtRuntime(r.runtime_ms)}</td>
                  <td style={{ ...mark, overflowWrap: 'anywhere' }} title={label.length > LABEL_CHARS ? label : undefined}>
                    {label ? shortLabel(label) : <span className="text-muted">{MISSING}</span>}
                    {/sample/i.test(r.label) && <SampleBadge className="ml-2" />}
                  </td>
                  <td style={mark}>
                    <div className="flex flex-wrap gap-1">
                      <IconButton size="sm" variant="secondary" icon={ExternalLink} label={`Open ${name}`} tip="Open" onClick={() => onOpen(r.run_id)} />
                      {isActive(r.status) && (
                        <IconButton
                          size="sm"
                          variant="danger"
                          icon={XCircle}
                          label={`Cancel ${name}`}
                          tip="Cancel"
                          disabled={cancellingId === r.run_id}
                          onClick={() => onCancel(r.run_id)}
                        />
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </TableCard>
  )
}
