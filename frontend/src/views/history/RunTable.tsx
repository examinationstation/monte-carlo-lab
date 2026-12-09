import { ExternalLink, Table2, XCircle } from 'lucide-react'
import type { RunStatus, RunSummary } from '../../api/client'
import { Badge, Icon, IconButton, KIND_ICON, SampleBadge, STATUS_ICON, TableCard, type Tone } from '../../components'
import { MISSING, plainWords } from '../../lib/words'
import { fmtDate, fmtRelative, fmtRuntimeShort, isActive, KIND_LABEL, methodLabel, STATUS_LABEL } from './summary'

const STATUS_TONE: Record<RunStatus, Tone> = {
  queued: 'neutral',
  running: 'accent',
  done: 'gain',
  error: 'loss',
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

const ALL_COLUMNS = [
  { key: 'diff', label: 'Pick' },
  { key: 'kind', label: 'Kind' },
  { key: 'symbol', label: 'Symbol' },
  { key: 'method', label: 'Method' },
  { key: 'status', label: 'Status' },
  { key: 'created', label: 'When' },
  { key: 'runtime', label: 'Time' },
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
  // The Label column is dropped when no run has a label.
  const showLabel = rows.some((r) => r.label.trim() !== '')
  const COLUMNS = showLabel ? ALL_COLUMNS : ALL_COLUMNS.filter((c) => c.key !== 'label')
  return (
    <TableCard
      title="Saved runs"
      icon={Table2}
      info="Every finished run is kept here. Tick two runs to compare them. Long labels show in full when you point at them."
      columns={COLUMNS}
      rows={[]}
      collect={false}
    >
      <div className="ledger-wrap">
        <table className="ledger" aria-label="Saved runs" style={{ minWidth: 820 }}>
          <thead>
            <tr>
              {COLUMNS.map((c) => (
                <th key={c.key} scope="col">{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const isChecked = checked.includes(r.run_id)
              const label = plainWords(r.label, false)
              const name = r.label ? label : r.run_id
              const selected = r.run_id === selectedId
              return (
                <tr
                  key={r.run_id}
                  data-testid="run-row"
                  data-selected={selected || undefined}
                  className="[&[data-selected]>td]:bg-accent-soft [&[data-selected]>td:first-child]:border-l-[3px] [&[data-selected]>td:first-child]:border-l-accent"
                >
                  <td>
                    <input
                      type="checkbox"
                      className="size-4 cursor-pointer accent-accent"
                      aria-label={`Select ${name} for diff`}
                      checked={isChecked}
                      disabled={full && !isChecked}
                      onChange={() => onToggle(r.run_id)}
                    />
                  </td>
                  <td className="whitespace-nowrap">
                    <span className="inline-flex items-center gap-2">
                      <span className="text-accent"><Icon icon={KIND_ICON[r.kind]} size={16} /></span>
                      <span>{KIND_LABEL[r.kind]}</span>
                    </span>
                  </td>
                  <td className="font-mono font-medium">{r.symbol}</td>
                  <td>{methodLabel(r.method)}</td>
                  <td>
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="whitespace-nowrap" title={fmtDate(r.created_at)}>
                    {fmtRelative(r.created_at)}
                  </td>
                  <td className="whitespace-nowrap num align-middle">{r.runtime_ms == null ? <span className="text-muted">{MISSING}</span> : fmtRuntimeShort(r.runtime_ms)}</td>
                  {showLabel && (
                    <td style={{ overflowWrap: 'anywhere' }} title={label.length > LABEL_CHARS ? label : undefined}>
                      {label ? shortLabel(label) : <span className="text-muted">{MISSING}</span>}
                      {/sample/i.test(r.label) && <SampleBadge className="ml-2" />}
                    </td>
                  )}
                  <td className="align-middle">
                    <div className="flex flex-wrap items-center gap-2">
                      <IconButton size="sm" variant="ghost" icon={ExternalLink} label={`Open ${name}`} tip="Open" onClick={() => onOpen(r.run_id)} />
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
