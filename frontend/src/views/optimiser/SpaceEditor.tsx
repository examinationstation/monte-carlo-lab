import { useId } from 'react'
import { MAX_GRID_CELLS, MAX_SPACE_PARAMS, checkSpace, type Method, type ParamRow } from './space'

const inputCls = 'glass px-2 py-1 text-sm'
const dim = { color: 'var(--text-dim)' } as const

function TextField({ label, value, onChange, invalid, placeholder }: { label: string; value: string; onChange: (v: string) => void; invalid?: boolean; placeholder?: string }) {
  const id = useId()
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-xs" style={dim}>
        {label}
      </label>
      <input
        id={id}
        className={inputCls}
        style={{ color: 'var(--text)', borderColor: invalid ? 'var(--c6)' : undefined }}
        value={value}
        placeholder={placeholder}
        aria-invalid={invalid || undefined}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
}

/**
 * Search space editor. Grid: each searched parameter takes a comma-separated list; random / optuna: lo and hi.
 * Parameters that are not searched keep a base value that is sent as `strategy_params`.
 */
export function SpaceEditor({ rows, method, onChange }: { rows: ParamRow[]; method: Method; onChange: (rows: ParamRow[]) => void }) {
  const check = checkSpace(rows, method)
  const searched = rows.filter((r) => r.search).length
  const patch = (name: string, p: Partial<ParamRow>) => onChange(rows.map((r) => (r.name === name ? { ...r, ...p } : r)))
  return (
    <fieldset className="grid gap-2" data-testid="space-editor">
      <legend className="text-sm font-semibold">Search space</legend>
      <p className="text-xs" style={dim}>
        {method === 'grid'
          ? 'Grid: list the values to try for each searched parameter, separated by commas.'
          : 'Random / Optuna: give a [lo, hi] range for each searched parameter.'}{' '}
        Parameters that are not searched use the base value below.
      </p>
      {rows.length === 0 && <p className="text-sm" style={dim}>No parameters for this strategy.</p>}
      {rows.map((r) => {
        const err = check.errors[r.name]
        return (
          <div key={r.name} className="grid items-end gap-2" style={{ gridTemplateColumns: 'minmax(110px, auto) 1fr' }} data-testid={`space-row-${r.name}`}>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={r.search}
                disabled={!r.search && searched >= MAX_SPACE_PARAMS}
                onChange={(e) => patch(r.name, { search: e.target.checked })}
                aria-label={`Search ${r.name}`}
              />
              {r.name}
            </label>
            <div className="grid gap-2" style={{ gridTemplateColumns: method === 'grid' || !r.search ? '1fr' : '1fr 1fr' }}>
              {!r.search ? (
                <TextField label={`${r.name} base value`} value={r.base} onChange={(v) => patch(r.name, { base: v })} placeholder="strategy default" />
              ) : method === 'grid' ? (
                <TextField label={`${r.name} values`} value={r.list} onChange={(v) => patch(r.name, { list: v })} invalid={!!err} placeholder="10, 20, 50" />
              ) : (
                <>
                  <TextField label={`${r.name} lo`} value={r.lo} onChange={(v) => patch(r.name, { lo: v })} invalid={!!err} />
                  <TextField label={`${r.name} hi`} value={r.hi} onChange={(v) => patch(r.name, { hi: v })} invalid={!!err} />
                </>
              )}
              {err && (
                <span role="alert" className="text-xs" style={{ color: 'var(--c6)', gridColumn: '1 / -1' }}>
                  {err}
                </span>
              )}
            </div>
          </div>
        )
      })}
      {method === 'grid' && check.cells > 0 && (
        <p
          className="text-sm"
          data-testid="cell-count"
          role={check.cells > MAX_GRID_CELLS ? 'alert' : undefined}
          style={{ color: check.cells > MAX_GRID_CELLS ? 'var(--c6)' : 'var(--text)' }}
        >
          {check.cells.toLocaleString()} grid cells{check.cells > MAX_GRID_CELLS ? ` (over the ${MAX_GRID_CELLS} limit)` : ''}
        </p>
      )}
      {check.errors[''] && (
        <p role="alert" className="text-sm" style={{ color: 'var(--c6)' }} data-testid="space-error">
          {check.errors['']}
        </p>
      )}
    </fieldset>
  )
}
