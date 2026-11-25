import type { RunStatus, RunSummary } from '../../api/client'
import { fmtDate, fmtRuntime, isActive, KIND_LABEL, STATUS_LABEL } from './summary'

const STATUS_COLOUR: Record<RunStatus, string> = {
  queued: 'var(--c1)',
  running: 'var(--c2)',
  done: 'var(--c3)',
  error: 'var(--c6)',
  cancelled: 'var(--c8)',
}

/** Status is always text; the colour only reinforces it. */
export function StatusBadge({ status }: { status: RunStatus }) {
  return (
    <span
      data-testid="status-badge"
      data-status={status}
      className="inline-block rounded-full px-2 py-0.5 text-xs font-semibold"
      style={{ border: `1px solid ${STATUS_COLOUR[status]}`, color: STATUS_COLOUR[status] }}
    >
      {STATUS_LABEL[status]}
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
    <div className="glass overflow-x-auto p-2">
      <table className="w-full min-w-[640px] text-left text-sm">
        <caption className="sr-only">Saved runs</caption>
        <thead>
          <tr style={{ color: 'var(--text-dim)' }}>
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
            return (
              <tr
                key={r.run_id}
                data-testid="run-row"
                className="border-t"
                style={{
                  borderColor: 'var(--panel-border)',
                  background: r.run_id === selectedId ? 'var(--panel-border)' : undefined,
                }}
              >
                <td className="p-2">
                  <input
                    type="checkbox"
                    aria-label={`Select ${name} for diff`}
                    checked={isChecked}
                    disabled={full && !isChecked}
                    onChange={() => onToggle(r.run_id)}
                  />
                </td>
                <td className="p-2">{KIND_LABEL[r.kind]}</td>
                <td className="p-2 font-mono">{r.symbol}</td>
                <td className="p-2">{r.method}</td>
                <td className="p-2">
                  <StatusBadge status={r.status} />
                </td>
                <td className="p-2 whitespace-nowrap">{fmtDate(r.created_at)}</td>
                <td className="p-2 whitespace-nowrap">{fmtRuntime(r.runtime_ms)}</td>
                <td className="p-2" style={{ overflowWrap: 'anywhere' }}>
                  {r.label}
                  {/sample/i.test(r.label) && (
                    <span className="ml-2 rounded px-1 text-xs font-bold" style={{ border: '1px solid var(--c1)', color: 'var(--c1)' }}>
                      SAMPLE
                    </span>
                  )}
                </td>
                <td className="p-2">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="glass cursor-pointer px-2 py-1 text-xs"
                      aria-label={`Open ${name}`}
                      onClick={() => onOpen(r.run_id)}
                    >
                      Open
                    </button>
                    {isActive(r.status) && (
                      <button
                        type="button"
                        className="glass cursor-pointer px-2 py-1 text-xs"
                        aria-label={`Cancel ${name}`}
                        disabled={cancellingId === r.run_id}
                        onClick={() => onCancel(r.run_id)}
                      >
                        Cancel
                      </button>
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
