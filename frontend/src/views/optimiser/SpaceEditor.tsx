import { SlidersHorizontal } from 'lucide-react'
import { Icon, InfoTip, TextField } from '../../components'
import { fmtInt } from '../../lib/format'
import { paramLabel } from '../backtest/catalog'
import { MAX_GRID_CELLS, MAX_SPACE_PARAMS, checkSpace, type Method, type ParamRow } from './space'

/**
 * Search space editor. Grid Search: each searched parameter takes a comma separated list; Random and Adaptive Search:
 * a low and a high value. Parameters that are not searched keep a base value that is sent as `strategy_params`.
 */
export function SpaceEditor({ rows, method, onChange }: { rows: ParamRow[]; method: Method; onChange: (rows: ParamRow[]) => void }) {
  const check = checkSpace(rows, method)
  const searched = rows.filter((r) => r.search).length
  const patch = (name: string, p: Partial<ParamRow>) => onChange(rows.map((r) => (r.name === name ? { ...r, ...p } : r)))
  const overLimit = check.cells > MAX_GRID_CELLS
  return (
    <fieldset className="grid min-w-0 gap-3" data-testid="space-editor">
      <legend className="flex items-center gap-2 text-sm font-semibold">
        <Icon icon={SlidersHorizontal} size={16} className="text-accent" />
        Search space
        <InfoTip
          text={`${
            method === 'grid'
              ? 'Grid Search: list the values to try for each searched parameter, separated by commas.'
              : 'Random and Adaptive Search: give a range from a low value to a high value for each searched parameter.'
          } Parameters that are not searched use the base value.`}
          label="About the search space"
        />
      </legend>
      {rows.length === 0 && <p className="text-sm text-muted">No parameters for this strategy.</p>}
      <div className="grid min-w-0 gap-3">
        {rows.map((r) => {
          const err = check.errors[r.name]
          const invalid = err ? ({ 'aria-invalid': true } as const) : {}
          const label = paramLabel(r.name)
          return (
            <div
              key={r.name}
              className="grid min-w-0 items-end gap-x-3 gap-y-2 rounded-md border border-line bg-surface p-3"
              style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))' }}
              data-testid={`space-row-${r.name}`}
            >
              <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  className="size-4 cursor-pointer accent-accent disabled:cursor-not-allowed"
                  checked={r.search}
                  disabled={!r.search && searched >= MAX_SPACE_PARAMS}
                  onChange={(e) => patch(r.name, { search: e.target.checked })}
                  aria-label={`Search ${label}`}
                />
                <span>{label}</span>
                <span className="text-xs font-normal text-muted">{r.search ? 'searched' : 'fixed'}</span>
              </label>
              {!r.search ? (
                <TextField label={`${label} base value`} value={r.base} onChange={(e) => patch(r.name, { base: e.target.value })} placeholder="The strategy default" />
              ) : method === 'grid' ? (
                <TextField label={`${label} values`} value={r.list} onChange={(e) => patch(r.name, { list: e.target.value })} placeholder="For example 10, 20, 50" {...invalid} />
              ) : (
                <>
                  <TextField label={`${label} low`} value={r.lo} onChange={(e) => patch(r.name, { lo: e.target.value })} {...invalid} />
                  <TextField label={`${label} high`} value={r.hi} onChange={(e) => patch(r.name, { hi: e.target.value })} {...invalid} />
                </>
              )}
              {err && (
                <span role="alert" className="text-xs text-loss" style={{ gridColumn: '1 / -1' }}>
                  {err}
                </span>
              )}
            </div>
          )
        })}
      </div>
      {method === 'grid' && check.cells > 0 && (
        <p className={`num text-sm font-medium ${overLimit ? 'text-loss' : ''}`} data-testid="cell-count" role={overLimit ? 'alert' : undefined}>
          {fmtInt(check.cells)} grid cells{overLimit ? ` (over the ${MAX_GRID_CELLS} limit)` : ''}
        </p>
      )}
      {check.errors[''] && (
        <p role="alert" className="text-sm text-loss" data-testid="space-error">
          {check.errors['']}
        </p>
      )}
    </fieldset>
  )
}
