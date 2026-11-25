import { ExternalLink, XCircle } from 'lucide-react'
import type { RunStatus, RunSummary } from '../../api/client'
import { Badge, Button, Icon, KIND_ICON, SampleBadge, STATUS_ICON, type Tone } from '../../components'
import { fmtDate, fmtRelative, fmtRuntime, isActive, KIND_LABEL, STATUS_LABEL } from './summary'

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
    <div className="glass min-w-0 max-w-full overflow-x-auto p-2">
      <table className="w-full min-w-[760px] text-left text-sm">
        <caption className="sr-only">Saved runs</caption>
        <thead>
          <tr className="text-xs uppercase tracking-wide text-muted">
            <th scope="col" className="p-2">Diff</th>
            <th scope="col" className="p-2">Kind</th>
            <th scope="col" className="p-2">Symbol</th>
            <th scope="col" className="p-2">Method</th>
            <th scope="col" className="p-2">Status</th>
            <th scope="col" className="p-2">Created</th>
            <th scope="col" className="p-2">Runtime</th>
            <th scope="col" className="p-2">Label</th>
            <th scope="col" className="p-2">Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const isChecked = checked.includes(r.run_id)
            const name = r.label || r.run_id
            const selected = r.run_id === selectedId
            return (
              <tr
                key={r.run_id}
                data-testid="run-row"
                className="run-row border-t border-line transition-all duration-200 hover:-translate-y-px hover:bg-[linear-gradient(100deg,var(--hover),transparent_70%)] hover:shadow-[inset_0_1px_0_var(--glass-edge-hi,rgb(255_255_255/.1))] focus-within:bg-hover"
                style={selected ? { background: 'linear-gradient(100deg, var(--hover), transparent 80%)', boxShadow: 'inset 3px 0 0 var(--accent)' } : undefined}
              >
                <td className="p-2">
                  <input
                    type="checkbox"
                    className="h-4 w-4 cursor-pointer"
                    style={{ accentColor: 'var(--accent)' }}
                    aria-label={`Select ${name} for diff`}
                    checked={isChecked}
                    disabled={full && !isChecked}
                    onChange={() => onToggle(r.run_id)}
                  />
                </td>
                <td className="p-2 whitespace-nowrap">
                  <span className="inline-flex items-center gap-2">
                    <span className="text-accent"><Icon icon={KIND_ICON[r.kind]} size={16} /></span>
                    <span>{KIND_LABEL[r.kind]}</span>
                  </span>
                </td>
                <td className="p-2 font-mono font-semibold">{r.symbol}</td>
                <td className="p-2">{r.method}</td>
                <td className="p-2">
                  <StatusBadge status={r.status} />
                </td>
                <td className="p-2 whitespace-nowrap" title={fmtDate(r.created_at)}>
                  {fmtRelative(r.created_at)}
                </td>
                <td className="num p-2 whitespace-nowrap">{fmtRuntime(r.runtime_ms)}</td>
                <td className="p-2" style={{ overflowWrap: 'anywhere' }}>
                  {r.label}
                  {/sample/i.test(r.label) && <SampleBadge className="ml-2" />}
                </td>
                <td className="p-2">
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" icon={ExternalLink} aria-label={`Open ${name}`} onClick={() => onOpen(r.run_id)}>
                      Open
                    </Button>
                    {isActive(r.status) && (
                      <Button
                        size="sm"
                        variant="danger"
                        icon={XCircle}
                        aria-label={`Cancel ${name}`}
                        disabled={cancellingId === r.run_id}
                        onClick={() => onCancel(r.run_id)}
                      >
                        Cancel
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
