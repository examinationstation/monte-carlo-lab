import { ChevronDown, ChevronRight, RotateCcw, Settings2 } from 'lucide-react'
import { useState } from 'react'
import type { SimResult } from '../api/client'
import { Badge, Field, Icon, IconButton } from '../components'
import { useSimStore } from '../state/simStore'
import { groupParams, paramInfo } from './simulate/engineMeta'
import { useEngines } from './useEngines'

const fmtNum = (v: number) => String(Number(v.toPrecision(6)))

/** Compact read-only rendering for lists / matrices / other non-scalar params. */
export function compact(v: unknown): string {
  const round = (x: unknown): unknown =>
    typeof x === 'number' ? Number(x.toPrecision(4)) : Array.isArray(x) ? x.map(round) : x
  const s = JSON.stringify(round(v)) ?? String(v)
  return s.length > 90 ? `${s.slice(0, 87)}…` : s
}

function ParamRow({ name, fitted, ppy, engine }: { name: string; fitted: unknown; ppy: number; engine: string }) {
  const override = useSimStore((s) => s.overrides[name])
  const setOverride = useSimStore((s) => s.setOverride)
  const resetOverride = useSimStore((s) => s.resetOverride)
  const [draft, setDraft] = useState<string | null>(null)
  const isOverride = override !== undefined
  const note = paramInfo(name, engine)

  if (typeof fitted !== 'number') {
    return (
      <div className="grid min-w-0 content-start gap-1.5" data-testid={`param-${name}`}>
        <span className="flex items-center gap-1 text-xs font-medium text-muted">
          {name} (read-only)
        </span>
        <code className="num break-all rounded-control border border-line bg-hover px-2 py-1.5 text-xs">{compact(fitted)}</code>
        {note && <span className="text-xs text-muted">{note.title}</span>}
      </div>
    )
  }
  const current = override ?? fitted
  const helper =
    name === 'mu' ? `daily; ≈ ${(current * ppy * 100).toFixed(1)}% annualised`
    : name === 'sigma' ? `daily; ≈ ${(current * Math.sqrt(ppy) * 100).toFixed(1)}% annualised`
    : note?.title ?? 'daily units'
  return (
    <div data-testid={`param-${name}`} className="min-w-0">
      <Field label={`${name}${isOverride ? ' (override)' : ''}`} htmlFor={`param-${name}`} help={note?.help} hint={helper}>
        <div className="flex gap-1.5">
          <input
            id={`param-${name}`}
            type="number"
            step="any"
            value={draft ?? fmtNum(current)}
            className="field num"
            style={isOverride ? { borderColor: 'var(--warn)' } : undefined}
            onChange={(e) => {
              setDraft(e.target.value)
              const n = Number(e.target.value)
              if (e.target.value.trim() === '' || !Number.isFinite(n)) return
              if (n === fitted) resetOverride(name)
              else setOverride(name, n)
            }}
            onBlur={() => setDraft(null)}
          />
          {isOverride && (
            <IconButton
              icon={RotateCcw}
              variant="secondary"
              label={`Reset ${name}`}
              tip={`Back to the fitted value ${fmtNum(fitted)}`}
              onClick={() => {
                setDraft(null)
                resetOverride(name)
              }}
            />
          )}
        </div>
      </Field>
    </div>
  )
}

/** Collapsible fitted-params editor. Edits become engine_params overrides on the next run. */
export function EngineParams({ result }: { result: SimResult | undefined }) {
  const [open, setOpen] = useState(false)
  const engine = useSimStore((s) => s.engine)
  const symbol = useSimStore((s) => s.symbol)
  const nOverrides = useSimStore((s) => Object.keys(s.overrides).length)
  const info = useEngines().find((e) => e.name === engine)

  // Only show params that belong to the current selection.
  const fresh = result && result.engine === engine && result.data.symbol.toUpperCase() === symbol.trim().toUpperCase()
  const keys = (info?.param_keys ?? []).filter((k) => fresh && k in result.params)
  const groups = groupParams(keys, engine)

  return (
    <section className="glass px-4 py-3" data-testid="engine-params">
      <button
        type="button"
        className="flex w-full cursor-pointer items-center gap-2 text-left text-sm font-semibold"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon icon={open ? ChevronDown : ChevronRight} size={16} className="text-muted" />
        <Icon icon={Settings2} size={16} className="text-accent" />
        <span>Engine parameters{nOverrides > 0 ? ` (${nOverrides} override${nOverrides > 1 ? 's' : ''})` : ''}</span>
        <span className="ml-auto hidden text-xs font-normal text-muted sm:inline">Fitted from history · edit to run what-ifs</span>
      </button>
      {open &&
        (keys.length > 0 && result ? (
          <div className="mt-4 grid gap-5">
            <p className="text-xs text-muted">
              These values were fitted to the price history. Change one and press Run to see a what-if; edited fields are marked
              <Badge tone="warn" className="mx-1">override</Badge>
              and can be reset.
            </p>
            {groups.map((g) => (
              <div key={g.group} role="group" aria-label={g.group} className="grid min-w-0 gap-3">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted">
                  <span>{g.group}</span>
                  <span aria-hidden="true" className="h-px flex-1 bg-line" />
                </div>
                <div className="grid min-w-0 gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))' }}>
                  {g.keys.map((k) => (
                    <ParamRow key={`${result.run_id}-${k}`} name={k} fitted={result.params[k]} ppy={result.data.periods_per_year} engine={engine} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-3 text-sm text-muted">Run this engine on this symbol to see its fitted parameters.</p>
        ))}
    </section>
  )
}
